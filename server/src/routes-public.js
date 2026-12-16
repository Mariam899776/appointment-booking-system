import { priceFromDb } from './money.js';
import { Router } from 'express';
import crypto from 'node:crypto';
import { getSetting, one, all } from './db.js';
import { availableSlots, weekdayOf, isValidDate, todayStr, nowMinutes, toHHMM, localNow } from './slots.js';
import { rateLimit } from './auth.js';

// The statuses that still hold a slot. A cancelled or finished booking frees its time.
const ACTIVE_STATUSES = ['pending', 'confirmed'];

// Wrap async handlers so rejections reach the error middleware (Express 4).
const h = (fn) => (req, res, next) => fn(req, res, next).catch(next);

export function publicRoutes(db) {
  const r = Router();
  // Twenty booking attempts per address every ten minutes. Enough for a family
  // booking together, not enough for someone filling the calendar.
  const bookingLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 20 });

  // Everything under here is open to anyone: the visitor needs it before signing in,
  // and none of it exposes a customer.
  r.get('/business', h(async (req, res) => {
    res.json({
      name: await getSetting(db, 'business_name'),
      phone: await getSetting(db, 'business_phone'),
      whatsapp: await getSetting(db, 'whatsapp'),
      booking_window_days: Number(await getSetting(db, 'booking_window_days', '14')),
    });
  }));

  r.get('/services', h(async (req, res) => {
    res.json((await all(db, 'SELECT id, name, duration_min, price FROM services WHERE active=1 ORDER BY sort, id'))
      .map((s) => ({ ...s, price: priceFromDb(s.price) })));
  }));

  r.get('/staff', h(async (req, res) => {
    res.json(await all(db, 'SELECT id, name, title FROM staff WHERE active=1 ORDER BY id'));
  }));

  // The times a customer can pick. Four checks run in order: the date is real, the
  // service and the staff member exist, the day is not blocked, and the date sits
  // inside the booking window the owner set.
  r.get('/slots', h(async (req, res) => {
    const { staff_id, service_id, date } = req.query;
    if (!isValidDate(date || '')) return res.status(400).json({ error: 'bad_date' });
    const service = await one(db, 'SELECT * FROM services WHERE id=$1 AND active=1', [Number(service_id)]);
    const staff = await one(db, 'SELECT * FROM staff WHERE id=$1 AND active=1', [Number(staff_id)]);
    if (!service || !staff) return res.status(404).json({ error: 'not_found' });
    if (await one(db, 'SELECT 1 FROM blocked_days WHERE date=$1', [date])) {
      return res.json({ date, slots: [], blocked: true });
    }
    const windowDays = Number(await getSetting(db, 'booking_window_days', '14'));
    const today = todayStr(localNow());
    if (date < today || date > addDaysSafe(today, windowDays)) return res.status(400).json({ error: 'out_of_window' });
    res.json({ date, slots: (await slotsFor(db, staff.id, service, date)).map(toHHMM) });
  }));

  // The booking itself. createBooking does the real work; the try/catch turns the
  // errors it throws into a status code and a short code the page can translate.
  r.post('/bookings', bookingLimiter, h(async (req, res) => {
    try {
      res.status(201).json(await createBooking(db, req.body || {}));
    } catch (e) {
      if (e.httpStatus) return res.status(e.httpStatus).json({ error: e.code });
      throw e;
    }
  }));

  // Looking up a booking needs the code and the phone number together, so knowing one
  // is not enough to read someone else's appointment.
  r.post('/bookings/lookup', h(async (req, res) => {
    const booking = await findByCodeAndPhone(db, req.body || {});
    if (!booking) return res.status(404).json({ error: 'not_found' });
    res.json(await publicView(db, booking));
  }));

  // Cancelling goes through the same code and phone check, and a booking that already
  // happened cannot be cancelled from here.
  r.post('/bookings/cancel', h(async (req, res) => {
    const booking = await findByCodeAndPhone(db, req.body || {});
    if (!booking) return res.status(404).json({ error: 'not_found' });
    if (booking.status === 'cancelled') return res.json({ ok: true, already: true });
    if (booking.date < todayStr(localNow())) return res.status(400).json({ error: 'past_booking' });
    await db.query("UPDATE bookings SET status='cancelled' WHERE id=$1", [booking.id]);
    res.json({ ok: true });
  }));

  return r;
}

