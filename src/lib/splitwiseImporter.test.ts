import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import {
  autoMatchFileMembers,
  CREATE_NEW_MEMBER_VALUE,
  parseSplitwiseDate,
  parseSplitwiseFile,
} from './splitwiseImporter';

function buildWorkbookBytes(rows: unknown[][], asCsv = false): ArrayBuffer {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
  if (asCsv) {
    const csv = XLSX.utils.sheet_to_csv(ws);
    return new TextEncoder().encode(csv).buffer;
  }
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return out;
}

describe('parseSplitwiseDate', () => {
  it('parses DD-MM-YYYY and YYYY-MM-DD dates', () => {
    const dmy = parseSplitwiseDate('27-09-2026');
    const iso = parseSplitwiseDate('2026-09-27');
    expect(dmy).not.toBeNull();
    expect(iso).toBe(dmy);

    const dt = new Date(dmy!);
    expect(dt.getFullYear()).toBe(2026);
    expect(dt.getMonth()).toBe(8); // September
    expect(dt.getDate()).toBe(27);
  });

  it('rejects invalid calendar dates and blank cells', () => {
    expect(parseSplitwiseDate('')).toBeNull();
    expect(parseSplitwiseDate('31-02-2026')).toBeNull();
    expect(parseSplitwiseDate('Total balance')).toBeNull();
  });
});

describe('parseSplitwiseFile', () => {
  it('parses expenses, rounding adjustments, settlements, and skips Total balance rows', () => {
    const rows: unknown[][] = [
      ['Goa Trip', '', '', '', '', '', '', '', ''],
      [
        'Date',
        'Description',
        'Category',
        'Cost',
        'Currency',
        'Gaurav Jaiswal',
        'Anish Singh',
        'navdeep mor',
        'Aditya Pratap Singh',
      ],
      // Single payer splits among 3 (10000 paise = ₹100; Splitwise rounds 33.33 / 33.33 / +66.67)
      ['27-09-2026', 'Cab', 'Transportation', 100, 'INR', 66.67, -33.33, -33.33, 0],
      // Standard equal 4-way dinner ₹1,200 paid by Anish
      ['2026-09-28', 'Dinner', 'Food and drink', 1200, 'INR', -300, 900, -300, -300],
      // Settlement payment from navdeep (+450) to Gaurav (-450)
      ['29-09-2026', 'navdeep mor paid Gaurav Jaiswal', 'Payment', 450, 'INR', -450, 0, 450, 0],
      // Summary row to skip
      ['', 'Total balance', '', '', 'INR', 216.67, 566.67, 116.67, -300],
    ];

    const buf = buildWorkbookBytes(rows, false);
    const parsed = parseSplitwiseFile(buf);

    expect(parsed.fileMembers).toEqual([
      'Gaurav Jaiswal',
      'Anish Singh',
      'navdeep mor',
      'Aditya Pratap Singh',
    ]);
    expect(parsed.expenses).toHaveLength(2);
    expect(parsed.settlements).toHaveLength(1);
    expect(parsed.totalExpensePaise).toBe(130000);

    // Check 1-paisa rounding adjustment on Cab (₹100 = 10000 paise)
    const cab = parsed.expenses[0];
    expect(cab.paidByFileMember).toBe('Gaurav Jaiswal');
    expect(cab.amountPaise).toBe(10000);
    expect(cab.splits.reduce((s, x) => s + x.amountPaise, 0)).toBe(10000);
    expect(cab.splits).toEqual(
      expect.arrayContaining([
        { fileMember: 'Anish Singh', amountPaise: 3333 },
        { fileMember: 'navdeep mor', amountPaise: 3333 },
        { fileMember: 'Gaurav Jaiswal', amountPaise: 3334 },
      ]),
    );

    // Check Dinner
    const dinner = parsed.expenses[1];
    expect(dinner.paidByFileMember).toBe('Anish Singh');
    expect(dinner.amountPaise).toBe(120000);
    expect(dinner.splits).toHaveLength(4);

    // Check Payment -> Settlement
    const payment = parsed.settlements[0];
    expect(payment.fromFileMember).toBe('navdeep mor');
    expect(payment.toFileMember).toBe('Gaurav Jaiswal');
    expect(payment.amountPaise).toBe(45000);
  });

  it('parses CSV exports identically', () => {
    const rows: unknown[][] = [
      ['Date', 'Description', 'Category', 'Cost', 'Currency', 'Amit', 'Rahul'],
      ['01-10-2026', 'Chai & Samosa', 'Dining', '150.50', 'INR', '75.25', '-75.25'],
    ];
    const csvBuf = buildWorkbookBytes(rows, true);
    const parsed = parseSplitwiseFile(csvBuf);

    expect(parsed.expenses).toHaveLength(1);
    expect(parsed.expenses[0].amountPaise).toBe(15050);
    expect(parsed.expenses[0].paidByFileMember).toBe('Amit');
    expect(parsed.expenses[0].splits).toEqual([
      { fileMember: 'Rahul', amountPaise: 7525 },
      { fileMember: 'Amit', amountPaise: 7525 },
    ]);
  });

  it('throws a clear error when required Splitwise header is missing', () => {
    const buf = buildWorkbookBytes([['Foo', 'Bar', 'Baz']]);
    expect(() => parseSplitwiseFile(buf)).toThrow(/Splitwise header/i);
  });
});

describe('autoMatchFileMembers', () => {
  it('matches by case-insensitive full name or first name and falls back to create', () => {
    const groupMembers = [
      { id: 'm1', name: 'Gaurav' },
      { id: 'm2', name: 'Anish Singh' },
    ];
    const map = autoMatchFileMembers(
      ['Gaurav Jaiswal', 'anish singh', 'navdeep mor'],
      groupMembers,
    );

    expect(map['Gaurav Jaiswal']).toBe('m1');
    expect(map['anish singh']).toBe('m2');
    expect(map['navdeep mor']).toBe(CREATE_NEW_MEMBER_VALUE);
  });
});
