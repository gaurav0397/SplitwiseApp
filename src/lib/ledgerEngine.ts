import type { Expense, Member, Settlement, SplitType } from '../types/models';

export interface SplitAllocation {
  memberId: string;
  amountPaise: number;
}

export interface ExactSplitInput {
  memberId: string;
  amountPaise: number;
}

export interface PercentageSplitInput {
  memberId: string;
  percentage: number;
}

export interface SharesSplitInput {
  memberId: string;
  shares: number;
}

export interface MemberBalance {
  memberId: string;
  totalPaidPaise: number;
  totalOwedPaise: number;
  settlementsPaidPaise: number;
  settlementsReceivedPaise: number;
  netPaise: number;
}

export interface DebtTransfer {
  fromId: string;
  toId: string;
  amountPaise: number;
}

export interface GroupBalanceResult {
  memberBalances: MemberBalance[];
  transfers: DebtTransfer[];
}

function compareIds(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function assertValidTotalPaise(totalAmountPaise: number): void {
  if (!Number.isInteger(totalAmountPaise) || totalAmountPaise < 0) {
    throw new Error('totalAmountPaise must be a non-negative integer.');
  }
}

function assertUniqueMemberIds(ids: string[]): void {
  if (ids.length === 0) {
    throw new Error('At least one participant is required.');
  }
  const seen = new Set<string>();
  for (const id of ids) {
    if (!id) {
      throw new Error('Participant memberId cannot be empty.');
    }
    if (seen.has(id)) {
      throw new Error(`Duplicate participant memberId: ${id}`);
    }
    seen.add(id);
  }
}

/**
 * Divide totalAmountPaise equally among participants.
 * Any remainder paise (totalAmountPaise % count) is distributed +1 paisa each
 * deterministically to the first N participants sorted by memberId ascending.
 */
export function calculateEqualSplit(
  totalAmountPaise: number,
  participantIds: string[],
): SplitAllocation[] {
  assertValidTotalPaise(totalAmountPaise);
  assertUniqueMemberIds(participantIds);

  const sortedIds = [...participantIds].sort(compareIds);
  const count = sortedIds.length;
  const basePaise = Math.floor(totalAmountPaise / count);
  const remainder = totalAmountPaise % count;

  return sortedIds.map((memberId, index) => ({
    memberId,
    amountPaise: basePaise + (index < remainder ? 1 : 0),
  }));
}

/**
 * Validate exact paise splits sum strictly to totalAmountPaise.
 */
export function calculateExactSplit(
  totalAmountPaise: number,
  exactSplits: ExactSplitInput[],
): SplitAllocation[] {
  assertValidTotalPaise(totalAmountPaise);
  assertUniqueMemberIds(exactSplits.map((s) => s.memberId));

  let sum = 0;
  for (const split of exactSplits) {
    if (!Number.isInteger(split.amountPaise) || split.amountPaise < 0) {
      throw new Error(
        `Exact split amountPaise must be a non-negative integer for ${split.memberId}.`,
      );
    }
    sum += split.amountPaise;
  }

  if (sum !== totalAmountPaise) {
    throw new Error(
      `Exact split sum (${sum}) does not equal totalAmountPaise (${totalAmountPaise}).`,
    );
  }

  return exactSplits.map(({ memberId, amountPaise }) => ({
    memberId,
    amountPaise,
  }));
}

/**
 * Distribute proportional floor paise and assign rounding remainder paise
 * to the largest shares (tie-broken by memberId ascending).
 */
function distributeProportionalRemainder(
  totalAmountPaise: number,
  entries: Array<{ memberId: string; weight: number }>,
  totalWeight: number,
): SplitAllocation[] {
  const floored = entries.map((entry, index) => {
    const rawPaise = (totalAmountPaise * entry.weight) / totalWeight;
    // Small epsilon prevents IEEE-754 inaccuracies like 289.99999999999994 flooring to 289.
    const amountPaise = Math.floor(rawPaise + 1e-9);
    return {
      index,
      memberId: entry.memberId,
      weight: entry.weight,
      amountPaise,
    };
  });

  const floorSum = floored.reduce((acc, item) => acc + item.amountPaise, 0);
  let remainder = totalAmountPaise - floorSum;

  if (remainder > 0) {
    const prioritized = [...floored]
      .filter((item) => item.weight > 0)
      .sort((a, b) => b.weight - a.weight || compareIds(a.memberId, b.memberId));

    let cursor = 0;
    while (remainder > 0 && prioritized.length > 0) {
      prioritized[cursor].amountPaise += 1;
      remainder -= 1;
      cursor = (cursor + 1) % prioritized.length;
    }
  } else if (remainder < 0) {
    // Defensive guard if float rounding ever overshoots by 1 paisa.
    const prioritized = [...floored]
      .filter((item) => item.amountPaise > 0)
      .sort((a, b) => b.weight - a.weight || compareIds(a.memberId, b.memberId));

    let cursor = 0;
    while (remainder < 0 && prioritized.length > 0) {
      if (prioritized[cursor].amountPaise > 0) {
        prioritized[cursor].amountPaise -= 1;
        remainder += 1;
      }
      cursor = (cursor + 1) % prioritized.length;
    }
  }

  return floored
    .sort((a, b) => a.index - b.index)
    .map(({ memberId, amountPaise }) => ({ memberId, amountPaise }));
}

/**
 * Convert percentages (summing to 100) into integer paise.
 * Remainder paise is distributed to the largest share(s).
 */
export function calculatePercentageSplit(
  totalAmountPaise: number,
  percentageSplits: PercentageSplitInput[],
): SplitAllocation[] {
  assertValidTotalPaise(totalAmountPaise);
  assertUniqueMemberIds(percentageSplits.map((s) => s.memberId));

  let totalPct = 0;
  for (const split of percentageSplits) {
    if (!Number.isFinite(split.percentage) || split.percentage < 0) {
      throw new Error(
        `Percentage must be a non-negative finite number for ${split.memberId}.`,
      );
    }
    totalPct += split.percentage;
  }

  if (Math.abs(totalPct - 100) > 1e-4) {
    throw new Error(`Percentages must sum to 100 (received ${totalPct}).`);
  }

  return distributeProportionalRemainder(
    totalAmountPaise,
    percentageSplits.map((s) => ({ memberId: s.memberId, weight: s.percentage })),
    100,
  );
}

/**
 * Calculate proportional paise by memberShares / totalShares.
 * Remainder paise is distributed to the largest share(s).
 */
export function calculateSharesSplit(
  totalAmountPaise: number,
  shareSplits: SharesSplitInput[],
): SplitAllocation[] {
  assertValidTotalPaise(totalAmountPaise);
  assertUniqueMemberIds(shareSplits.map((s) => s.memberId));

  let totalShares = 0;
  for (const split of shareSplits) {
    if (!Number.isFinite(split.shares) || split.shares < 0) {
      throw new Error(
        `Shares must be a non-negative finite number for ${split.memberId}.`,
      );
    }
    totalShares += split.shares;
  }

  if (totalShares <= 0) {
    throw new Error('Total shares must be greater than 0.');
  }

  return distributeProportionalRemainder(
    totalAmountPaise,
    shareSplits.map((s) => ({ memberId: s.memberId, weight: s.shares })),
    totalShares,
  );
}

export type SplitCalculationRequest =
  | { splitType: 'EQUAL'; participantIds: string[] }
  | { splitType: 'EXACT'; splits: ExactSplitInput[] }
  | { splitType: 'PERCENTAGE'; splits: PercentageSplitInput[] }
  | { splitType: 'SHARES'; splits: SharesSplitInput[] };

export function calculateSplits(
  totalAmountPaise: number,
  request: SplitCalculationRequest,
): SplitAllocation[] {
  switch (request.splitType) {
    case 'EQUAL':
      return calculateEqualSplit(totalAmountPaise, request.participantIds);
    case 'EXACT':
      return calculateExactSplit(totalAmountPaise, request.splits);
    case 'PERCENTAGE':
      return calculatePercentageSplit(totalAmountPaise, request.splits);
    case 'SHARES':
      return calculateSharesSplit(totalAmountPaise, request.splits);
    default: {
      const exhaustive: never = request;
      throw new Error(`Unsupported splitType: ${String(exhaustive)}`);
    }
  }
}

export type ExpenseLike = Pick<Expense, 'amountPaise' | 'paidById' | 'splits'>;
export type SettlementLike = Pick<Settlement, 'fromId' | 'toId' | 'amountPaise'>;

/**
 * Compute per-member net balances in integer paise and either:
 * - Smart Settlement (min-cash-flow greedy max-matching) when simplifyDebts === true
 * - Direct Pairwise Netting without third-party routing when simplifyDebts === false
 */
export function calculateGroupBalances({
  members,
  expenses,
  settlements,
  simplifyDebts,
}: {
  members: Array<Pick<Member, 'id'>>;
  expenses: ExpenseLike[];
  settlements: SettlementLike[];
  simplifyDebts: boolean;
}): GroupBalanceResult {
  const balanceMap = new Map<string, MemberBalance>();

  const ensureMember = (memberId: string): MemberBalance => {
    let entry = balanceMap.get(memberId);
    if (!entry) {
      entry = {
        memberId,
        totalPaidPaise: 0,
        totalOwedPaise: 0,
        settlementsPaidPaise: 0,
        settlementsReceivedPaise: 0,
        netPaise: 0,
      };
      balanceMap.set(memberId, entry);
    }
    return entry;
  };

  for (const member of members) {
    ensureMember(member.id);
  }

  for (const expense of expenses) {
    const payer = ensureMember(expense.paidById);
    payer.totalPaidPaise += expense.amountPaise;

    for (const split of expense.splits) {
      const participant = ensureMember(split.memberId);
      participant.totalOwedPaise += split.amountPaise;
    }
  }

  for (const settlement of settlements) {
    const sender = ensureMember(settlement.fromId);
    const receiver = ensureMember(settlement.toId);
    sender.settlementsPaidPaise += settlement.amountPaise;
    receiver.settlementsReceivedPaise += settlement.amountPaise;
  }

  const memberBalances = Array.from(balanceMap.values()).map((entry) => ({
    ...entry,
    netPaise:
      entry.totalPaidPaise -
      entry.totalOwedPaise +
      entry.settlementsPaidPaise -
      entry.settlementsReceivedPaise,
  }));

  if (simplifyDebts) {
    const debtors: Array<{ id: string; owedPaise: number }> = [];
    const creditors: Array<{ id: string; netPaise: number }> = [];

    for (const mb of memberBalances) {
      if (mb.netPaise < 0) {
        debtors.push({ id: mb.memberId, owedPaise: -mb.netPaise });
      } else if (mb.netPaise > 0) {
        creditors.push({ id: mb.memberId, netPaise: mb.netPaise });
      }
    }

    const transfers: DebtTransfer[] = [];
    while (debtors.length > 0 && creditors.length > 0) {
      debtors.sort(
        (a, b) => b.owedPaise - a.owedPaise || compareIds(a.id, b.id),
      );
      creditors.sort(
        (a, b) => b.netPaise - a.netPaise || compareIds(a.id, b.id),
      );

      const largestDebtor = debtors[0];
      const largestCreditor = creditors[0];
      const transfer = Math.min(
        largestDebtor.owedPaise,
        largestCreditor.netPaise,
      );

      if (transfer > 0) {
        transfers.push({
          fromId: largestDebtor.id,
          toId: largestCreditor.id,
          amountPaise: transfer,
        });
      }

      largestDebtor.owedPaise -= transfer;
      largestCreditor.netPaise -= transfer;

      if (largestDebtor.owedPaise === 0) {
        debtors.shift();
      }
      if (largestCreditor.netPaise === 0) {
        creditors.shift();
      }
    }

    return { memberBalances, transfers };
  }

  // Pairwise Mode: aggregate direct debts from each expense and subtract direct settlements.
  // Key uses canonical pair (u < v); positive value means u owes v, negative means v owes u.
  const pairLedger = new Map<string, { u: string; v: string; uOwesV: number }>();

  const adjustPairDebt = (fromId: string, toId: string, deltaPaise: number) => {
    if (fromId === toId || deltaPaise === 0) return;
    const isOrdered = compareIds(fromId, toId) < 0;
    const u = isOrdered ? fromId : toId;
    const v = isOrdered ? toId : fromId;
    const key = `${u}\0${v}`;

    let record = pairLedger.get(key);
    if (!record) {
      record = { u, v, uOwesV: 0 };
      pairLedger.set(key, record);
    }

    record.uOwesV += isOrdered ? deltaPaise : -deltaPaise;
  };

  for (const expense of expenses) {
    for (const split of expense.splits) {
      adjustPairDebt(split.memberId, expense.paidById, split.amountPaise);
    }
  }

  for (const settlement of settlements) {
    // Settlement from -> to reduces what `from` owes `to`.
    adjustPairDebt(settlement.fromId, settlement.toId, -settlement.amountPaise);
  }

  const transfers: DebtTransfer[] = [];
  for (const record of pairLedger.values()) {
    if (record.uOwesV > 0) {
      transfers.push({
        fromId: record.u,
        toId: record.v,
        amountPaise: record.uOwesV,
      });
    } else if (record.uOwesV < 0) {
      transfers.push({
        fromId: record.v,
        toId: record.u,
        amountPaise: -record.uOwesV,
      });
    }
  }

  transfers.sort(
    (a, b) =>
      b.amountPaise - a.amountPaise ||
      compareIds(a.fromId, b.fromId) ||
      compareIds(a.toId, b.toId),
  );

  return { memberBalances, transfers };
}

export type { SplitType };
