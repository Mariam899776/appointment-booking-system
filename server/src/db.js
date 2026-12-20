import pg from 'pg';
import { hashPassword } from './auth.js';

// Postgres data layer (Neon in production, any DATABASE_URL locally).
export async function initDb(connectionString) {
  const pool = new pg.Pool({
    connectionString,
    ssl: connectionString.includes('localhost') ? false : { rejectUnauthorized: false },
    max: 3,
  });
  await migrate(pool);
  await seed(pool);
  return pool;
}

async function migrate(db) {
  await db.query(`
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS services (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    duration_min INTEGER NOT NULL CHECK (duration_min BETWEEN 5 AND 480),
    price numeric(10,2) NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    sort INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS staff (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS staff_hours (
    id SERIAL PRIMARY KEY,
    staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
    weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6), -- 0 = Sunday
    start_min INTEGER NOT NULL,
    end_min INTEGER NOT NULL,
    UNIQUE (staff_id, weekday)
  );
  CREATE TABLE IF NOT EXISTS blocked_days (
    date TEXT PRIMARY KEY, -- YYYY-MM-DD
    reason TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS bookings (
    id SERIAL PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    service_id INTEGER NOT NULL REFERENCES services(id),
    staff_id INTEGER NOT NULL REFERENCES staff(id),
    date TEXT NOT NULL,
    start_min INTEGER NOT NULL,
    end_min INTEGER NOT NULL,
    customer_name TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','completed','cancelled','no_show')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_bookings_slot ON bookings (staff_id, date, start_min, end_min);
  CREATE INDEX IF NOT EXISTS idx_bookings_phone ON bookings (customer_phone);
  `);
  // Price used to be stored as a float, which drifts once amounts are added up
  // (150.10 is held as 150.100006...). Existing databases are converted in place to
  // the exact type, keeping the value to the piastre.
  const priceCol = (await db.query(
    "SELECT data_type FROM information_schema.columns WHERE table_name='services' AND column_name='price'"
  )).rows[0];
  if (priceCol && priceCol.data_type !== 'numeric') {
    await db.query('ALTER TABLE services ALTER COLUMN price TYPE numeric(10,2) USING round(price::numeric, 2)');
  }
}

async function seed(db) {
  const has = (await db.query('SELECT COUNT(*) AS n FROM services')).rows[0].n;
  const set = (k, v) => db.query('INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO NOTHING', [k, v]);
  await set('business_name', 'Nour Dental Clinic');
  await set('business_phone', '01000000000');
  await set('whatsapp', '201000000000');
  await set('slot_step_min', '30');
  await set('booking_window_days', '14');
  await set('admin_username', 'admin');
  const pw = await db.query("SELECT value FROM settings WHERE key='admin_password_hash'");
  if (!pw.rows[0]) {
    // The first password comes from ADMIN_PASSWORD. Nothing is generated and nothing is
    // printed, so a database that is missing the variable simply has the admin page closed
    // until it is set and the app is restarted.
    const initial = process.env.ADMIN_PASSWORD || '';
    if (initial) {
      await set('admin_password_hash', hashPassword(initial));
    } else {
      console.log('No admin password yet: set ADMIN_PASSWORD and restart, or keep using the one already stored.');
    }
  }
  if (Number(has) > 0) return;

  const svc = (n, d, p, s) => db.query('INSERT INTO services (name, duration_min, price, sort) VALUES ($1,$2,$3,$4)', [n, d, p, s]);
  await svc('General checkup', 30, 200, 1);
  await svc('Teeth cleaning and polishing', 45, 350, 2);
  await svc('Dental filling', 60, 500, 3);
  await svc('Orthodontic follow-up', 30, 250, 4);

  const st = await db.query("INSERT INTO staff (name, title) VALUES ($1,$2) RETURNING id", ['Dr. Ahmed Mahmoud', 'Dentist']);
  const d1 = st.rows[0].id;
  const d2 = (await db.query("INSERT INTO staff (name, title) VALUES ($1,$2) RETURNING id", ['Dr. Sara Ali', 'Orthodontist'])).rows[0].id;

  // Sunday(0) to Thursday(4), 10:00-21:00. Friday/Saturday off.
  for (const sid of [d1, d2]) {
    for (let w = 0; w <= 4; w++) {
      await db.query('INSERT INTO staff_hours (staff_id, weekday, start_min, end_min) VALUES ($1,$2,$3,$4)', [sid, w, 600, 1260]);
    }
  }
}

export async function one(db, sql, params = []) {
  return (await db.query(sql, params)).rows[0];
}

export async function all(db, sql, params = []) {
  return (await db.query(sql, params)).rows;
}

export async function getSetting(db, key, fallback = '') {
  const row = await one(db, 'SELECT value FROM settings WHERE key=$1', [key]);
  return row ? row.value : fallback;
}
