const indianWholeFormatter = new Intl.NumberFormat('en-IN', {
  maximumFractionDigits: 0,
});

const indianDecimalFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Format integer paise into Indian Rupee display string.
 * Examples:
 *  - 125050 -> "₹1,250.50"
 *  - 125000 -> "₹1,250"
 *  - -45000 -> "-₹450"
 */
export function formatINR(paise: number): string {
  const safePaise = Math.round(paise);
  const sign = safePaise < 0 ? '-' : '';
  const absPaise = Math.abs(safePaise);
  const rupees = absPaise / 100;

  if (absPaise % 100 === 0) {
    return `${sign}₹${indianWholeFormatter.format(rupees)}`;
  }
  return `${sign}₹${indianDecimalFormatter.format(rupees)}`;
}

/**
 * Format integer paise as plain decimal rupees string for UPI URI `am` parameter
 * (no commas, 2 decimal places when fractional, or integer/2 decimals).
 */
export function formatRupeesForInput(paise: number): string {
  const absPaise = Math.max(0, Math.round(paise));
  const whole = Math.floor(absPaise / 100);
  const frac = absPaise % 100;
  if (frac === 0) {
    return String(whole);
  }
  return `${whole}.${String(frac).padStart(2, '0')}`;
}

export function formatRupeesForUPI(paise: number): string {
  const absPaise = Math.max(0, Math.round(paise));
  const whole = Math.floor(absPaise / 100);
  const frac = absPaise % 100;
  return `${whole}.${String(frac).padStart(2, '0')}`;
}

/**
 * Parse a user-entered rupee string (e.g. "1250.50", "450", "12.5") strictly
 * into integer paise without floating-point multiplication errors.
 * Returns null if the input is empty or invalid.
 */
export function parseRupeesToPaise(input: string): number | null {
  const trimmed = input.replace(/,/g, '').trim();
  if (!trimmed) return null;

  const match = /^(\d+)(?:\.(\d{0,2}))?$/.exec(trimmed);
  if (!match) return null;

  const wholePart = Number.parseInt(match[1], 10);
  const fracStr = (match[2] ?? '').padEnd(2, '0');
  const fracPart = fracStr ? Number.parseInt(fracStr, 10) : 0;

  const paise = wholePart * 100 + fracPart;
  if (!Number.isSafeInteger(paise)) return null;
  return paise;
}
