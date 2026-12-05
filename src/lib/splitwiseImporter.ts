import * as XLSX from 'xlsx';
import type { Member } from '../types/models';

export const CREATE_NEW_MEMBER_VALUE = '__CREATE__';

export interface ParsedSplitwiseExpense {
  kind: 'EXPENSE';
  description: string;
  amountPaise: number;
  paidByFileMember: string;
  splitType: 'EXACT';
  splits: Array<{ fileMember: string; amountPaise: number }>;
  date: number;
}

export interface ParsedSplitwiseSettlement {
  kind: 'SETTLEMENT';
  description: string;
  fromFileMember: string;
  toFileMember: string;
  amountPaise: number;
  date: number;
}

export interface ParsedSplitwiseResult {
  fileMembers: string[];
  expenses: ParsedSplitwiseExpense[];
  settlements: ParsedSplitwiseSettlement[];
  totalExpensePaise: number;
  skippedRows: number;
}

function makeNoonTimestamp(year: number, month: number, day: number): number | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day, 12, 0, 0, 0);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date.getTime();
}

/**
 * Parse DD-MM-YYYY, YYYY-MM-DD, DD/MM/YYYY, Date objects, or Excel serial dates
 * into a local-noon Unix timestamp (ms).
 */
export function parseSplitwiseDate(cell: unknown): number | null {
  if (cell === null || cell === undefined || cell === '') return null;

  if (cell instanceof Date) {
    if (Number.isNaN(cell.getTime())) return null;
    return makeNoonTimestamp(
      cell.getFullYear(),
      cell.getMonth() + 1,
      cell.getDate(),
    );
  }

  if (typeof cell === 'number' && Number.isFinite(cell)) {
    const parsed = XLSX.SSF.parse_date_code(cell);
    if (!parsed || !parsed.y || !parsed.m || !parsed.d) return null;
    return makeNoonTimestamp(parsed.y, parsed.m, parsed.d);
  }

  const text = String(cell).trim();
  if (!text) return null;

  // YYYY-MM-DD or YYYY/MM/DD (with optional time suffix)
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/.exec(text);
  if (isoMatch) {
    return makeNoonTimestamp(
      Number.parseInt(isoMatch[1], 10),
      Number.parseInt(isoMatch[2], 10),
      Number.parseInt(isoMatch[3], 10),
    );
  }

  // DD-MM-YYYY or DD/MM/YYYY (with optional time suffix)
  const dmyMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[T\s].*)?$/.exec(text);
  if (dmyMatch) {
    return makeNoonTimestamp(
      Number.parseInt(dmyMatch[3], 10),
      Number.parseInt(dmyMatch[2], 10),
      Number.parseInt(dmyMatch[1], 10),
    );
  }

  return null;
}

