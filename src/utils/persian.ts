/**
 * Pure Persian localization and numeral formatting helpers.
 * Converts all displayed digits into Persian numerals (۰۱۲۳۴۵۶۷۸۹) without
 * altering underlying numeric math or state.
 */

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'] as const;

export function toPersianDigits(input: string | number): string {
  const str = String(input);
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      out += PERSIAN_DIGITS[code - 48];
    } else {
      out += str[i];
    }
  }
  return out;
}

/**
 * Formats an integer with Persian thousand separators (٬) and Persian digits.
 */
export function formatPersianNumber(value: number): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  const sign = safe < 0 ? '−' : '';
  const absStr = String(Math.abs(safe));
  const grouped = absStr.replace(/\B(?=(\d{3})+(?!\d))/g, '٬');
  return sign + toPersianDigits(grouped);
}

/**
 * Formats a decimal number using Persian digits and the Persian decimal separator (٫).
 */
export function formatPersianDecimal(value: number, fractionDigits = 1): string {
  const safe = Number.isFinite(value) ? value : 0;
  const fixed = safe.toFixed(fractionDigits).replace('.', '٫');
  return toPersianDigits(fixed);
}

/**
 * Formats elapsed run time (seconds) as Persian MM:SS (e.g. ۰۰:۰۰, ۰۱:۲۴).
 */
export function formatPersianTimer(elapsedSec: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(elapsedSec) ? elapsedSec : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return toPersianDigits(`${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`);
}
