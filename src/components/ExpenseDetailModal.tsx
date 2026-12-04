import { Calendar, Pencil, Receipt, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatINR } from '../lib/currency';
import { deleteExpense } from '../lib/groupService';
import type { Expense, Member } from '../types/models';

interface ExpenseDetailModalProps {
  expense: Expense | null;
  groupSlug: string;
  members: Member[];
  currentMemberId: string | null;
  onClose: () => void;
  onEdit: (expense: Expense) => void;
}

const SPLIT_LABELS: Record<Expense['splitType'], string> = {
  EQUAL: 'Equal Split',
  EXACT: 'Exact Amounts',
  PERCENTAGE: 'Percentage Split',
  SHARES: 'Split by Shares',
};

export function ExpenseDetailModal({
  expense,
  groupSlug,
  members,
  currentMemberId,
  onClose,
  onEdit,
}: ExpenseDetailModalProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setConfirmDelete(false);
    setDeleting(false);
  }, [expense]);

  if (!expense) return null;

  const memberMap = new Map(members.map((m) => [m.id, m.name]));
  const payerName = memberMap.get(expense.paidById) ?? 'Someone';
  const formattedDate = new Date(expense.date).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const handleDelete = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setDeleting(true);
    try {
      await deleteExpense(groupSlug, expense.id);
      onClose();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center">
      <div className="w-full max-w-[480px] bg-white rounded-t-2xl sm:rounded-2xl shadow-xl max-h-[90dvh] flex flex-col pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <Receipt className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900 truncate">
                {expense.description}
              </h2>
              <div className="flex items-center gap-1.5 text-xs text-slate-500">
                <Calendar className="w-3 h-3" />
                <span>{formattedDate}</span>
                <span>•</span>
                <span>{SPLIT_LABELS[expense.splitType]}</span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 shrink-0"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500">Total Paid by</div>
              <div className="text-sm font-semibold text-slate-900">
                {payerName}
                {expense.paidById === currentMemberId ? ' (You)' : ''}
              </div>
            </div>
            <div className="text-2xl font-bold text-slate-900">
              {formatINR(expense.amountPaise)}
            </div>
          </div>

          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
              Split Breakdown
            </div>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {expense.splits.map((split) => {
                const name = memberMap.get(split.memberId) ?? 'Member';
                const isYou = split.memberId === currentMemberId;
                return (
                  <div
                    key={split.memberId}
                    className="flex items-center justify-between px-3.5 py-2.5 bg-white text-sm"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-slate-900">
                        {name}
                        {isYou ? ' (You)' : ''}
                      </span>
                      {expense.splitType === 'PERCENTAGE' &&
                        split.rawInput !== undefined && (
                          <span className="text-xs text-slate-400">
                            ({split.rawInput}%)
                          </span>
                        )}
                      {expense.splitType === 'SHARES' &&
                        split.rawInput !== undefined && (
                          <span className="text-xs text-slate-400">
                            ({split.rawInput}x)
                          </span>
                        )}
                    </div>
                    <span className="font-semibold text-slate-800">
                      {formatINR(split.amountPaise)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => onEdit(expense)}
              className="flex-1 py-2.5 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold flex items-center justify-center gap-2"
            >
              <Pencil className="w-4 h-4" />
              Edit
            </button>
            <button
              type="button"
              onClick={handleDelete}
              disabled={deleting}
              className={`flex-1 py-2.5 px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
                confirmDelete
                  ? 'bg-rose-600 hover:bg-rose-700 text-white'
                  : 'border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700'
              }`}
            >
              <Trash2 className="w-4 h-4" />
              {deleting
                ? 'Deleting…'
                : confirmDelete
                  ? 'Confirm Delete'
                  : 'Delete'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
