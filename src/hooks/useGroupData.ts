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

    const db = getDb();
    let groupLoaded = false;
    let expensesLoaded = false;
    let settlementsLoaded = false;

    const maybeDone = () => {
      if (groupLoaded && expensesLoaded && settlementsLoaded) {
        setState((prev) => ({ ...prev, loading: false }));
      }
    };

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
        if (!snapshot.exists()) {
          setState((prev) => ({
            ...prev,
            group: null,
            notFound: true,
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
          hasPendingWrites: snapshot.metadata.hasPendingWrites,
          fromCache: snapshot.metadata.fromCache,
          error: null,
          loading: !(groupLoaded && expensesLoaded && settlementsLoaded),
        }));
        maybeDone();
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
        const expenses: Expense[] = snapshot.docs.map((d) => {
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
          };
        });
        setState((prev) => ({
          ...prev,
          expenses,
          hasPendingWrites:
            prev.hasPendingWrites || snapshot.metadata.hasPendingWrites,
          loading: !(groupLoaded && expensesLoaded && settlementsLoaded),
        }));
        maybeDone();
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
        const settlements: Settlement[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            fromId: String(data.fromId ?? ''),
            toId: String(data.toId ?? ''),
            amountPaise: Number(data.amountPaise ?? 0),
            date: Number(data.date ?? 0),
          };
        });
        setState((prev) => ({
          ...prev,
          settlements,
          hasPendingWrites:
            prev.hasPendingWrites || snapshot.metadata.hasPendingWrites,
          loading: !(groupLoaded && expensesLoaded && settlementsLoaded),
        }));
        maybeDone();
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
