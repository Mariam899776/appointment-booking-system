// Slot generation and overlap logic. Pure functions + thin DB helpers,
// so the core rules are unit-testable without a server.

export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function toMin(hhmm) {
  // "09:30" becomes 570. Everything inside the app works in minutes, so adding a
  // duration is plain arithmetic.
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function toHHMM(min) {
  // The other way round, for showing a time in the browser.
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
}

// weekday with 0 = Sunday for a YYYY-MM-DD date string (local time)
export function weekdayOf(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d).getDay(); // JS: 0 = Sunday, matches our convention
}

export function overlaps(aStart, aEnd, bStart, bEnd) {
  // Two bookings clash only when each one starts before the other ends.
  // Touching ends, such as 10:00 to 11:00 and 11:00 to 12:00, are not a clash.
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Available start times for a staff member on a date.
 * @param hours    {start_min, end_min} | null  (working window, null = day off)
 * @param taken    array of {start_min, end_min} already booked
 * @param duration service duration in minutes
 * @param step     slot granularity in minutes
 * @param nowMin   minutes since midnight "now" (bookings in the past are hidden), or null to ignore
 */
export function availableSlots(hours, taken, duration, step, nowMin = null) {
  if (!hours) return [];   // null means that person is off that day
  const slots = [];
  // Walk the working day in steps and keep a start time only if the whole service
  // fits before the end of the day and does not run into a booking already made.
  for (let start = hours.start_min; start + duration <= hours.end_min; start += step) {
    const end = start + duration;
    if (nowMin !== null && start <= nowMin) continue;   // a slot that already passed today
    if (taken.some((b) => overlaps(start, end, b.start_min, b.end_min))) continue;
    slots.push(start);
  }
  return slots;
}

export function isValidDate(s) {
  // The shape has to be YYYY-MM-DD and the date has to be a real one, so 2026-02-31
  // is refused even though it looks right. new Date('2026-02-31') rolls over to
  // 3 March instead of failing, so the parts are compared back after parsing.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function todayStr(now = new Date()) {
  // Local date as YYYY-MM-DD. Built by hand instead of toISOString(), because
  // toISOString() uses UTC and would flip the day near midnight in Cairo.
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function nowMinutes(now = new Date()) {
  return now.getHours() * 60 + now.getMinutes();
}

// "Now" in the business timezone (default Cairo), so day boundaries and
// past-slot checks are correct even when the server runs in UTC.
export function localNow(tz = process.env.BIZ_TZ || 'Africa/Cairo') {
  return new Date(new Date().toLocaleString('en-US', { timeZone: tz }));
}

export function addDays(dateStr, n) {
  // Adds days to a date string and gives back a date string. The Date object is only
  // there to handle month ends and leap years for us.
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + n);
  return todayStr(dt);
}
