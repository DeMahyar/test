import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatPersianDecimal,
  formatPersianNumber,
  formatPersianTimer,
  toPersianDigits,
} from './persian';

test('toPersianDigits converts all ASCII digits 0-9 cleanly', () => {
  assert.equal(toPersianDigits('0123456789'), '۰۱۲۳۴۵۶۷۸۹');
  assert.equal(toPersianDigits('120 متر'), '۱۲۰ متر');
});

test('formatPersianNumber groups thousands with Persian separator', () => {
  assert.equal(formatPersianNumber(0), '۰');
  assert.equal(formatPersianNumber(350), '۳۵۰');
  assert.equal(formatPersianNumber(12500), '۱۲٬۵۰۰');
});

test('formatPersianDecimal uses Persian decimal point', () => {
  assert.equal(formatPersianDecimal(9.81, 1), '۹٫۸');
  assert.equal(formatPersianDecimal(0.48, 2), '۰٫۴۸');
});

test('formatPersianTimer renders Persian MM:SS', () => {
  assert.equal(formatPersianTimer(0), '۰۰:۰۰');
  assert.equal(formatPersianTimer(75.4), '۰۱:۱۵');
  assert.equal(formatPersianTimer(-3), '۰۰:۰۰');
});
