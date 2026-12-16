import { toCents, fromCents, toDecimalString, priceFromDb } from './money.js';
import { Router } from 'express';
import { getSetting, one, all } from './db.js';
import { verifyPassword, hashPassword, signToken, requireAdmin, rateLimit } from './auth.js';
import { toHHMM, toMin, isValidDate, todayStr, localNow } from './slots.js';

const h = (fn) => (req, res, next) => fn(req, res, next).catch(next);

export function adminRoutes(db) {
  const r = Router();
  const loginLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 10 });

  r.post('/login', loginLimiter, h(async (req, res) => {
    const { username, password } = req.body || {};
    const user = await getSetting(db, 'admin_username');
    const hash = await getSetting(db, 'admin_password_hash');
    if (username !== user || !verifyPassword(String(password || ''), hash)) {
      return res.status(401).json({ error: 'bad_credentials' });
    }
    res.json({ token: signToken({ role: 'admin' }) });
  }));

  r.use(requireAdmin);

  r.post('/change-password', h(async (req, res) => {
    const { current_password, new_password } = req.body || {};
    const hash = await getSetting(db, 'admin_password_hash');
    if (!verifyPassword(String(current_password || ''), hash)) {
      return res.status(401).json({ error: 'bad_credentials' });
    }
    if (String(new_password || '').length < 8) return res.status(400).json({ error: 'weak_password' });
    await db.query("UPDATE settings SET value=$1 WHERE key='admin_password_hash'", [hashPassword(String(new_password))]);
    res.json({ ok: true });
  }));

  // --- Dashboard summary ---
  r.get('/summary', h(async (req, res) => {
    const today = todayStr(localNow());
    const todayRows = (await all(db,
      `SELECT b.*, s.name AS service_name, s.price, st.name AS staff_name
       FROM bookings b JOIN services s ON s.id=b.service_id JOIN staff st ON st.id=b.staff_id
       WHERE b.date=$1 ORDER BY b.start_min`, [today])).map(withTime).map(withPrice);
    const byStatus = Object.fromEntries(
      (await all(db, 'SELECT status, COUNT(*)::int n FROM bookings GROUP BY status')).map((x) => [x.status, x.n])
    );
    const last14 = (await all(db,
      `SELECT date, COUNT(*)::int n,
              SUM(CASE WHEN status!='cancelled' THEN (SELECT price FROM services WHERE id=service_id) ELSE 0 END) revenue
       FROM bookings WHERE date >= to_char(current_date - interval '13 days', 'YYYY-MM-DD')
       GROUP BY date ORDER BY date`)).map((row) => ({ ...row, revenue: priceFromDb(row.revenue) }));
    const upcoming = (await one(db,
      "SELECT COUNT(*)::int n FROM bookings WHERE date>=$1 AND status IN ('pending','confirmed')", [today])).n;
    res.json({ today: todayRows, byStatus, last14, upcoming });
  }));

  r.get('/bookings', h(async (req, res) => {
    const { date, status } = req.query;
    const cond = [], params = [];
    if (date && isValidDate(date)) { params.push(date); cond.push(`b.date=$${params.length}`); }
    if (status) { params.push(status); cond.push(`b.status=$${params.length}`); }
    const where = cond.length ? 'WHERE ' + cond.join(' AND ') : '';
    res.json((await all(db,
      `SELECT b.*, s.name AS service_name, s.price, st.name AS staff_name
       FROM bookings b JOIN services s ON s.id=b.service_id JOIN staff st ON st.id=b.staff_id
       ${where} ORDER BY b.date DESC, b.start_min LIMIT 500`, params)).map(withTime).map(withPrice));
  }));

  r.patch('/bookings/:id', h(async (req, res) => {
    const { status } = req.body || {};
    if (!['pending', 'confirmed', 'completed', 'cancelled', 'no_show'].includes(status)) {
      return res.status(400).json({ error: 'bad_status' });
    }
    const r2 = await db.query('UPDATE bookings SET status=$1 WHERE id=$2', [status, Number(req.params.id)]);
    if (!r2.rowCount) return res.status(404).json({ error: 'not_found' });
    res.json({ ok: true });
  }));

  // --- Services CRUD ---
  r.get('/services', h(async (req, res) => {
    res.json((await all(db, 'SELECT * FROM services ORDER BY sort, id')).map(withPrice));
  }));
  r.post('/services', h(async (req, res) => {
    const v = validateService(req.body || {});
    if (v.error) return res.status(400).json({ error: v.error });
    const row = await one(db, 'INSERT INTO services (name, duration_min, price, sort) VALUES ($1,$2,$3,$4) RETURNING id',
      [v.name, v.duration_min, v.price_decimal, v.sort]);
    res.status(201).json({ id: row.id });
  }));
  r.put('/services/:id', h(async (req, res) => {
    const v = validateService(req.body || {});
    if (v.error) return res.status(400).json({ error: v.error });
    const active = req.body.active === undefined ? 1 : (req.body.active ? 1 : 0);
    const r2 = await db.query('UPDATE services SET name=$1, duration_min=$2, price=$3, sort=$4, active=$5 WHERE id=$6',
      [v.name, v.duration_min, v.price_decimal, v.sort, active, Number(req.params.id)]);
    if (!r2.rowCount) return res.status(404).json({ error: 'not_found' });
    res.json({ ok: true });
  }));

  // --- Staff CRUD + working hours ---
  r.get('/staff', h(async (req, res) => {
    const staff = await all(db, 'SELECT * FROM staff ORDER BY id');
    const hours = await all(db, 'SELECT * FROM staff_hours ORDER BY weekday');
    res.json(staff.map((s) => ({ ...s, hours: hours.filter((x) => x.staff_id === s.id) })));
  }));
  r.post('/staff', h(async (req, res) => {
    const name = String(req.body?.name || '').trim();
    if (name.length < 2) return res.status(400).json({ error: 'bad_name' });
    const row = await one(db, 'INSERT INTO staff (name, title) VALUES ($1,$2) RETURNING id',
      [name, String(req.body?.title || '').slice(0, 80)]);
    res.status(201).json({ id: row.id });
  }));
  r.put('/staff/:id', h(async (req, res) => {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    if (name.length < 2) return res.status(400).json({ error: 'bad_name' });
    const active = b.active === undefined ? 1 : (b.active ? 1 : 0);
    const r2 = await db.query('UPDATE staff SET name=$1, title=$2, active=$3 WHERE id=$4',
      [name, String(b.title || '').slice(0, 80), active, Number(req.params.id)]);
    if (!r2.rowCount) return res.status(404).json({ error: 'not_found' });
    res.json({ ok: true });
  }));
  r.put('/staff/:id/hours', h(async (req, res) => {
    const sid = Number(req.params.id);
    if (!(await one(db, 'SELECT 1 FROM staff WHERE id=$1', [sid]))) return res.status(404).json({ error: 'not_found' });
    const entries = Array.isArray(req.body?.hours) ? req.body.hours : [];
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM staff_hours WHERE staff_id=$1', [sid]);
      for (const x of entries) {
        const start = toMin(x.start), end = toMin(x.end);
        if (x.weekday < 0 || x.weekday > 6 || !(start < end)) throw new Error('bad_hours');
        await client.query('INSERT INTO staff_hours (staff_id, weekday, start_min, end_min) VALUES ($1,$2,$3,$4)',
          [sid, x.weekday, start, end]);
      }
      await client.query('COMMIT');
    } catch {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'bad_hours' });
    } finally {
      client.release();
    }
    res.json({ ok: true });
  }));

  // --- Blocked days (holidays) ---
  r.get('/blocked-days', h(async (req, res) => {
    res.json(await all(db, 'SELECT * FROM blocked_days ORDER BY date'));
  }));
  r.post('/blocked-days', h(async (req, res) => {
    const { date, reason } = req.body || {};
    if (!isValidDate(date || '')) return res.status(400).json({ error: 'bad_date' });
    await db.query('INSERT INTO blocked_days (date, reason) VALUES ($1,$2) ON CONFLICT (date) DO UPDATE SET reason=$2',
      [date, String(reason || '').slice(0, 120)]);
    res.status(201).json({ ok: true });
  }));
  r.delete('/blocked-days/:date', h(async (req, res) => {
    await db.query('DELETE FROM blocked_days WHERE date=$1', [req.params.date]);
    res.json({ ok: true });
  }));

  // --- Settings ---
  r.get('/settings', h(async (req, res) => {
    const keys = ['business_name', 'business_phone', 'whatsapp', 'slot_step_min', 'booking_window_days', 'admin_username'];
    const out = {};
    for (const k of keys) out[k] = await getSetting(db, k);
    res.json(out);
  }));
  r.put('/settings', h(async (req, res) => {
    const allowed = ['business_name', 'business_phone', 'whatsapp', 'slot_step_min', 'booking_window_days'];
    for (const k of allowed) {
      if (req.body?.[k] !== undefined) {
        await db.query('UPDATE settings SET value=$1 WHERE key=$2', [String(req.body[k]).slice(0, 120), k]);
      }
    }
    res.json({ ok: true });
  }));

  return r;
}

function withTime(b) {
  return { ...b, time: toHHMM(b.start_min), end_time: toHHMM(b.end_min) };
}

// numeric(10,2) comes back from Postgres as a string; the pages want the number.
function withPrice(row) {
  return row.price === undefined ? row : { ...row, price: priceFromDb(row.price) };
}

function validateService(b) {
  const name = String(b.name || '').trim();
  const duration = Number(b.duration_min);
  const priceCents = toCents(b.price);
  if (name.length < 2 || name.length > 80) return { error: 'bad_name' };
  if (!Number.isInteger(duration) || duration < 5 || duration > 480) return { error: 'bad_duration' };
  if (!Number.isFinite(priceCents) || priceCents < 0) return { error: 'bad_price' };
  // Stored to the piastre: anything finer than that is rounded here, once, instead of
  // being kept as a float and drifting through every total.
  return { name, duration_min: duration, price: fromCents(priceCents), price_decimal: toDecimalString(priceCents), sort: Number(b.sort) || 0 };
}