function parseSheetNumber(cell: unknown): number | null {
  if (typeof cell === 'number') {
    return Number.isFinite(cell) ? cell : null;
  }
  if (typeof cell === 'string') {
    const cleaned = cell.replace(/,/g, '').trim();
    if (!cleaned) return null;
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

function toPaise(val: number): number {
  const rounded = Math.round(val * 100);
  return Object.is(rounded, -0) ? 0 : rounded;
}

interface HeaderColumns {
  headerRowIndex: number;
  dateCol: number;
  descriptionCol: number;
  categoryCol: number;
  costCol: number;
  currencyCol: number;
  memberCols: Array<{ colIndex: number; name: string }>;
}

function findHeaderColumns(rows: unknown[][]): HeaderColumns {
  for (let rowIdx = 0; rowIdx < rows.length; rowIdx += 1) {
    const row = rows[rowIdx];
    if (!Array.isArray(row)) continue;

    const normalized = row.map((cell) => String(cell ?? '').trim().toLowerCase());
    const dateCol = normalized.indexOf('date');
    const descriptionCol = normalized.indexOf('description');
    const categoryCol = normalized.indexOf('category');
    const costCol = normalized.indexOf('cost');
    const currencyCol = normalized.indexOf('currency');

    if (
      dateCol !== -1 &&
      descriptionCol !== -1 &&
      categoryCol !== -1 &&
      costCol !== -1 &&
      currencyCol !== -1
    ) {
      const memberCols: Array<{ colIndex: number; name: string }> = [];
      for (let colIdx = currencyCol + 1; colIdx < row.length; colIdx += 1) {
        const name = String(row[colIdx] ?? '').trim();
        if (name) {
          memberCols.push({ colIndex: colIdx, name });
        }
      }

      if (memberCols.length === 0) {
        throw new Error(
          'Found Splitwise header, but no member columns appear after Currency.',
        );
      }

      return {
        headerRowIndex: rowIdx,
        dateCol,
        descriptionCol,
        categoryCol,
        costCol,
        currencyCol,
        memberCols,
      };
    }
  }

  throw new Error(
    'Could not find Splitwise header columns (Date, Description, Category, Cost, Currency).',
  );
}

/**
 * Parse an official Splitwise .xlsx / .xls / .csv export buffer into
 * integer-paise Expense and Settlement entries.
 */
export function parseSplitwiseFile(
  arrayBuffer: ArrayBuffer | Uint8Array,
): ParsedSplitwiseResult {
  const workbook = XLSX.read(arrayBuffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('The uploaded spreadsheet has no sheets.');
  }

  const sheet = workbook.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: '',
  });

  const header = findHeaderColumns(rows);
  const fileMembers = header.memberCols.map((m) => m.name);

  const expenses: ParsedSplitwiseExpense[] = [];
  const settlements: ParsedSplitwiseSettlement[] = [];
  let totalExpensePaise = 0;
  let skippedRows = 0;

  for (let i = header.headerRowIndex + 1; i < rows.length; i += 1) {
    const row = rows[i];
    if (!Array.isArray(row)) {
      skippedRows += 1;
      continue;
    }

    const hasAnyValue = row.some((c) => String(c ?? '').trim() !== '');
    if (!hasAnyValue) {
      continue;
    }

    const description = String(row[header.descriptionCol] ?? '').trim();
    if (description.toLowerCase() === 'total balance') {
      skippedRows += 1;
      continue;
    }

    const dateMs = parseSplitwiseDate(row[header.dateCol]);
    if (dateMs === null) {
      skippedRows += 1;
      continue;
    }

    const category = String(row[header.categoryCol] ?? '').trim().toLowerCase();
    const costNum = parseSheetNumber(row[header.costCol]);
    if (costNum === null) {
      skippedRows += 1;
      continue;
    }
    const costPaise = toPaise(costNum);

    const memberNets: Array<{ fileMember: string; netPaise: number }> = [];
    for (const mc of header.memberCols) {
      const val = parseSheetNumber(row[mc.colIndex]);
      const netPaise = val !== null ? toPaise(val) : 0;
      if (netPaise !== 0) {
        memberNets.push({ fileMember: mc.name, netPaise });
      }
    }

    if (memberNets.length === 0) {
      skippedRows += 1;
      continue;
    }

    if (category === 'payment') {
      const positives = memberNets
        .filter((m) => m.netPaise > 0)
        .sort((a, b) => b.netPaise - a.netPaise);
      const negatives = memberNets
        .filter((m) => m.netPaise < 0)
        .sort((a, b) => a.netPaise - b.netPaise);

      if (positives.length === 0 || negatives.length === 0) {
        skippedRows += 1;
        continue;
      }

      const amountPaise = positives[0].netPaise;
      if (amountPaise <= 0) {
        skippedRows += 1;
        continue;
      }

      settlements.push({
        kind: 'SETTLEMENT',
        description: description || 'Payment',
        fromFileMember: positives[0].fileMember,
        toFileMember: negatives[0].fileMember,
        amountPaise,
        date: dateMs,
      });
      continue;
    }

    // Expense row
    if (costPaise <= 0) {
      skippedRows += 1;
      continue;
    }

    const positives = memberNets
      .filter((m) => m.netPaise > 0)
      .sort((a, b) => b.netPaise - a.netPaise);

    if (positives.length === 0) {
      skippedRows += 1;
      continue;
    }

    const primaryPayer = positives[0];
    const splitsMap = new Map<string, number>();

    for (const entry of memberNets) {
      if (entry.netPaise < 0) {
        splitsMap.set(entry.fileMember, Math.abs(entry.netPaise));
      }
    }

    const payerOwnOwed = Math.max(0, costPaise - primaryPayer.netPaise);
    if (payerOwnOwed > 0) {
      splitsMap.set(primaryPayer.fileMember, payerOwnOwed);
    }

    const currentSum = Array.from(splitsMap.values()).reduce((s, v) => s + v, 0);
    const diff = costPaise - currentSum;

    if (diff !== 0) {
      const currentPayerSplit = splitsMap.get(primaryPayer.fileMember) ?? 0;
      const adjusted = currentPayerSplit + diff;
      if (adjusted > 0) {
        splitsMap.set(primaryPayer.fileMember, adjusted);
      } else if (adjusted === 0) {
        splitsMap.delete(primaryPayer.fileMember);
      } else {
        // Fallback if payer had 0 share and negative rounding overflowed
        splitsMap.delete(primaryPayer.fileMember);
        const largestDebtor = Array.from(splitsMap.entries()).sort(
          (a, b) => b[1] - a[1],
        )[0];
        if (largestDebtor) {
          splitsMap.set(
            largestDebtor[0],
            Math.max(0, largestDebtor[1] + adjusted),
          );
        }
      }
    }

    const splits = Array.from(splitsMap.entries())
      .filter(([, amountPaise]) => amountPaise > 0)
      .map(([fileMember, amountPaise]) => ({ fileMember, amountPaise }));

    const finalSum = splits.reduce((s, x) => s + x.amountPaise, 0);
    if (finalSum !== costPaise || splits.length === 0) {
      skippedRows += 1;
      continue;
    }

    expenses.push({
      kind: 'EXPENSE',
      description: description || 'Expense',
      amountPaise: costPaise,
      paidByFileMember: primaryPayer.fileMember,
      splitType: 'EXACT',
      splits,
      date: dateMs,
    });
    totalExpensePaise += costPaise;
  }

  return {
    fileMembers,
    expenses,
    settlements,
    totalExpensePaise,
    skippedRows,
  };
}

