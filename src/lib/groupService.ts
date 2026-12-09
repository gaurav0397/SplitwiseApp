import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  runTransaction,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import type { ExpenseSplit, Member, SplitType } from '../types/models';
import { getDb, trackFirestoreWrite } from './firebase';
import { createGroupSlug, createMemberId } from './slug';
import {
  CREATE_NEW_MEMBER_VALUE,
  type ParsedSplitwiseExpense,
  type ParsedSplitwiseSettlement,
} from './splitwiseImporter';

function sanitizeMembers(members: Member[]): Member[] {
  return members.map((m) => {
    const clean: Member = {
      id: m.id,
      name: m.name.trim(),
    };
    const trimmedUpi = m.upiId?.trim();
    if (trimmedUpi) {
      clean.upiId = trimmedUpi;
    }
    return clean;
  });
}

function sanitizeSplits(splits: ExpenseSplit[]): ExpenseSplit[] {
  return splits.map((s) => {
    const clean: ExpenseSplit = {
      memberId: s.memberId,
      amountPaise: s.amountPaise,
    };
    if (s.rawInput !== undefined && Number.isFinite(s.rawInput)) {
      clean.rawInput = s.rawInput;
    }
    return clean;
  });
}

export interface CreateGroupInput {
  name: string;
  members: Array<{ name: string; upiId?: string }>;
}

export async function createGroup(input: CreateGroupInput): Promise<string> {
  return trackFirestoreWrite(async () => {
    const db = getDb();
    const groupSlug = createGroupSlug(input.name);
    const members: Member[] = sanitizeMembers(
      input.members
        .filter((m) => m.name.trim().length > 0)
        .map((m) => ({
          id: createMemberId(),
          name: m.name,
          upiId: m.upiId,
        })),
    );

    await setDoc(doc(db, 'groups', groupSlug), {
      name: input.name.trim(),
      simplifyDebts: true,
      members,
      createdAt: Date.now(),
    });

    return groupSlug;
  });
}

export async function updateGroupSettings(
  groupSlug: string,
  updates: { name: string; members: Member[] },
): Promise<void> {
  return trackFirestoreWrite(async () => {
    const db = getDb();
    await updateDoc(doc(db, 'groups', groupSlug), {
      name: updates.name.trim(),
      members: sanitizeMembers(updates.members),
    });
  });
}

export async function addMemberToGroup(
  groupSlug: string,
  memberInput: { name: string; upiId?: string },
): Promise<Member> {
  return trackFirestoreWrite(async () => {
    const db = getDb();
    const groupRef = doc(db, 'groups', groupSlug);

    const newMember: Member = sanitizeMembers([
      {
        id: createMemberId(),
        name: memberInput.name,
        upiId: memberInput.upiId,
      },
    ])[0];

    await runTransaction(db, async (tx) => {
      const snap = await tx.get(groupRef);
      if (!snap.exists()) {
        throw new Error('Group not found.');
      }
      const data = snap.data();
      const currentMembers = Array.isArray(data.members)
        ? (data.members as Member[])
        : [];
      tx.update(groupRef, {
        members: [...currentMembers, newMember],
      });
    });

    return newMember;
  });
}

export async function setSimplifyDebts(
  groupSlug: string,
  simplifyDebts: boolean,
): Promise<void> {
  return trackFirestoreWrite(async () => {
    const db = getDb();
    await updateDoc(doc(db, 'groups', groupSlug), { simplifyDebts });
  });
}

export interface SaveExpenseInput {
  description: string;
  amountPaise: number;
  paidById: string;
  splitType: SplitType;
  splits: ExpenseSplit[];
  date: number;
  createdBy: string;
}

export async function addExpense(
  groupSlug: string,
  input: SaveExpenseInput,
): Promise<string> {
  return trackFirestoreWrite(async () => {
    const db = getDb();
    const ref = await addDoc(collection(db, 'groups', groupSlug, 'expenses'), {
      description: input.description.trim(),
      amountPaise: input.amountPaise,
      paidById: input.paidById,
      splitType: input.splitType,
      splits: sanitizeSplits(input.splits),
      date: input.date,
      createdBy: input.createdBy,
      createdAt: Date.now(),
    });
    return ref.id;
  });
}

export async function updateExpense(
  groupSlug: string,
  expenseId: string,
  input: Omit<SaveExpenseInput, 'createdBy'>,
): Promise<void> {
  return trackFirestoreWrite(async () => {
    const db = getDb();
    await updateDoc(doc(db, 'groups', groupSlug, 'expenses', expenseId), {
      description: input.description.trim(),
      amountPaise: input.amountPaise,
      paidById: input.paidById,
      splitType: input.splitType,
      splits: sanitizeSplits(input.splits),
      date: input.date,
    });
  });
}

