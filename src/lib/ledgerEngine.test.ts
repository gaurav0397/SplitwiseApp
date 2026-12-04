import { describe, expect, it } from 'vitest';
import {
  calculateEqualSplit,
  calculateExactSplit,
  calculateGroupBalances,
  calculatePercentageSplit,
  calculateSharesSplit,
  calculateSplits,
} from './ledgerEngine';

describe('Split Calculators', () => {
  describe('EQUAL split', () => {
    it('divides evenly when divisible', () => {
      const result = calculateEqualSplit(30000, ['b', 'a', 'c']);
      expect(result).toEqual([
        { memberId: 'a', amountPaise: 10000 },
        { memberId: 'b', amountPaise: 10000 },
        { memberId: 'c', amountPaise: 10000 },
      ]);
      expect(result.reduce((s, x) => s + x.amountPaise, 0)).toBe(30000);
    });

    it('distributes remainder paise deterministically by memberId ascending', () => {
      // 1000 paise (₹10) / 3 = 333 + 1 remainder -> first sorted member gets +1
      const result = calculateEqualSplit(1000, ['rahul', 'amit', 'neha']);
      expect(result).toEqual([
        { memberId: 'amit', amountPaise: 334 },
        { memberId: 'neha', amountPaise: 333 },
        { memberId: 'rahul', amountPaise: 333 },
      ]);
      expect(result.reduce((s, x) => s + x.amountPaise, 0)).toBe(1000);
    });

    it('distributes remainder of 2 paise across first two sorted participants', () => {
      const result = calculateEqualSplit(101, ['m3', 'm1', 'm2']);
      expect(result).toEqual([
        { memberId: 'm1', amountPaise: 34 },
        { memberId: 'm2', amountPaise: 34 },
        { memberId: 'm3', amountPaise: 33 },
      ]);
    });

    it('handles zero amount and throws on empty or duplicate participants', () => {
      expect(calculateEqualSplit(0, ['a', 'b'])).toEqual([
        { memberId: 'a', amountPaise: 0 },
        { memberId: 'b', amountPaise: 0 },
      ]);
      expect(() => calculateEqualSplit(100, [])).toThrow();
      expect(() => calculateEqualSplit(100, ['a', 'a'])).toThrow();
      expect(() => calculateEqualSplit(-10, ['a'])).toThrow();
    });
  });

  describe('EXACT split', () => {
    it('accepts exact splits matching totalAmountPaise', () => {
      const result = calculateExactSplit(25050, [
        { memberId: 'a', amountPaise: 15000 },
        { memberId: 'b', amountPaise: 10050 },
      ]);
      expect(result).toEqual([
        { memberId: 'a', amountPaise: 15000 },
        { memberId: 'b', amountPaise: 10050 },
      ]);
    });

    it('rejects exact splits that do not sum to totalAmountPaise', () => {
      expect(() =>
        calculateExactSplit(25050, [
          { memberId: 'a', amountPaise: 15000 },
          { memberId: 'b', amountPaise: 10000 },
        ]),
      ).toThrow();
    });

    it('rejects negative or non-integer amounts', () => {
      expect(() =>
        calculateExactSplit(100, [
          { memberId: 'a', amountPaise: -10 },
          { memberId: 'b', amountPaise: 110 },
        ]),
      ).toThrow();
      expect(() =>
        calculateExactSplit(100, [{ memberId: 'a', amountPaise: 99.5 }]),
      ).toThrow();
    });
  });

  describe('PERCENTAGE split', () => {
    it('splits clean percentages without float drift', () => {
      // 10000 paise * 29% is a classic IEEE-754 trap (0.29 * 1000)
      const result = calculatePercentageSplit(1000, [
        { memberId: 'a', percentage: 29 },
        { memberId: 'b', percentage: 71 },
      ]);
      expect(result).toEqual([
        { memberId: 'a', amountPaise: 290 },
        { memberId: 'b', amountPaise: 710 },
      ]);
    });

    it('distributes remainder paise to largest shares', () => {
      const result = calculatePercentageSplit(101, [
        { memberId: 'a', percentage: 25 },
        { memberId: 'b', percentage: 50 },
        { memberId: 'c', percentage: 25 },
      ]);
      expect(result).toEqual([
        { memberId: 'a', amountPaise: 25 },
        { memberId: 'b', amountPaise: 51 },
        { memberId: 'c', amountPaise: 25 },
      ]);
      expect(result.reduce((s, x) => s + x.amountPaise, 0)).toBe(101);
    });

    it('handles 33.33 / 33.33 / 33.34 split to the exact paisa', () => {
      const result = calculatePercentageSplit(10000, [
        { memberId: 'a', percentage: 33.33 },
        { memberId: 'b', percentage: 33.33 },
        { memberId: 'c', percentage: 33.34 },
      ]);
      expect(result).toEqual([
        { memberId: 'a', amountPaise: 3333 },
        { memberId: 'b', amountPaise: 3333 },
        { memberId: 'c', amountPaise: 3334 },
      ]);
    });

    it('never assigns remainder to 0% shares and rejects invalid sums', () => {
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
    });
  });

  describe('SHARES split', () => {
    it('calculates proportional shares and gives remainder to largest share', () => {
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

    it('breaks ties deterministically by memberId ascending', () => {
      const result = calculateSharesSplit(100, [
        { memberId: 'zoe', shares: 2 },
        { memberId: 'amit', shares: 2 },
        { memberId: 'neha', shares: 1 },
      ]);
      // 100 * 2/5 = 40, 40, 20 -> exact 100; try 101:
      expect(result.reduce((s, x) => s + x.amountPaise, 0)).toBe(100);

      const oddResult = calculateSharesSplit(101, [
        { memberId: 'zoe', shares: 2 },
        { memberId: 'amit', shares: 2 },
        { memberId: 'neha', shares: 1 },
      ]);
      expect(oddResult).toEqual([
        { memberId: 'zoe', amountPaise: 40 },
        { memberId: 'amit', amountPaise: 41 },
        { memberId: 'neha', amountPaise: 20 },
      ]);
    });

    it('supports unified calculateSplits dispatcher', () => {
      const result = calculateSplits(300, {
        splitType: 'SHARES',
        splits: [
          { memberId: 'a', shares: 1 },
          { memberId: 'b', shares: 2 },
        ],
      });
      expect(result).toEqual([
        { memberId: 'a', amountPaise: 100 },
        { memberId: 'b', amountPaise: 200 },
      ]);
    });
  });
});

describe('calculateGroupBalances', () => {
  const members = [{ id: 'amit' }, { id: 'rahul' }, { id: 'neha' }];

  it('simplifies transitive chains (A owes B, B owes C -> A owes C)', () => {
    const expenses = [
      {
        amountPaise: 50000, // Rahul pays ₹500 for Amit
        paidById: 'rahul',
        splits: [{ memberId: 'amit', amountPaise: 50000 }],
      },
      {
        amountPaise: 50000, // Neha pays ₹500 for Rahul
        paidById: 'neha',
        splits: [{ memberId: 'rahul', amountPaise: 50000 }],
      },
    ];

    const simplified = calculateGroupBalances({
      members,
      expenses,
      settlements: [],
      simplifyDebts: true,
    });

    expect(simplified.transfers).toEqual([
      { fromId: 'amit', toId: 'neha', amountPaise: 50000 },
    ]);

    const pairwise = calculateGroupBalances({
      members,
      expenses,
      settlements: [],
      simplifyDebts: false,
    });

    expect(pairwise.transfers).toEqual([
      { fromId: 'amit', toId: 'rahul', amountPaise: 50000 },
      { fromId: 'rahul', toId: 'neha', amountPaise: 50000 },
    ]);
  });

  it('cancels cyclic debts in Smart Settlement while preserving them in Pairwise Mode', () => {
    const expenses = [
      {
        amountPaise: 30000,
        paidById: 'rahul',
        splits: [{ memberId: 'amit', amountPaise: 30000 }],
      },
      {
        amountPaise: 30000,
        paidById: 'neha',
        splits: [{ memberId: 'rahul', amountPaise: 30000 }],
      },
      {
        amountPaise: 30000,
        paidById: 'amit',
        splits: [{ memberId: 'neha', amountPaise: 30000 }],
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

    const pairwise = calculateGroupBalances({
      members,
      expenses,
      settlements: [],
      simplifyDebts: false,
    });
    expect(pairwise.transfers).toHaveLength(3);
  });

  it('correctly applies settlements in both Smart Settlement and Pairwise Mode', () => {
    const expenses = [
      {
        amountPaise: 90000, // ₹900 split 3 ways (₹300 each), paid by Rahul
        paidById: 'rahul',
        splits: [
          { memberId: 'amit', amountPaise: 30000 },
          { memberId: 'rahul', amountPaise: 30000 },
          { memberId: 'neha', amountPaise: 30000 },
        ],
      },
    ];
    const settlements = [
      { fromId: 'amit', toId: 'rahul', amountPaise: 15000 }, // Amit settles ₹150
    ];

    const simplified = calculateGroupBalances({
      members,
      expenses,
      settlements,
      simplifyDebts: true,
    });

    expect(simplified.transfers).toEqual([
      { fromId: 'neha', toId: 'rahul', amountPaise: 30000 },
      { fromId: 'amit', toId: 'rahul', amountPaise: 15000 },
    ]);

    const pairwise = calculateGroupBalances({
      members,
      expenses,
      settlements,
      simplifyDebts: false,
    });
    expect(pairwise.transfers).toEqual([
      { fromId: 'neha', toId: 'rahul', amountPaise: 30000 },
      { fromId: 'amit', toId: 'rahul', amountPaise: 15000 },
    ]);
  });

  it('nets opposing pairwise debts and handles overpayment settlements', () => {
    const expenses = [
      {
        amountPaise: 60000, // Amit owes Rahul ₹600
        paidById: 'rahul',
        splits: [{ memberId: 'amit', amountPaise: 60000 }],
      },
      {
        amountPaise: 20000, // Rahul owes Amit ₹200
        paidById: 'amit',
        splits: [{ memberId: 'rahul', amountPaise: 20000 }],
      },
    ];
    const settlements = [
      { fromId: 'amit', toId: 'rahul', amountPaise: 50000 }, // Amit pays ₹500 (₹100 over)
    ];

    const pairwise = calculateGroupBalances({
      members: [{ id: 'amit' }, { id: 'rahul' }],
      expenses,
      settlements,
      simplifyDebts: false,
    });
    expect(pairwise.transfers).toEqual([
      { fromId: 'rahul', toId: 'amit', amountPaise: 10000 },
    ]);
  });

  it('handles multi-person complex expenses preserving net conservation of paise', () => {
    const group = [
      { id: 'a' },
      { id: 'b' },
      { id: 'c' },
      { id: 'd' },
    ];
    const expenses = [
      {
        amountPaise: 120000,
        paidById: 'a',
        splits: calculateEqualSplit(120000, ['a', 'b', 'c', 'd']),
      },
      {
        amountPaise: 45501,
        paidById: 'b',
        splits: calculateEqualSplit(45501, ['a', 'b', 'c']),
      },
      {
        amountPaise: 30000,
        paidById: 'c',
        splits: calculatePercentageSplit(30000, [
          { memberId: 'b', percentage: 40 },
          { memberId: 'd', percentage: 60 },
        ]),
      },
    ];

    const result = calculateGroupBalances({
      members: group,
      expenses,
      settlements: [],
      simplifyDebts: true,
    });

    const netSum = result.memberBalances.reduce((s, m) => s + m.netPaise, 0);
    expect(netSum).toBe(0);

    // Reconstruct net balance from emitted transfers and confirm exact match
    const reconstructed = new Map<string, number>();
    for (const m of group) reconstructed.set(m.id, 0);
    for (const t of result.transfers) {
      reconstructed.set(t.fromId, (reconstructed.get(t.fromId) ?? 0) - t.amountPaise);
      reconstructed.set(t.toId, (reconstructed.get(t.toId) ?? 0) + t.amountPaise);
    }

    for (const mb of result.memberBalances) {
      expect(reconstructed.get(mb.memberId)).toBe(mb.netPaise);
    }
  });
});
