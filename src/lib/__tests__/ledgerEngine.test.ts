import { describe, expect, it } from 'vitest';
import {
  calculateEqualSplit,
  calculateExactSplit,
  calculateGroupBalances,
  calculatePercentageSplit,
  calculateSharesSplit,
  calculateSplits,
} from '../ledgerEngine';

describe('Split Calculators', () => {
  describe('EQUAL split', () => {
    it('distributes 10000 paise across 3 members as 3334, 3333, 3333', () => {
      const result = calculateEqualSplit(10000, ['c', 'a', 'b']);
      expect(result).toEqual([
        { memberId: 'a', amountPaise: 3334 },
        { memberId: 'b', amountPaise: 3333 },
        { memberId: 'c', amountPaise: 3333 },
      ]);
      expect(result.reduce((s, x) => s + x.amountPaise, 0)).toBe(10000);
    });

    it('distributes 10001 paise across 3 members as 3334, 3334, 3333', () => {
      const result = calculateEqualSplit(10001, ['rahul', 'amit', 'neha']);
      expect(result).toEqual([
        { memberId: 'amit', amountPaise: 3334 },
        { memberId: 'neha', amountPaise: 3334 },
        { memberId: 'rahul', amountPaise: 3333 },
      ]);
      expect(result.reduce((s, x) => s + x.amountPaise, 0)).toBe(10001);
    });

    it('divides evenly when divisible and handles zero total', () => {
      const result = calculateEqualSplit(30000, ['b', 'a', 'c']);
      expect(result).toEqual([
        { memberId: 'a', amountPaise: 10000 },
        { memberId: 'b', amountPaise: 10000 },
        { memberId: 'c', amountPaise: 10000 },
      ]);
      expect(calculateEqualSplit(0, ['a', 'b'])).toEqual([
        { memberId: 'a', amountPaise: 0 },
        { memberId: 'b', amountPaise: 0 },
      ]);
    });

    it('throws on empty, duplicate, or negative inputs', () => {
      expect(() => calculateEqualSplit(100, [])).toThrow();
      expect(() => calculateEqualSplit(100, ['a', 'a'])).toThrow();
      expect(() => calculateEqualSplit(-10, ['a'])).toThrow();
    });
  });

  describe('EXACT split', () => {
    it('accepts exact splits whose sum equals totalAmountPaise', () => {
      const result = calculateExactSplit(25050, [
        { memberId: 'a', amountPaise: 15000 },
        { memberId: 'b', amountPaise: 10050 },
      ]);
      expect(result).toEqual([
        { memberId: 'a', amountPaise: 15000 },
        { memberId: 'b', amountPaise: 10050 },
      ]);
      expect(result.reduce((s, x) => s + x.amountPaise, 0)).toBe(25050);
    });

    it('throws when exact splits do not sum to totalAmountPaise', () => {
      expect(() =>
        calculateExactSplit(25050, [
          { memberId: 'a', amountPaise: 15000 },
          { memberId: 'b', amountPaise: 10000 },
        ]),
      ).toThrow();
    });

    it('throws on negative, non-integer, or duplicate member splits', () => {
      expect(() =>
        calculateExactSplit(100, [
          { memberId: 'a', amountPaise: -10 },
          { memberId: 'b', amountPaise: 110 },
        ]),
      ).toThrow();
      expect(() =>
        calculateExactSplit(100, [{ memberId: 'a', amountPaise: 99.5 }]),
      ).toThrow();
      expect(() =>
        calculateExactSplit(100, [
          { memberId: 'a', amountPaise: 50 },
          { memberId: 'a', amountPaise: 50 },
        ]),
      ).toThrow();
    });
  });

  describe('PERCENTAGE split', () => {
    it('converts percentages without IEEE-754 drift and sums to totalAmountPaise', () => {
      const result = calculatePercentageSplit(1000, [
        { memberId: 'a', percentage: 29 },
        { memberId: 'b', percentage: 71 },
      ]);
      expect(result).toEqual([
        { memberId: 'a', amountPaise: 290 },
        { memberId: 'b', amountPaise: 710 },
      ]);
      expect(result.reduce((s, x) => s + x.amountPaise, 0)).toBe(1000);
    });

    it('distributes remainder paise to largest shares and handles 33.33/33.33/33.34', () => {
      const r1 = calculatePercentageSplit(101, [
        { memberId: 'a', percentage: 25 },
        { memberId: 'b', percentage: 50 },
        { memberId: 'c', percentage: 25 },
      ]);
      expect(r1).toEqual([
        { memberId: 'a', amountPaise: 25 },
        { memberId: 'b', amountPaise: 51 },
        { memberId: 'c', amountPaise: 25 },
      ]);
      expect(r1.reduce((s, x) => s + x.amountPaise, 0)).toBe(101);

      const r2 = calculatePercentageSplit(10000, [
        { memberId: 'a', percentage: 33.33 },
        { memberId: 'b', percentage: 33.33 },
        { memberId: 'c', percentage: 33.34 },
      ]);
      expect(r2).toEqual([
        { memberId: 'a', amountPaise: 3333 },
        { memberId: 'b', amountPaise: 3333 },
        { memberId: 'c', amountPaise: 3334 },
      ]);
      expect(r2.reduce((s, x) => s + x.amountPaise, 0)).toBe(10000);
    });

    it('never assigns remainder to 0% shares and throws when percentages do not sum to 100', () => {
      const result = calculatePercentageSplit(101, [
        { memberId: 'a', percentage: 0 },
        { memberId: 'b', percentage: 60 },
        { memberId: 'c', percentage: 40 },
      ]);
      expect(result.find((x) => x.memberId === 'a')?.amountPaise).toBe(0);
      expect(result.reduce((s, x) => s + x.amountPaise, 0)).toBe(101);

      expect(() =>
        calculatePercentageSplit(1000, [
          { memberId: 'a', percentage: 50 },
          { memberId: 'b', percentage: 40 },
        ]),
      ).toThrow();

      expect(() =>
        calculatePercentageSplit(1000, [
          { memberId: 'a', percentage: 60 },
          { memberId: 'b', percentage: 50 },
        ]),
      ).toThrow();
    });
  });

  describe('SHARES split', () => {
    it('calculates proportional shares and gives remainder to largest shares', () => {
      const result = calculateSharesSplit(1000, [
        { memberId: 'a', shares: 1 },
        { memberId: 'b', shares: 2 },
      ]);
      expect(result).toEqual([
        { memberId: 'a', amountPaise: 333 },
        { memberId: 'b', amountPaise: 667 },
      ]);
      expect(result.reduce((s, x) => s + x.amountPaise, 0)).toBe(1000);
    });

    it('breaks equal-share remainder ties by memberId ascending', () => {
      const result = calculateSharesSplit(101, [
        { memberId: 'zoe', shares: 2 },
        { memberId: 'amit', shares: 2 },
        { memberId: 'neha', shares: 1 },
      ]);
      expect(result).toEqual([
        { memberId: 'zoe', amountPaise: 40 },
        { memberId: 'amit', amountPaise: 41 },
        { memberId: 'neha', amountPaise: 20 },
      ]);
      expect(result.reduce((s, x) => s + x.amountPaise, 0)).toBe(101);
    });

    it('throws when total shares <= 0 or negative and supports calculateSplits dispatcher', () => {
      expect(() =>
        calculateSharesSplit(1000, [
          { memberId: 'a', shares: 0 },
          { memberId: 'b', shares: 0 },
        ]),
      ).toThrow();
      expect(() =>
        calculateSharesSplit(1000, [{ memberId: 'a', shares: -1 }]),
      ).toThrow();

      const dispatched = calculateSplits(300, {
        splitType: 'SHARES',
        splits: [
          { memberId: 'a', shares: 1 },
          { memberId: 'b', shares: 2 },
        ],
      });
      expect(dispatched).toEqual([
        { memberId: 'a', amountPaise: 100 },
        { memberId: 'b', amountPaise: 200 },
      ]);
    });
  });
});

