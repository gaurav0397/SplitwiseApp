import {
  collection,
  doc,
  runTransaction,
  writeBatch,
} from 'firebase/firestore';
import * as XLSX from 'xlsx';
import type { Expense, Group, Member, Settlement } from '../types/models';
import { getDb, trackFirestoreWrite } from './firebase';
import { calculateGroupBalances } from './ledgerEngine';
import { createGroupSlug } from './slug';

export interface GroupBackupV1 {
  version: 1;
  exportedAt: number;
  group: {
    name: string;
    simplifyDebts: boolean;
    members: Member[];
  };
  expenses: Expense[];
  settlements: Settlement[];
}

export interface RestoreBackupSummary {
  groupSlug: string;
  restoredExpenses: number;
  restoredSettlements: number;
  addedMembers: number;
  createdNewGroup: boolean;
}

function formatDateDMY(timestampMs: number): string {
  const d = new Date(timestampMs);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}-${month}-${year}`;
}

function formatDateISO(timestampMs: number): string {
  const d = new Date(timestampMs);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function paiseToRupeesNumber(paise: number): number {
  return Number((paise / 100).toFixed(2));
}

export function buildBackupFileName(
  groupSlug: string,
  extension: 'json' | 'xlsx',
  exportedAt = Date.now(),
): string {
  const safeSlug = groupSlug.replace(/[^a-zA-Z0-9_-]/g, '-') || 'group';
  return `splitlocal-${safeSlug}-${formatDateISO(exportedAt)}.${extension}`;
}

/**
 * Create a versioned JSON backup directly from in-memory group state (0 Firestore reads).
 */
export function createGroupBackupJson(
  group: Pick<Group, 'name' | 'simplifyDebts' | 'members'>,
  expenses: Expense[],
  settlements: Settlement[],
): GroupBackupV1 {
  return {
    version: 1,
    exportedAt: Date.now(),
    group: {
      name: group.name,
      simplifyDebts: group.simplifyDebts,
      members: group.members.map((m) =>
        m.upiId ? { id: m.id, name: m.name, upiId: m.upiId } : { id: m.id, name: m.name },
      ),
    },
    expenses: expenses.map((e) => ({ ...e })),
    settlements: settlements.map((s) => ({ ...s })),
  };
}

export function serializeGroupBackupJson(
  group: Pick<Group, 'name' | 'simplifyDebts' | 'members'>,
  expenses: Expense[],
  settlements: Settlement[],
): string {
  return JSON.stringify(
    createGroupBackupJson(group, expenses, settlements),
    null,
    2,
  );
}

/**
 * Generate a readable .xlsx workbook with two sheets:
 * 1. Transactions (Splitwise-compatible Date, Description, Category, Cost (INR), Paid By, ...members)
 * 2. Balances (Member totals: Total Paid, Total Share, Net Balance)
 */
export function createGroupBackupXlsx(
  group: Pick<Group, 'name' | 'simplifyDebts' | 'members'>,
  expenses: Expense[],
  settlements: Settlement[],
): Uint8Array {
  const members = group.members;
  const memberNameById = new Map(members.map((m) => [m.id, m.name]));

  const transactionHeader = [
    'Date',
    'Description',
    'Category',
    'Cost (INR)',
    'Paid By',
    ...members.map((m) => m.name),
  ];

  type CombinedRow =
    | { sortDate: number; kind: 'EXPENSE'; expense: Expense }
    | { sortDate: number; kind: 'SETTLEMENT'; settlement: Settlement };

  const timeline: CombinedRow[] = [
    ...expenses.map((expense) => ({
      sortDate: expense.date,
      kind: 'EXPENSE' as const,
      expense,
    })),
    ...settlements.map((settlement) => ({
      sortDate: settlement.date,
      kind: 'SETTLEMENT' as const,
      settlement,
    })),
  ].sort((a, b) => a.sortDate - b.sortDate);

  const transactionRows: unknown[][] = [transactionHeader];

  for (const item of timeline) {
    if (item.kind === 'EXPENSE') {
      const exp = item.expense;
      const paidByName = memberNameById.get(exp.paidById) ?? 'Unknown';
      const splitMap = new Map(exp.splits.map((s) => [s.memberId, s.amountPaise]));

      const memberCells = members.map((m) => {
        const paid = m.id === exp.paidById ? exp.amountPaise : 0;
        const owed = splitMap.get(m.id) ?? 0;
        return paiseToRupeesNumber(paid - owed);
      });

      transactionRows.push([
        formatDateDMY(exp.date),
        exp.description,
        'Expense',
        paiseToRupeesNumber(exp.amountPaise),
        paidByName,
        ...memberCells,
      ]);
    } else {
      const st = item.settlement;
      const fromName = memberNameById.get(st.fromId) ?? 'Unknown';
      const toName = memberNameById.get(st.toId) ?? 'Unknown';

      const memberCells = members.map((m) => {
        if (m.id === st.fromId) return paiseToRupeesNumber(st.amountPaise);
        if (m.id === st.toId) return paiseToRupeesNumber(-st.amountPaise);
        return 0;
      });

      transactionRows.push([
        formatDateDMY(st.date),
        `${fromName} paid ${toName}`,
        'Payment',
        paiseToRupeesNumber(st.amountPaise),
        fromName,
        ...memberCells,
      ]);
    }
  }

  const balancesResult = calculateGroupBalances({
    members,
    expenses,
    settlements,
    simplifyDebts: group.simplifyDebts,
  });

  const balanceHeader = [
    'Member',
    'UPI ID',
    'Total Paid (INR)',
    'Total Share (INR)',
    'Net Balance (INR)',
  ];
  const balanceRows: unknown[][] = [balanceHeader];

  for (const mb of balancesResult.memberBalances) {
    const member = members.find((m) => m.id === mb.memberId);
    balanceRows.push([
      member?.name ?? mb.memberId,
      member?.upiId ?? '',
      paiseToRupeesNumber(mb.totalPaidPaise),
      paiseToRupeesNumber(mb.totalOwedPaise),
      paiseToRupeesNumber(mb.netPaise),
    ]);
  }

  const workbook = XLSX.utils.book_new();
  const transactionsSheet = XLSX.utils.aoa_to_sheet(transactionRows);
  const balancesSheet = XLSX.utils.aoa_to_sheet(balanceRows);

  XLSX.utils.book_append_sheet(workbook, transactionsSheet, 'Transactions');
  XLSX.utils.book_append_sheet(workbook, balancesSheet, 'Balances');

  const raw = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as
    | ArrayBuffer
    | Uint8Array;
  return raw instanceof Uint8Array ? raw : new Uint8Array(raw);
}

/**
 * Parse and strictly validate a SplitLocal v1 JSON backup string.
 */
export function parseAndValidateBackupJson(rawText: string): GroupBackupV1 {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Invalid JSON file. Please choose a SplitLocal .json backup.');
  }

  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('Backup file must contain a JSON object.');
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.version !== 1) {
    throw new Error(
      `Unsupported backup version: ${String(obj.version ?? 'missing')}.`,
    );
  }

  if (typeof obj.group !== 'object' || obj.group === null) {
    throw new Error('Backup file is missing the group object.');
  }

  const grp = obj.group as Record<string, unknown>;
  if (typeof grp.name !== 'string' || !grp.name.trim()) {
    throw new Error('Backup group name is missing or invalid.');
  }

  if (!Array.isArray(grp.members) || grp.members.length === 0) {
    throw new Error('Backup must contain at least one group member.');
  }

  const members: Member[] = grp.members.map((raw, idx) => {
    if (typeof raw !== 'object' || raw === null) {
      throw new Error(`Invalid member entry at index ${idx}.`);
    }
    const m = raw as Record<string, unknown>;
    if (typeof m.id !== 'string' || !m.id.trim()) {
      throw new Error(`Member at index ${idx} is missing an id.`);
    }
    if (typeof m.name !== 'string' || !m.name.trim()) {
      throw new Error(`Member at index ${idx} is missing a name.`);
    }
    const member: Member = { id: m.id.trim(), name: m.name.trim() };
    if (typeof m.upiId === 'string' && m.upiId.trim()) {
      member.upiId = m.upiId.trim();
    }
    return member;
  });

  if (!Array.isArray(obj.expenses) || !Array.isArray(obj.settlements)) {
    throw new Error('Backup must contain expenses and settlements arrays.');
  }

  const validSplitTypes = new Set(['EQUAL', 'EXACT', 'PERCENTAGE', 'SHARES']);

  const expenses: Expense[] = obj.expenses.map((raw, idx) => {
    if (typeof raw !== 'object' || raw === null) {
      throw new Error(`Invalid expense at index ${idx}.`);
    }
    const e = raw as Record<string, unknown>;
    if (
      typeof e.description !== 'string' ||
      typeof e.amountPaise !== 'number' ||
      !Number.isInteger(e.amountPaise) ||
      e.amountPaise < 0 ||
      typeof e.paidById !== 'string' ||
      typeof e.date !== 'number' ||
      !Array.isArray(e.splits)
    ) {
      throw new Error(`Malformed expense fields at index ${idx}.`);
    }

    const splitType = validSplitTypes.has(String(e.splitType))
      ? (e.splitType as Expense['splitType'])
      : 'EXACT';

    const splits = e.splits.map((sRaw, sIdx) => {
      if (typeof sRaw !== 'object' || sRaw === null) {
        throw new Error(`Invalid split at expense ${idx}, split ${sIdx}.`);
      }
      const s = sRaw as Record<string, unknown>;
      if (
        typeof s.memberId !== 'string' ||
        typeof s.amountPaise !== 'number' ||
        !Number.isInteger(s.amountPaise) ||
        s.amountPaise < 0
      ) {
        throw new Error(`Malformed split at expense ${idx}, split ${sIdx}.`);
      }
      return s.rawInput !== undefined && typeof s.rawInput === 'number'
        ? {
            memberId: s.memberId,
            amountPaise: s.amountPaise,
            rawInput: s.rawInput,
          }
        : { memberId: s.memberId, amountPaise: s.amountPaise };
    });

    return {
      id: typeof e.id === 'string' && e.id ? e.id : `restored_exp_${idx}`,
      description: e.description.trim() || 'Expense',
      amountPaise: e.amountPaise,
      paidById: e.paidById,
      splitType,
      splits,
      date: e.date,
      createdBy: typeof e.createdBy === 'string' ? e.createdBy : e.paidById,
    };
  });

  const settlements: Settlement[] = obj.settlements.map((raw, idx) => {
    if (typeof raw !== 'object' || raw === null) {
      throw new Error(`Invalid settlement at index ${idx}.`);
    }
    const st = raw as Record<string, unknown>;
    if (
      typeof st.fromId !== 'string' ||
      typeof st.toId !== 'string' ||
      typeof st.amountPaise !== 'number' ||
      !Number.isInteger(st.amountPaise) ||
      st.amountPaise < 0 ||
      typeof st.date !== 'number'
    ) {
      throw new Error(`Malformed settlement fields at index ${idx}.`);
    }
    return {
      id: typeof st.id === 'string' && st.id ? st.id : `restored_st_${idx}`,
      fromId: st.fromId,
      toId: st.toId,
      amountPaise: st.amountPaise,
      date: st.date,
    };
  });

  return {
    version: 1,
    exportedAt:
      typeof obj.exportedAt === 'number' ? obj.exportedAt : Date.now(),
    group: {
      name: grp.name.trim(),
      simplifyDebts:
        typeof grp.simplifyDebts === 'boolean' ? grp.simplifyDebts : true,
      members,
    },
    expenses,
    settlements,
  };
}

function isSafeDocId(id: string): boolean {
  return Boolean(id) && !id.includes('/');
}

/**
 * Restore a validated JSON backup either into an existing groupSlug or into a
 * newly created group, using chunked writeBatch(db) calls (450 ops per batch).
 */
export async function restoreGroupFromBackupJson(options: {
  backup: GroupBackupV1;
  targetGroupSlug?: string;
  createNewGroup?: boolean;
}): Promise<RestoreBackupSummary> {
  return trackFirestoreWrite(async () => {
    const db = getDb();
    const { backup, targetGroupSlug, createNewGroup = false } = options;

    const cleanBackupMembers = backup.group.members.map((m) =>
      m.upiId
        ? { id: m.id, name: m.name.trim(), upiId: m.upiId.trim() }
        : { id: m.id, name: m.name.trim() },
    );

    let groupSlug: string;
    let addedMembers = 0;

    type BatchWriteOp =
      | {
          kind: 'groupCreate';
          slug: string;
          data: {
            name: string;
            simplifyDebts: boolean;
            members: Member[];
            createdAt: number;
          };
        }
      | {
          kind: 'expense';
          id: string | null;
          data: Omit<Expense, 'id'>;
        }
      | {
          kind: 'settlement';
          id: string | null;
          data: Omit<Settlement, 'id'>;
        };

    const ops: BatchWriteOp[] = [];

    if (createNewGroup || !targetGroupSlug) {
      groupSlug = createGroupSlug(backup.group.name);
      addedMembers = cleanBackupMembers.length;
      ops.push({
        kind: 'groupCreate',
        slug: groupSlug,
        data: {
          name: backup.group.name,
          simplifyDebts: backup.group.simplifyDebts,
          members: cleanBackupMembers,
          createdAt: Date.now(),
        },
      });
    } else {
      groupSlug = targetGroupSlug;
      const groupRef = doc(db, 'groups', groupSlug);

      await runTransaction(db, async (tx) => {
        const snap = await tx.get(groupRef);
        if (!snap.exists()) {
          throw new Error('Target group not found.');
        }
        const data = snap.data();
        const existingMembers = Array.isArray(data.members)
          ? (data.members as Member[])
          : [];
        const existingIds = new Set(existingMembers.map((m) => m.id));
        const missingMembers = cleanBackupMembers.filter(
          (m) => !existingIds.has(m.id),
        );
        addedMembers = missingMembers.length;

        if (missingMembers.length > 0) {
          tx.update(groupRef, {
            members: [...existingMembers, ...missingMembers],
          });
        }
      });
    }

    for (const exp of backup.expenses) {
      ops.push({
        kind: 'expense',
        id: isSafeDocId(exp.id) ? exp.id : null,
        data: {
          description: exp.description,
          amountPaise: exp.amountPaise,
          paidById: exp.paidById,
          splitType: exp.splitType,
          splits: exp.splits.map((s) =>
            s.rawInput !== undefined
              ? {
                  memberId: s.memberId,
                  amountPaise: s.amountPaise,
                  rawInput: s.rawInput,
                }
              : { memberId: s.memberId, amountPaise: s.amountPaise },
          ),
          date: exp.date,
          createdBy: exp.createdBy,
        },
      });
    }

    for (const st of backup.settlements) {
      ops.push({
        kind: 'settlement',
        id: isSafeDocId(st.id) ? st.id : null,
        data: {
          fromId: st.fromId,
          toId: st.toId,
          amountPaise: st.amountPaise,
          date: st.date,
        },
      });
    }

    const BATCH_LIMIT = 450;
    for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      const chunk = ops.slice(i, i + BATCH_LIMIT);

      for (const op of chunk) {
        if (op.kind === 'groupCreate') {
          batch.set(doc(db, 'groups', op.slug), op.data);
        } else if (op.kind === 'expense') {
          const expensesCol = collection(db, 'groups', groupSlug, 'expenses');
          const ref = op.id ? doc(expensesCol, op.id) : doc(expensesCol);
          batch.set(ref, op.data);
        } else {
          const settlementsCol = collection(
            db,
            'groups',
            groupSlug,
            'settlements',
          );
          const ref = op.id ? doc(settlementsCol, op.id) : doc(settlementsCol);
          batch.set(ref, op.data);
        }
      }

      await batch.commit();
    }

    return {
      groupSlug,
      restoredExpenses: backup.expenses.length,
      restoredSettlements: backup.settlements.length,
      addedMembers,
      createdNewGroup: createNewGroup || !targetGroupSlug,
    };
  });
}
