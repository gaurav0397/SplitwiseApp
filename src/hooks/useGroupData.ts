import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import { useEffect, useState } from 'react';
import { getDb, isFirebaseConfigured } from '../lib/firebase';
import { upsertVisitedGroup } from '../lib/storage';
import type { Expense, Group, Member, Settlement } from '../types/models';

export interface GroupDataState {
  group: Group | null;
  expenses: Expense[];
  settlements: Settlement[];
  loading: boolean;
  notFound: boolean;
  hasPendingWrites: boolean;
  fromCache: boolean;
  error: string | null;
}

interface SnapshotMeta {
  fromCache: boolean;
  hasPendingWrites: boolean;
}

export function useGroupData(
  groupSlug: string | undefined,
  authReady: boolean,
  uid: string | null,
): GroupDataState {
  const [state, setState] = useState<GroupDataState>({
    group: null,
    expenses: [],
    settlements: [],
    loading: true,
    notFound: false,
    hasPendingWrites: false,
    fromCache: false,
    error: null,
  });

  useEffect(() => {
    if (!isFirebaseConfigured || !groupSlug) {
      setState((prev) => ({ ...prev, loading: false }));
      return;
    }

    if (!authReady || !uid) {
      return;
    }

    setState((prev) => ({ ...prev, loading: true, error: null }));

    const db = getDb();
    let groupLoaded = false;
    let expensesLoaded = false;
    let settlementsLoaded = false;

    let groupMeta: SnapshotMeta = { fromCache: true, hasPendingWrites: false };
    let expensesMeta: SnapshotMeta = { fromCache: true, hasPendingWrites: false };
    let settlementsMeta: SnapshotMeta = {
      fromCache: true,
      hasPendingWrites: false,
    };

    const computeSyncFlags = () => ({
      fromCache:
        groupMeta.fromCache ||
        expensesMeta.fromCache ||
        settlementsMeta.fromCache,
      hasPendingWrites:
        groupMeta.hasPendingWrites ||
        expensesMeta.hasPendingWrites ||
        settlementsMeta.hasPendingWrites,
      loading: !(groupLoaded && expensesLoaded && settlementsLoaded),
    });

    const groupRef = doc(db, 'groups', groupSlug);
    const expensesQuery = query(
      collection(db, 'groups', groupSlug, 'expenses'),
      orderBy('date', 'desc'),
    );
    const settlementsQuery = query(
      collection(db, 'groups', groupSlug, 'settlements'),
      orderBy('date', 'desc'),
    );

    const unsubGroup = onSnapshot(
      groupRef,
      { includeMetadataChanges: true },
      (snapshot) => {
        groupLoaded = true;
        groupMeta = {
          fromCache: snapshot.metadata.fromCache,
          hasPendingWrites: snapshot.metadata.hasPendingWrites,
        };

        if (!snapshot.exists()) {
          setState((prev) => ({
            ...prev,
            group: null,
            notFound: true,
            ...computeSyncFlags(),
            loading: false,
            error: null,
          }));
          return;
        }

        const data = snapshot.data();
        const group: Group = {
          slug: groupSlug,
          name: typeof data.name === 'string' ? data.name : 'Untitled Group',
          simplifyDebts: Boolean(data.simplifyDebts),
          members: Array.isArray(data.members)
            ? (data.members as Member[])
            : [],
          createdAt:
            typeof data.createdAt === 'number' ? data.createdAt : Date.now(),
        };

        upsertVisitedGroup(groupSlug, group.name);

        setState((prev) => ({
          ...prev,
          group,
          notFound: false,
          ...computeSyncFlags(),
          error: null,
        }));
      },
      (err) => {
        setState((prev) => ({
          ...prev,
          loading: false,
          error: err.message || 'Unable to load group.',
        }));
      },
    );

    const unsubExpenses = onSnapshot(
      expensesQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        expensesLoaded = true;
        expensesMeta = {
          fromCache: snapshot.metadata.fromCache,
          hasPendingWrites: snapshot.metadata.hasPendingWrites,
        };

        const expenses: Expense[] = snapshot.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              description: String(data.description ?? ''),
              amountPaise: Number(data.amountPaise ?? 0),
              paidById: String(data.paidById ?? ''),
              splitType: data.splitType ?? 'EQUAL',
              splits: Array.isArray(data.splits) ? data.splits : [],
              date: Number(data.date ?? 0),
              createdBy: String(data.createdBy ?? ''),
              createdAt:
                typeof data.createdAt === 'number' ? data.createdAt : undefined,
            };
          })
          .sort(
            (a, b) =>
              b.date - a.date ||
              (b.createdAt ?? 0) - (a.createdAt ?? 0) ||
              b.id.localeCompare(a.id),
          );
        setState((prev) => ({
          ...prev,
          expenses,
          ...computeSyncFlags(),
        }));
      },
      (err) => {
        setState((prev) => ({
          ...prev,
          loading: false,
          error: err.message || 'Unable to load expenses.',
        }));
      },
    );

    const unsubSettlements = onSnapshot(
      settlementsQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        settlementsLoaded = true;
        settlementsMeta = {
          fromCache: snapshot.metadata.fromCache,
          hasPendingWrites: snapshot.metadata.hasPendingWrites,
        };

        const settlements: Settlement[] = snapshot.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              fromId: String(data.fromId ?? ''),
              toId: String(data.toId ?? ''),
              amountPaise: Number(data.amountPaise ?? 0),
              date: Number(data.date ?? 0),
            };
          })
          .sort((a, b) => b.date - a.date || b.id.localeCompare(a.id));
        setState((prev) => ({
          ...prev,
          settlements,
          ...computeSyncFlags(),
        }));
      },
      (err) => {
        setState((prev) => ({
          ...prev,
          loading: false,
          error: err.message || 'Unable to load settlements.',
        }));
      },
    );

    return () => {
      unsubGroup();
      unsubExpenses();
      unsubSettlements();
    };
  }, [groupSlug, authReady, uid]);

  return state;
}
