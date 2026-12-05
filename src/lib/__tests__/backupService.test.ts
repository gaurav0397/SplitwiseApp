import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import type { Expense, Group, Settlement } from '../../types/models';
import {
  buildBackupFileName,
  createGroupBackupJson,
  createGroupBackupXlsx,
  parseAndValidateBackupJson,
  serializeGroupBackupJson,
} from '../backupService';

const sampleGroup: Group = {
  slug: 'goa-trip-abc123',
  name: 'Goa Trip',
  simplifyDebts: true,
  createdAt: 1700000000000,
  members: [
    { id: 'm1', name: 'Gaurav', upiId: 'gaurav@okicici' },
    { id: 'm2', name: 'Anish' },
    { id: 'm3', name: 'Navdeep' },
  ],
};

const sampleExpenses: Expense[] = [
  {
    id: 'e1',
    description: 'Beach Villa',
    amountPaise: 90000,
    paidById: 'm1',
    splitType: 'EQUAL',
    splits: [
      { memberId: 'm1', amountPaise: 30000 },
      { memberId: 'm2', amountPaise: 30000 },
      { memberId: 'm3', amountPaise: 30000 },
    ],
    date: new Date(2026, 8, 27, 12, 0, 0).getTime(),
    createdBy: 'm1',
  },
];

const sampleSettlements: Settlement[] = [
  {
    id: 's1',
    fromId: 'm2',
    toId: 'm1',
    amountPaise: 15000,
    date: new Date(2026, 8, 28, 12, 0, 0).getTime(),
  },
];

describe('backupService', () => {
  it('creates and validates a v1 JSON backup from in-memory state', () => {
    const backup = createGroupBackupJson(
      sampleGroup,
      sampleExpenses,
      sampleSettlements,
    );
    expect(backup.version).toBe(1);
    expect(backup.group.name).toBe('Goa Trip');
    expect(backup.group.members).toHaveLength(3);
    expect(backup.expenses).toHaveLength(1);
    expect(backup.settlements).toHaveLength(1);

    const jsonText = serializeGroupBackupJson(
      sampleGroup,
      sampleExpenses,
      sampleSettlements,
    );
    const parsed = parseAndValidateBackupJson(jsonText);
    expect(parsed.group.name).toBe('Goa Trip');
    expect(parsed.expenses[0].amountPaise).toBe(90000);
    expect(parsed.settlements[0].amountPaise).toBe(15000);
  });

  it('rejects malformed or unsupported backup JSON files', () => {
    expect(() => parseAndValidateBackupJson('not json')).toThrow(/Invalid JSON/i);
    expect(() =>
      parseAndValidateBackupJson(JSON.stringify({ version: 2 })),
    ).toThrow(/Unsupported backup version/i);
    expect(() =>
      parseAndValidateBackupJson(
        JSON.stringify({ version: 1, group: { name: 'Test', members: [] } }),
      ),
    ).toThrow(/at least one group member/i);
  });

  it('generates a two-sheet .xlsx workbook with Transactions and Balances', () => {
    const xlsxBytes = createGroupBackupXlsx(
      sampleGroup,
      sampleExpenses,
      sampleSettlements,
    );
    const wb = XLSX.read(xlsxBytes, { type: 'array' });

    expect(wb.SheetNames).toEqual(['Transactions', 'Balances']);

    const txRows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Transactions'], {
      header: 1,
    });
    expect(txRows[0]).toEqual([
      'Date',
      'Description',
      'Category',
      'Cost (INR)',
      'Paid By',
      'Gaurav',
      'Anish',
      'Navdeep',
    ]);
    // Expense row: Gaurav +600, Anish -300, Navdeep -300
    expect(txRows[1]).toEqual([
      '27-09-2026',
      'Beach Villa',
      'Expense',
      900,
      'Gaurav',
      600,
      -300,
      -300,
    ]);
    // Settlement row: Anish paid Gaurav ₹150 => Anish +150, Gaurav -150
    expect(txRows[2]).toEqual([
      '28-09-2026',
      'Anish paid Gaurav',
      'Payment',
      150,
      'Anish',
      -150,
      150,
      0,
    ]);

    const balanceRows = XLSX.utils.sheet_to_json<unknown[]>(
      wb.Sheets['Balances'],
      { header: 1 },
    );
    expect(balanceRows[0]).toEqual([
      'Member',
      'UPI ID',
      'Total Paid (INR)',
      'Total Share (INR)',
      'Net Balance (INR)',
    ]);
    // Gaurav: paid 900, share 300, received 150 => net +450
    expect(balanceRows[1]).toEqual(['Gaurav', 'gaurav@okicici', 900, 300, 450]);
    // Anish: paid 0, share 300, settled 150 => net -150
    expect(balanceRows[2]).toEqual(['Anish', '', 0, 300, -150]);
    // Navdeep: paid 0, share 300 => net -300
    expect(balanceRows[3]).toEqual(['Navdeep', '', 0, 300, -300]);
  });

  it('formats backup filenames deterministically', () => {
    const ts = new Date(2026, 11, 5, 12, 0, 0).getTime();
    expect(buildBackupFileName('goa-trip-abc123', 'json', ts)).toBe(
      'splitlocal-goa-trip-abc123-2026-12-05.json',
    );
    expect(buildBackupFileName('goa-trip-abc123', 'xlsx', ts)).toBe(
      'splitlocal-goa-trip-abc123-2026-12-05.xlsx',
    );
  });
});
