import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  runTransaction,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import type { ExpenseSplit, Member, SplitType } from '../types/models';
import { getDb } from './firebase';
import { createGroupSlug, createMemberId } from './slug';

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
}

export async function updateGroupSettings(
  groupSlug: string,
  updates: { name: string; members: Member[] },
): Promise<void> {
  const db = getDb();
  await updateDoc(doc(db, 'groups', groupSlug), {
    name: updates.name.trim(),
    members: sanitizeMembers(updates.members),
  });
}

export async function addMemberToGroup(
  groupSlug: string,
  memberInput: { name: string; upiId?: string },
): Promise<Member> {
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
}

export async function setSimplifyDebts(
  groupSlug: string,
  simplifyDebts: boolean,
): Promise<void> {
  const db = getDb();
  await updateDoc(doc(db, 'groups', groupSlug), { simplifyDebts });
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
  const db = getDb();
  const ref = await addDoc(collection(db, 'groups', groupSlug, 'expenses'), {
    description: input.description.trim(),
    amountPaise: input.amountPaise,
    paidById: input.paidById,
    splitType: input.splitType,
    splits: sanitizeSplits(input.splits),
    date: input.date,
    createdBy: input.createdBy,
  });
  return ref.id;
}

export async function updateExpense(
  groupSlug: string,
  expenseId: string,
  input: Omit<SaveExpenseInput, 'createdBy'>,
): Promise<void> {
  const db = getDb();
  await updateDoc(doc(db, 'groups', groupSlug, 'expenses', expenseId), {
    description: input.description.trim(),
    amountPaise: input.amountPaise,
    paidById: input.paidById,
    splitType: input.splitType,
    splits: sanitizeSplits(input.splits),
    date: input.date,
  });
}

export async function deleteExpense(
  groupSlug: string,
  expenseId: string,
): Promise<void> {
  const db = getDb();
  await deleteDoc(doc(db, 'groups', groupSlug, 'expenses', expenseId));
}

export async function recordSettlement(
  groupSlug: string,
  input: { fromId: string; toId: string; amountPaise: number; date?: number },
): Promise<string> {
  const db = getDb();
  const ref = await addDoc(collection(db, 'groups', groupSlug, 'settlements'), {
    fromId: input.fromId,
    toId: input.toId,
    amountPaise: input.amountPaise,
    date: input.date ?? Date.now(),
  });
  return ref.id;
}

export async function deleteSettlement(
  groupSlug: string,
  settlementId: string,
): Promise<void> {
  const db = getDb();
  await deleteDoc(doc(db, 'groups', groupSlug, 'settlements', settlementId));
}
