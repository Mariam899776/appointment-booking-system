// Money helpers.
//
// Every addition, multiplication and comparison happens in integer piastres (cents),
// never in floating point. Prices are stored as numeric(10,2), which Postgres keeps
// exact, and are only turned back into a decimal number at the edges, where the pages
// and the admin forms expect one.

export function toCents(value) {
  // A string is read digit by digit, so "1.005" becomes 101 rather than 100 (1.005 * 100
  // is 100.49999999999999 in binary floating point).
  if (typeof value === 'string') {
    const text = value.trim();
    if (!/^-?\d*(\.\d*)?$/.test(text) || !/\d/.test(text)) return NaN;
    const negative = text.startsWith('-');
    const [whole, frac = ''] = (negative ? text.slice(1) : text).split('.');
    let cents = Number(whole || '0') * 100 + Number((frac + '00').slice(0, 2));
    if (Number(frac[2] || 0) >= 5) cents += 1;
    return negative ? -cents : cents;
  }
  const n = Number(value);
  if (!Number.isFinite(n)) return NaN;
  return Math.round(n * 100);
}

export function fromCents(cents) {
  const n = Number(cents);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n) / 100;
}

// The value handed to Postgres for a numeric(10,2) column.
export function toDecimalString(cents) {
  return (Math.round(Number(cents)) / 100).toFixed(2);
}

// A price read back from the database, as the number the client already expects.
export function priceFromDb(value) {
  if (value === null || value === undefined || value === '') return 0;
  return fromCents(toCents(value));
}