describe('calculateGroupBalances', () => {
  const members = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  it('simplifies chain debt (A -> B -> C becomes A -> C) when simplifyDebts is true', () => {
    const expenses = [
      {
        amountPaise: 50000, // B pays ₹500 for A
        paidById: 'b',
        splits: [{ memberId: 'a', amountPaise: 50000 }],
      },
      {
        amountPaise: 50000, // C pays ₹500 for B
        paidById: 'c',
        splits: [{ memberId: 'b', amountPaise: 50000 }],
      },
    ];

    const simplified = calculateGroupBalances({
      members,
      expenses,
      settlements: [],
      simplifyDebts: true,
    });

    expect(simplified.transfers).toEqual([
      { fromId: 'a', toId: 'c', amountPaise: 50000 },
    ]);
  });

  it('cancels circular debt (A -> B -> C -> A) to 0 transfers when simplifyDebts is true', () => {
    const expenses = [
      {
        amountPaise: 40000,
        paidById: 'b',
        splits: [{ memberId: 'a', amountPaise: 40000 }],
      },
      {
        amountPaise: 40000,
        paidById: 'c',
        splits: [{ memberId: 'b', amountPaise: 40000 }],
      },
      {
        amountPaise: 40000,
        paidById: 'a',
        splits: [{ memberId: 'c', amountPaise: 40000 }],
      },
    ];

    const simplified = calculateGroupBalances({
      members,
      expenses,
      settlements: [],
      simplifyDebts: true,
    });

    expect(simplified.transfers).toEqual([]);
    expect(simplified.memberBalances.every((m) => m.netPaise === 0)).toBe(true);
  });

  it('reduces balances accurately after partial settlements', () => {
    const expenses = [
      {
        amountPaise: 90000,
        paidById: 'b',
        splits: [
          { memberId: 'a', amountPaise: 30000 },
          { memberId: 'b', amountPaise: 30000 },
          { memberId: 'c', amountPaise: 30000 },
        ],
      },
    ];
    const settlements = [
      { fromId: 'a', toId: 'b', amountPaise: 12500 },
      { fromId: 'c', toId: 'b', amountPaise: 30000 },
    ];

    const result = calculateGroupBalances({
      members,
      expenses,
      settlements,
      simplifyDebts: true,
    });

    expect(result.transfers).toEqual([
      { fromId: 'a', toId: 'b', amountPaise: 17500 },
    ]);
    expect(result.memberBalances.find((m) => m.memberId === 'c')?.netPaise).toBe(
      0,
    );
  });

  it('handles multi-member complex trip ledger minimizing transaction count with exact inflow/outflow conservation', () => {
    const tripMembers = [
      { id: 'gaurav' },
      { id: 'anish' },
      { id: 'navdeep' },
      { id: 'aditya' },
      { id: 'priya' },
    ];
    const expenses = [
      {
        amountPaise: 68300,
        paidById: 'gaurav',
        splits: calculateEqualSplit(68300, ['gaurav', 'anish', 'navdeep', 'aditya']),
      },
      {
        amountPaise: 245000,
        paidById: 'anish',
        splits: calculateEqualSplit(245000, [
          'gaurav',
          'anish',
          'navdeep',
          'aditya',
          'priya',
        ]),
      },
      {
        amountPaise: 120000,
        paidById: 'navdeep',
        splits: calculatePercentageSplit(120000, [
          { memberId: 'gaurav', percentage: 30 },
          { memberId: 'anish', percentage: 30 },
          { memberId: 'priya', percentage: 40 },
        ]),
      },
      {
        amountPaise: 85000,
        paidById: 'priya',
        splits: calculateSharesSplit(85000, [
          { memberId: 'aditya', shares: 2 },
          { memberId: 'priya', shares: 1 },
        ]),
      },
    ];
    const settlements = [
      { fromId: 'aditya', toId: 'anish', amountPaise: 30000 },
    ];

    const result = calculateGroupBalances({
      members: tripMembers,
      expenses,
      settlements,
      simplifyDebts: true,
    });

    // Conservation of money: sum of all member net balances is 0
    const netSum = result.memberBalances.reduce((s, m) => s + m.netPaise, 0);
    expect(netSum).toBe(0);

    // Total positive inflow equals total negative outflow
    const totalCreditorInflow = result.memberBalances
      .filter((m) => m.netPaise > 0)
      .reduce((s, m) => s + m.netPaise, 0);
    const totalDebtorOutflow = result.memberBalances
      .filter((m) => m.netPaise < 0)
      .reduce((s, m) => s + -m.netPaise, 0);
    expect(totalCreditorInflow).toBe(totalDebtorOutflow);

    // Greedy min-cash-flow always produces <= N - 1 transfers
    expect(result.transfers.length).toBeLessThanOrEqual(tripMembers.length - 1);

    // Reconstructed net from transfers strictly equals memberBalances
    const reconstructed = new Map<string, number>();
    for (const m of tripMembers) reconstructed.set(m.id, 0);
    for (const t of result.transfers) {
      expect(t.amountPaise).toBeGreaterThan(0);
      reconstructed.set(t.fromId, (reconstructed.get(t.fromId) ?? 0) - t.amountPaise);
      reconstructed.set(t.toId, (reconstructed.get(t.toId) ?? 0) + t.amountPaise);
    }

    for (const mb of result.memberBalances) {
      expect(reconstructed.get(mb.memberId)).toBe(mb.netPaise);
    }
  });

  it('preserves direct pairwise debts without third-party routing when simplifyDebts is false', () => {
    const expenses = [
      {
        amountPaise: 50000, // B pays ₹500 for A
        paidById: 'b',
        splits: [{ memberId: 'a', amountPaise: 50000 }],
      },
      {
        amountPaise: 50000, // C pays ₹500 for B
        paidById: 'c',
        splits: [{ memberId: 'b', amountPaise: 50000 }],
      },
      {
        amountPaise: 20000, // A pays ₹200 for B (opposing pairwise debt nets to A->B ₹300)
        paidById: 'a',
        splits: [{ memberId: 'b', amountPaise: 20000 }],
      },
    ];
    const settlements = [
      { fromId: 'b', toId: 'c', amountPaise: 10000 }, // B settles ₹100 directly to C
    ];

    const pairwise = calculateGroupBalances({
      members,
      expenses,
      settlements,
      simplifyDebts: false,
    });

    expect(pairwise.transfers).toEqual([
      { fromId: 'b', toId: 'c', amountPaise: 40000 },
      { fromId: 'a', toId: 'b', amountPaise: 30000 },
    ]);
  });
});
