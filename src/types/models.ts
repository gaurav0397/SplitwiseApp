export type SplitType = 'EQUAL' | 'EXACT' | 'PERCENTAGE' | 'SHARES';

export interface Member {
  id: string;
  name: string;
  upiId?: string;
}

export interface Group {
  slug: string;
  name: string;
  simplifyDebts: boolean;
  members: Member[];
  createdAt: number;
}

export interface ExpenseSplit {
  memberId: string;
  amountPaise: number;
  rawInput?: number;
}

export interface Expense {
  id: string;
  description: string;
  amountPaise: number;
  paidById: string;
  splitType: SplitType;
  splits: ExpenseSplit[];
  date: number;
  createdBy: string;
  createdAt?: number;
}

export interface Settlement {
  id: string;
  fromId: string;
  toId: string;
  amountPaise: number;
  date: number;
}

export interface VisitedGroup {
  groupSlug: string;
  groupName: string;
  lastVisitedAt: number;
}