/**
 * Auto-match file member names to existing group members by case-insensitive
 * full name or first-name similarity, defaulting unmatched entries to CREATE_NEW_MEMBER_VALUE.
 */
export function autoMatchFileMembers(
  fileMembers: string[],
  groupMembers: Member[],
): Record<string, string> {
  const mapping: Record<string, string> = {};
  const usedGroupIds = new Set<string>();

  // Pass 1: exact case-insensitive full name match
  for (const fileName of fileMembers) {
    const norm = fileName.trim().toLowerCase();
    const exact = groupMembers.find(
      (gm) =>
        !usedGroupIds.has(gm.id) && gm.name.trim().toLowerCase() === norm,
    );
    if (exact) {
      mapping[fileName] = exact.id;
      usedGroupIds.add(exact.id);
    }
  }

  // Pass 2: case-insensitive first name or prefix match
  for (const fileName of fileMembers) {
    if (mapping[fileName]) continue;
    const norm = fileName.trim().toLowerCase();
    const firstToken = norm.split(/\s+/)[0] ?? '';
    if (!firstToken) {
      mapping[fileName] = CREATE_NEW_MEMBER_VALUE;
      continue;
    }

    const match = groupMembers.find((gm) => {
      if (usedGroupIds.has(gm.id)) return false;
      const gmNorm = gm.name.trim().toLowerCase();
      const gmFirst = gmNorm.split(/\s+/)[0] ?? '';
      return (
        gmFirst === firstToken ||
        gmNorm.startsWith(firstToken) ||
        norm.startsWith(gmFirst)
      );
    });

    if (match) {
      mapping[fileName] = match.id;
      usedGroupIds.add(match.id);
    } else {
      mapping[fileName] = CREATE_NEW_MEMBER_VALUE;
    }
  }

  return mapping;
}