export async function deleteExpense(
  groupSlug: string,
  expenseId: string,
): Promise<void> {
  return trackFirestoreWrite(async () => {
    const db = getDb();
    await deleteDoc(doc(db, 'groups', groupSlug, 'expenses', expenseId));
  });
}

export async function recordSettlement(
  groupSlug: string,
  input: { fromId: string; toId: string; amountPaise: number; date?: number },
): Promise<string> {
  return trackFirestoreWrite(async () => {
    const db = getDb();
    const ref = await addDoc(collection(db, 'groups', groupSlug, 'settlements'), {
      fromId: input.fromId,
      toId: input.toId,
      amountPaise: input.amountPaise,
      date: input.date ?? Date.now(),
    });
    return ref.id;
  });
}

export async function deleteSettlement(
  groupSlug: string,
  settlementId: string,
): Promise<void> {
  return trackFirestoreWrite(async () => {
    const db = getDb();
    await deleteDoc(doc(db, 'groups', groupSlug, 'settlements', settlementId));
  });
}

export interface ImportSplitwisePayload {
  groupSlug: string;
  memberMapping: Record<string, string>;
  expenses: ParsedSplitwiseExpense[];
  settlements: ParsedSplitwiseSettlement[];
  createdBy: string;
}

export interface ImportSplitwiseSummary {
  importedExpenses: number;
  importedSettlements: number;
  createdMembers: number;
}

export async function importSplitwiseEntries({
  groupSlug,
  memberMapping,
  expenses,
  settlements,
  createdBy,
}: ImportSplitwisePayload): Promise<ImportSplitwiseSummary> {
  return trackFirestoreWrite(async () => {
    const db = getDb();
    const resolvedMemberIds: Record<string, string> = {};
    const newMembers: Member[] = [];

    for (const [fileMember, target] of Object.entries(memberMapping)) {
      if (target === CREATE_NEW_MEMBER_VALUE) {
        const created: Member = {
          id: createMemberId(),
          name: fileMember.trim(),
        };
        newMembers.push(created);
        resolvedMemberIds[fileMember] = created.id;
      } else {
        resolvedMemberIds[fileMember] = target;
      }
    }

    if (newMembers.length > 0) {
      const groupRef = doc(db, 'groups', groupSlug);
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(groupRef);
        if (!snap.exists()) {
          throw new Error('Group not found.');
        }
        const data = snap.data();
        const existing = Array.isArray(data.members)
          ? (data.members as Member[])
          : [];
        tx.update(groupRef, {
          members: [...existing, ...newMembers],
        });
      });
    }

    type BatchOp =
      | {
          kind: 'expense';
          data: SaveExpenseInput;
        }
      | {
          kind: 'settlement';
          data: { fromId: string; toId: string; amountPaise: number; date: number };
        };

    const ops: BatchOp[] = [];

    for (const exp of expenses) {
      const paidById = resolvedMemberIds[exp.paidByFileMember];
      if (!paidById) continue;

      // Merge splits by resolved memberId in case two file columns mapped to one member
      const mergedSplits = new Map<string, number>();
      for (const s of exp.splits) {
        const memberId = resolvedMemberIds[s.fileMember];
        if (!memberId) continue;
        mergedSplits.set(memberId, (mergedSplits.get(memberId) ?? 0) + s.amountPaise);
      }

      const splits: ExpenseSplit[] = Array.from(mergedSplits.entries()).map(
        ([memberId, amountPaise]) => ({ memberId, amountPaise }),
      );
      if (splits.length === 0) continue;

      ops.push({
        kind: 'expense',
        data: {
          description: exp.description.trim(),
          amountPaise: exp.amountPaise,
          paidById,
          splitType: 'EXACT',
          splits,
          date: exp.date,
          createdBy: createdBy || paidById,
        },
      });
    }

    for (const st of settlements) {
      const fromId = resolvedMemberIds[st.fromFileMember];
      const toId = resolvedMemberIds[st.toFileMember];
      if (!fromId || !toId || fromId === toId) continue;
      ops.push({
        kind: 'settlement',
        data: {
          fromId,
          toId,
          amountPaise: st.amountPaise,
          date: st.date,
        },
      });
    }

    const BATCH_LIMIT = 450;
    let importedExpenses = 0;
    let importedSettlements = 0;

    for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      const chunk = ops.slice(i, i + BATCH_LIMIT);

      for (const op of chunk) {
        if (op.kind === 'expense') {
          const ref = doc(collection(db, 'groups', groupSlug, 'expenses'));
          batch.set(ref, op.data);
          importedExpenses += 1;
        } else {
          const ref = doc(collection(db, 'groups', groupSlug, 'settlements'));
          batch.set(ref, op.data);
          importedSettlements += 1;
        }
      }

      await batch.commit();
    }

    return {
      importedExpenses,
      importedSettlements,
      createdMembers: newMembers.length,
    };
  });
}
