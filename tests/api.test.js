import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createApp } from '../server/src/index.js';

// Integration tests run against a real Postgres database (Neon).
// Set TEST_DATABASE_URL to a dedicated test database; all tables are dropped first.
const TEST_URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
if (!TEST_URL) throw new Error('TEST_DATABASE_URL is required');

let server, base, pool;

// Next Sunday (always a working day in the seed: Sun-Thu 10:00-21:00)
function nextSunday() {
  const d = new Date();
  d.setDate(d.getDate() + ((7 - d.getDay()) % 7 || 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

before(async () => {
  const cleaner = new pg.Pool({ connectionString: TEST_URL, ssl: /localhost|127\.0\.0\.1/.test(TEST_URL) ? false : { rejectUnauthorized: false } });
  await cleaner.query('DROP TABLE IF EXISTS bookings, blocked_days, staff_hours, staff, services, settings CASCADE');
  await cleaner.end();

  const app = await createApp(TEST_URL);
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.close();
  await new Promise((r) => setTimeout(r, 100));
  process.exit(0);
});

async function call(path, opts = {}) {
  const res = await fetch(base + path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  return { status: res.status, data: await res.json() };
}

test('public catalog endpoints work', async () => {
  const services = await call('/api/services');
  assert.equal(services.status, 200);
  assert.ok(services.data.length >= 4);
  const staff = await call('/api/staff');
  assert.ok(staff.data.length >= 2);
});

test('slots endpoint returns times for a working day', async () => {
  const services = (await call('/api/services')).data;
  const staff = (await call('/api/staff')).data;
  const r = await call(`/api/slots?staff_id=${staff[0].id}&service_id=${services[0].id}&date=${nextSunday()}`);
  assert.equal(r.status, 200);
  assert.ok(r.data.slots.length > 0);
  assert.match(r.data.slots[0], /^\d{2}:\d{2}$/);
});

test('full booking flow: book, double-book rejected, lookup, cancel', async () => {
  const services = (await call('/api/services')).data;
  const staff = (await call('/api/staff')).data;
  const date = nextSunday();
  const slots = (await call(`/api/slots?staff_id=${staff[0].id}&service_id=${services[0].id}&date=${date}`)).data.slots;

  const payload = { service_id: services[0].id, staff_id: staff[0].id, date, time: slots[0], name: 'Mona Ahmed', phone: '01012345678' };
  const booked = await call('/api/bookings', { method: 'POST', body: payload });
  assert.equal(booked.status, 201);
  assert.match(booked.data.code, /^MW-[0-9A-F]{6}$/);

  // same slot again -> conflict
  const dup = await call('/api/bookings', { method: 'POST', body: payload });
  assert.equal(dup.status, 409);
  assert.equal(dup.data.error, 'slot_taken');

  // slot list no longer contains the time
  const after1 = (await call(`/api/slots?staff_id=${staff[0].id}&service_id=${services[0].id}&date=${date}`)).data.slots;
  assert.ok(!after1.includes(slots[0]));

  // lookup with wrong phone fails
  const wrong = await call('/api/bookings/lookup', { method: 'POST', body: { code: booked.data.code, phone: '999' } });
  assert.equal(wrong.status, 404);

  // cancel with right phone works, slot frees up again
  const cancel = await call('/api/bookings/cancel', { method: 'POST', body: { code: booked.data.code, phone: '01012345678' } });
  assert.equal(cancel.status, 200);
  const after2 = (await call(`/api/slots?staff_id=${staff[0].id}&service_id=${services[0].id}&date=${date}`)).data.slots;
  assert.ok(after2.includes(slots[0]));
});

test('validation: bad phone and bad date rejected', async () => {
  const services = (await call('/api/services')).data;
  const staff = (await call('/api/staff')).data;
  const bad = await call('/api/bookings', { method: 'POST', body: { service_id: services[0].id, staff_id: staff[0].id, date: nextSunday(), time: '10:00', name: 'Mona', phone: 'abc' } });
  assert.equal(bad.status, 400);
  const badDate = await call(`/api/slots?staff_id=${staff[0].id}&service_id=${services[0].id}&date=12-12-2026`);
  assert.equal(badDate.status, 400);
});

test('admin: auth required, login works, status change works', async () => {
  const noAuth = await call('/api/admin/summary');
  assert.equal(noAuth.status, 401);

  const badLogin = await call('/api/admin/login', { method: 'POST', body: { username: 'admin', password: 'wrong' } });
  assert.equal(badLogin.status, 401);

  const login = await call('/api/admin/login', { method: 'POST', body: { username: 'admin', password: 'clinic123' } });
  assert.equal(login.status, 200);
  const token = login.data.token;

  const summary = await call('/api/admin/summary', { token });
  assert.equal(summary.status, 200);

  // make a booking then confirm it as admin
  const services = (await call('/api/services')).data;
  const staff = (await call('/api/staff')).data;
  const date = nextSunday();
  const slots = (await call(`/api/slots?staff_id=${staff[1].id}&service_id=${services[1].id}&date=${date}`)).data.slots;
  const booked = await call('/api/bookings', { method: 'POST', body: { service_id: services[1].id, staff_id: staff[1].id, date, time: slots[0], name: 'Sara', phone: '01099998888' } });
  const list = await call(`/api/admin/bookings?date=${date}`, { token });
  const row = list.data.find((b) => b.code === booked.data.code);
  const patch = await call(`/api/admin/bookings/${row.id}`, { method: 'PATCH', body: { status: 'confirmed' }, token });
  assert.equal(patch.status, 200);

  // service CRUD
  const created = await call('/api/admin/services', { method: 'POST', body: { name: 'Whitening', duration_min: 60, price: 800 }, token });
  assert.equal(created.status, 201);
});

test('admin: change password then old password fails', async () => {
  const login = await call('/api/admin/login', { method: 'POST', body: { username: 'admin', password: 'clinic123' } });
  const token = login.data.token;
  const change = await call('/api/admin/change-password', { method: 'POST', body: { current_password: 'clinic123', new_password: 'newsecret9' }, token });
  assert.equal(change.status, 200);
  const old = await call('/api/admin/login', { method: 'POST', body: { username: 'admin', password: 'clinic123' } });
  assert.equal(old.status, 401);
});
