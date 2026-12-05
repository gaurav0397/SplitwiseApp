import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import {
  autoMatchFileMembers,
  CREATE_NEW_MEMBER_VALUE,
  parseSplitwiseDate,
  parseSplitwiseFile,
} from '../splitwiseImporter';

function buildXlsxBuffer(rows: unknown[][]): ArrayBuffer {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Expenses');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

function buildCsvBuffer(rows: unknown[][]): ArrayBuffer {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const csv = XLSX.utils.sheet_to_csv(ws);
  return new TextEncoder().encode(csv).buffer;
}

describe('parseSplitwiseDate', () => {
  it('parses DD-MM-YYYY (e.g. 27-09-2026) and YYYY-MM-DD into Unix ms timestamps', () => {
    const dmy = parseSplitwiseDate('27-09-2026');
    const iso = parseSplitwiseDate('2026-09-27');
    expect(dmy).not.toBeNull();
    expect(iso).toBe(dmy);

    const parsed = new Date(dmy!);
    expect(parsed.getFullYear()).toBe(2026);
    expect(parsed.getMonth()).toBe(8);
    expect(parsed.getDate()).toBe(27);
  });

  it('rejects invalid dates and summary labels', () => {
    expect(parseSplitwiseDate('')).toBeNull();
    expect(parseSplitwiseDate('31-02-2026')).toBeNull();
    expect(parseSplitwiseDate('Total balance')).toBeNull();
  });
});

describe('parseSplitwiseFile (in-memory .xlsx & .csv)', () => {
  it('parses official Splitwise export layout with blank row 2, DD-MM-YYYY dates, Payment rows, and Total balance footer', () => {
    const rows: unknown[][] = [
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
      // Blank row 2 (standard Splitwise spreadsheet spacing)
      ['', '', '', '', '', '', '', '', ''],
      // Single-payer expense: Cost 683, Gaurav +512.25, 3 others at -170.75
      [
        '27-09-2026',
        'Beach Shack Lunch',
        'Food and drink',
        683,
        'INR',
        512.25,
        -170.75,
        -170.75,
        -170.75,
      ],
      // Expense with zero-involvement member (navdeep = 0, Aditya = 0)
      [
        '28-09-2026',
        'Scooter Fuel',
        'Transportation',
        300,
        'INR',
        -150,
        150,
        0,
        0,
      ],
      // Payment row -> routed to settlements (+amount = from, -amount = to)
      [
        '29-09-2026',
        'Anish Singh paid Gaurav Jaiswal',
        'Payment',
        170.75,
        'INR',
        -170.75,
        170.75,
        0,
        0,
      ],
      // Blank row before footer
      ['', '', '', '', '', '', '', '', ''],
      // Summary footer row -> skipped
      ['', 'Total balance', '', '', 'INR', 191.5, 150, -170.75, -170.75],
    ];

    const buffer = buildXlsxBuffer(rows);
    const parsed = parseSplitwiseFile(buffer);

    expect(parsed.fileMembers).toEqual([
      'Gaurav Jaiswal',
      'Anish Singh',
      'navdeep mor',
      'Aditya Pratap Singh',
    ]);
    expect(parsed.expenses).toHaveLength(2);
    expect(parsed.settlements).toHaveLength(1);
    expect(parsed.totalExpensePaise).toBe(68300 + 30000);

    // Verify Date & reverse-engineered Cost 683 expense
    const lunch = parsed.expenses[0];
    const lunchDate = new Date(lunch.date);
    expect(lunchDate.getFullYear()).toBe(2026);
    expect(lunchDate.getMonth()).toBe(8);
    expect(lunchDate.getDate()).toBe(27);
    expect(lunch.amountPaise).toBe(68300);
    expect(lunch.paidByFileMember).toBe('Gaurav Jaiswal');
    expect(lunch.splitType).toBe('EXACT');
    expect(lunch.splits.reduce((s, x) => s + x.amountPaise, 0)).toBe(68300);
    expect(lunch.splits).toEqual(
      expect.arrayContaining([
        { fileMember: 'Gaurav Jaiswal', amountPaise: 17075 },
        { fileMember: 'Anish Singh', amountPaise: 17075 },
        { fileMember: 'navdeep mor', amountPaise: 17075 },
        { fileMember: 'Aditya Pratap Singh', amountPaise: 17075 },
      ]),
    );

    // Verify zero-involvement members are excluded
    const fuel = parsed.expenses[1];
    expect(fuel.paidByFileMember).toBe('Anish Singh');
    expect(fuel.splits).toHaveLength(2);
    expect(fuel.splits.map((s) => s.fileMember)).not.toContain('navdeep mor');
    expect(fuel.splits.map((s) => s.fileMember)).not.toContain(
      'Aditya Pratap Singh',
    );

    // Verify Payment row routed to settlements (+amount = from, -amount = to)
    const settlement = parsed.settlements[0];
    expect(settlement.fromFileMember).toBe('Anish Singh');
    expect(settlement.toFileMember).toBe('Gaurav Jaiswal');
    expect(settlement.amountPaise).toBe(17075);
  });

  it('reconciles 1-paisa rounding differences when spreadsheet decimals are converted to integer paise', () => {
    const rows: unknown[][] = [
      ['Date', 'Description', 'Category', 'Cost', 'Currency', 'Gaurav', 'Anish', 'Navdeep'],
      ['', '', '', '', '', '', '', ''],
      // Cost: 317 -> 31700 paise; -105.67 and -105.66 => payer net +211.33 => exact match
      ['30-09-2026', 'Exact Split', 'General', 317, 'INR', 211.33, -105.67, -105.66],
      // Cost: 317 -> 31700 paise; Splitwise rounded both debtors to -105.67 and payer to +211.33 (sum = 31701 -> off by 1 paisa)
      ['01-10-2026', 'Rounded Split', 'General', 317, 'INR', 211.33, -105.67, -105.67],
      ['', 'Total balance', '', '', 'INR', 422.66, -211.34, -211.33],
    ];

    const parsed = parseSplitwiseFile(buildXlsxBuffer(rows));
    expect(parsed.expenses).toHaveLength(2);

    const exact = parsed.expenses[0];
    expect(exact.splits.reduce((s, x) => s + x.amountPaise, 0)).toBe(31700);
    expect(exact.splits).toEqual(
      expect.arrayContaining([
        { fileMember: 'Gaurav', amountPaise: 10567 },
        { fileMember: 'Anish', amountPaise: 10567 },
        { fileMember: 'Navdeep', amountPaise: 10566 },
      ]),
    );

    const rounded = parsed.expenses[1];
    expect(rounded.splits.reduce((s, x) => s + x.amountPaise, 0)).toBe(31700);
    expect(rounded.splits).toEqual(
      expect.arrayContaining([
        { fileMember: 'Gaurav', amountPaise: 10566 },
        { fileMember: 'Anish', amountPaise: 10567 },
        { fileMember: 'Navdeep', amountPaise: 10567 },
      ]),
    );
  });

  it('parses CSV exports and throws on invalid headers', () => {
    const csvRows: unknown[][] = [
      ['Date', 'Description', 'Category', 'Cost', 'Currency', 'Amit', 'Rahul'],
      ['02-10-2026', 'Filter Coffee', 'Dining', '150.50', 'INR', '75.25', '-75.25'],
    ];

    const parsed = parseSplitwiseFile(buildCsvBuffer(csvRows));
    expect(parsed.expenses).toHaveLength(1);
    expect(parsed.expenses[0].amountPaise).toBe(15050);

    expect(() =>
      parseSplitwiseFile(buildXlsxBuffer([['Invalid', 'Header', 'Row']])),
    ).toThrow(/Splitwise header/i);
  });
});

describe('autoMatchFileMembers', () => {
  it('matches case-insensitively by full name or first name and marks unmatched as new', () => {
    const groupMembers = [
      { id: 'm1', name: 'Gaurav' },
      { id: 'm2', name: 'Anish Singh' },
    ];
    const mapped = autoMatchFileMembers(
      ['Gaurav Jaiswal', 'anish singh', 'navdeep mor'],
      groupMembers,
    );

    expect(mapped['Gaurav Jaiswal']).toBe('m1');
    expect(mapped['anish singh']).toBe('m2');
    expect(mapped['navdeep mor']).toBe(CREATE_NEW_MEMBER_VALUE);
  });
});