export function httpError(status, code) {
  const e = new Error(code);
  e.httpStatus = status;
  e.code = code;
  return e;
}

export function addDaysSafe(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return todayStr(d);
}

// Validate and insert a booking inside a transaction (shared by the web form and the AI assistant).
export async function createBooking(db, { service_id, staff_id, date, time, name, phone, notes }) {
  // Clean and check the input first, so nothing reaches the database that the page
  // would not have accepted either.
  const cleanName = String(name || '').trim();
  const cleanPhone = String(phone || '').replace(/[\s-]/g, '');
  if (cleanName.length < 2 || cleanName.length > 80) throw httpError(400, 'bad_name');
  if (!/^\+?\d{8,15}$/.test(cleanPhone)) throw httpError(400, 'bad_phone');
  if (!isValidDate(date || '') || !/^\d{2}:\d{2}$/.test(time || '')) throw httpError(400, 'bad_datetime');

  const service = await one(db, 'SELECT * FROM services WHERE id=$1 AND active=1', [Number(service_id)]);
  const staff = await one(db, 'SELECT * FROM staff WHERE id=$1 AND active=1', [Number(staff_id)]);
  if (!service || !staff) throw httpError(404, 'not_found');

  const [hh, mm] = time.split(':').map(Number);
  const startMin = hh * 60 + mm;
  const endMin = startMin + service.duration_min;

  // Re-check the slot inside the same transaction so two concurrent requests
  // can never take the same slot (double-booking safe).
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // Lock this staff member for the rest of the transaction. Two requests that
    // arrive at the same moment queue here, so the second one re-reads the day after
    // the first one has committed and sees its slot as taken.
    await client.query('SELECT id FROM staff WHERE id=$1 FOR UPDATE', [staff.id]);
    if (await one(client, 'SELECT 1 FROM blocked_days WHERE date=$1', [date])) throw httpError(409, 'day_blocked');
    const free = (await slotsFor(client, staff.id, service, date)).includes(startMin);
    if (!free) throw httpError(409, 'slot_taken');
    const code = 'MW-' + crypto.randomBytes(3).toString('hex').toUpperCase();   // the customer's reference
    await client.query(
      `INSERT INTO bookings (code, service_id, staff_id, date, start_min, end_min, customer_name, customer_phone, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [code, service.id, staff.id, date, startMin, endMin, cleanName, cleanPhone, String(notes || '').slice(0, 500)]
    );
    await client.query('COMMIT');
    return { code, date, time, service: service.name, staff: staff.name, price: priceFromDb(service.price) };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

// Free start times (minutes) for one staff member + service + date.
// `qr` is the pool or a transaction client.
export async function slotsFor(qr, staffId, service, date) {
  // Working hours for that weekday, then the bookings already holding a slot that day.
  const hours = await one(qr, 'SELECT start_min, end_min FROM staff_hours WHERE staff_id=$1 AND weekday=$2', [staffId, weekdayOf(date)]);
  const taken = await all(qr,
    "SELECT start_min, end_min FROM bookings WHERE staff_id=$1 AND date=$2 AND status IN ('pending','confirmed')",
    [staffId, date]);
  const step = Number(await getSetting(qr, 'slot_step_min', '30'));
  const now = localNow();
  const nowMin = date === todayStr(now) ? nowMinutes(now) : null;
  return availableSlots(hours || null, taken, service.duration_min, step, nowMin);
}

function findByCodeAndPhone(db, { code, phone }) {
  const cleanPhone = String(phone || '').replace(/[\s-]/g, '');
  return one(db, 'SELECT * FROM bookings WHERE code=$1 AND customer_phone=$2',
    [String(code || '').trim().toUpperCase(), cleanPhone]);
}

async function publicView(db, b) {
  const service = await one(db, 'SELECT name, price FROM services WHERE id=$1', [b.service_id]);
  const staff = await one(db, 'SELECT name FROM staff WHERE id=$1', [b.staff_id]);
  return {
    code: b.code, date: b.date, time: toHHMM(b.start_min), status: b.status,
    service: service?.name, price: service ? priceFromDb(service.price) : null, staff: staff?.name,
    customer_name: b.customer_name,
  };
}
