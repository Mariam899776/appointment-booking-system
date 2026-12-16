import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toCents, fromCents, toDecimalString, priceFromDb } from '../server/src/money.js';

test('toCents rounds to the piastre', () => {
  assert.equal(toCents(200), 20000);
  assert.equal(toCents('150.50'), 15050);
  assert.equal(toCents(0.1 + 0.2), 30);        // 0.30000000000000004
  assert.equal(toCents('1.005'), 101);          // rounded, not truncated
  assert.equal(toCents(undefined), NaN);
});

test('a decimal string round trips through cents', () => {
  assert.equal(toDecimalString(toCents('150.1')), '150.10');
  assert.equal(toDecimalString(toCents(99.999)), '100.00');
});

test('summing money in cents is exact where floats drift', () => {
  const prices = ['1.15', '1.15', '1.15'];
  const floatSum = prices.reduce((a, p) => a + Number(p), 0);
  const centsSum = prices.reduce((a, p) => a + toCents(p), 0);
  assert.notEqual(floatSum, 3.45);              // 3.4499999999999997 in floating point
  assert.equal(centsSum, 345);
  assert.equal(fromCents(centsSum), 3.45);
});

test('prices read back from Postgres numeric come back as numbers', () => {
  assert.equal(priceFromDb('350.00'), 350);
  assert.equal(priceFromDb('150.50'), 150.5);
  assert.equal(priceFromDb(null), 0);
  assert.equal(typeof priceFromDb('350.00'), 'number');
});

test('revenue totals add up exactly', () => {
  const revenue = ['150.10', '200.25', '99.99'].reduce((sum, v) => sum + toCents(v), 0);
  assert.equal(revenue, 45034);
  assert.equal(fromCents(revenue), 450.34);
});
