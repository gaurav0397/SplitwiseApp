import { Check, Minus, Plus, Receipt, X } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  formatINR,
  formatRupeesForInput,
  parseRupeesToPaise,
} from '../lib/currency';
import { addExpense, updateExpense } from '../lib/groupService';
import {
  calculateEqualSplit,
  calculateExactSplit,
  calculatePercentageSplit,
  calculateSharesSplit,
} from '../lib/ledgerEngine';
import { sendGroupPushNotification } from '../lib/pushNotifications';
import type { Expense, ExpenseSplit, Member, SplitType } from '../types/models';

interface ExpenseModalProps {
  open: boolean;
  groupSlug: string;
  groupName: string;
  members: Member[];
  currentMemberId: string | null;
  editingExpense: Expense | null;
  onClose: () => void;
}

const SPLIT_TABS: Array<{ id: SplitType; label: string }> = [
  { id: 'EQUAL', label: 'Equal' },
  { id: 'EXACT', label: 'Exact ₹' },
  { id: 'PERCENTAGE', label: '% Percent' },
  { id: 'SHARES', label: 'Shares' },
];

function toDateInputValue(timestampMs: number): string {
  const d = new Date(timestampMs);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function fromDateInputValue(value: string, existingDate?: number): number {
  if (existingDate !== undefined && value === toDateInputValue(existingDate)) {
    return existingDate;
  }
  const now = Date.now();
  if (value === toDateInputValue(now)) {
    return now;
  }
  const parts = value.split('-').map((p) => Number.parseInt(p, 10));
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    // Store at noon local time for non-today dates to avoid timezone day-shift edge cases
    return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0).getTime();
  }
  return now;
}

export function ExpenseModal({
  open,
  groupSlug,
  groupName,
  members,
  currentMemberId,
  editingExpense,
  onClose,
}: ExpenseModalProps) {
  const [description, setDescription] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [paidById, setPaidById] = useState('');
  const [dateStr, setDateStr] = useState(() => toDateInputValue(Date.now()));
  const [splitType, setSplitType] = useState<SplitType>('EQUAL');

  const [equalSelected, setEqualSelected] = useState<Record<string, boolean>>({});
  const [exactInputs, setExactInputs] = useState<Record<string, string>>({});
  const [percentInputs, setPercentInputs] = useState<Record<string, string>>({});
  const [shareInputs, setShareInputs] = useState<Record<string, string>>({});

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;

    const eqMap: Record<string, boolean> = {};
    const exMap: Record<string, string> = {};
    const pctMap: Record<string, string> = {};
    const shMap: Record<string, string> = {};

    if (editingExpense) {
      setDescription(editingExpense.description);
      setAmountInput(formatRupeesForInput(editingExpense.amountPaise));
      setPaidById(editingExpense.paidById);
      setDateStr(toDateInputValue(editingExpense.date));
      setSplitType(editingExpense.splitType);

      const splitByMember = new Map(
        editingExpense.splits.map((s) => [s.memberId, s]),
      );

      for (const m of members) {
        const existing = splitByMember.get(m.id);
        eqMap[m.id] = editingExpense.splitType === 'EQUAL' ? Boolean(existing) : true;
        exMap[m.id] =
          editingExpense.splitType === 'EXACT' && existing
            ? formatRupeesForInput(existing.amountPaise)
            : '';
        pctMap[m.id] =
          editingExpense.splitType === 'PERCENTAGE' && existing
            ? String(
                existing.rawInput ??
                  Number(
                    ((existing.amountPaise / Math.max(1, editingExpense.amountPaise)) * 100).toFixed(2),
                  ),
              )
            : '';
        shMap[m.id] =
          editingExpense.splitType === 'SHARES'
            ? String(existing?.rawInput ?? (existing ? 1 : 0))
            : '1';
      }
    } else {
      setDescription('');
      setAmountInput('');
      setPaidById(currentMemberId ?? members[0]?.id ?? '');
      setDateStr(toDateInputValue(Date.now()));
      setSplitType('EQUAL');

      for (const m of members) {
        eqMap[m.id] = true;
        exMap[m.id] = '';
        pctMap[m.id] = '';
        shMap[m.id] = '1';
      }
    }

    setEqualSelected(eqMap);
    setExactInputs(exMap);
    setPercentInputs(pctMap);
    setShareInputs(shMap);
    setError(null);
  }, [open, editingExpense, members, currentMemberId]);

  const totalPaise = useMemo(() => {
    const parsed = parseRupeesToPaise(amountInput);
    return parsed !== null && parsed > 0 ? parsed : 0;
  }, [amountInput]);

  const splitComputation = useMemo<{
    valid: boolean;
    message: string;
    tone: 'neutral' | 'success' | 'error';
    splits: ExpenseSplit[];
  }>(() => {
    if (totalPaise <= 0) {
      return {
        valid: false,
        message: 'Enter an expense amount greater than ₹0',
        tone: 'neutral',
        splits: [],
      };
    }

    if (splitType === 'EQUAL') {
      const selectedIds = members
        .filter((m) => equalSelected[m.id])
        .map((m) => m.id);
      if (selectedIds.length === 0) {
        return {
          valid: false,
          message: 'Select at least one person to split with',
          tone: 'error',
          splits: [],
        };
      }
      const computed = calculateEqualSplit(totalPaise, selectedIds);
      const perPerson = Math.floor(totalPaise / selectedIds.length);
      return {
        valid: true,
        message: `${formatINR(perPerson)}/person across ${selectedIds.length} ${
          selectedIds.length === 1 ? 'person' : 'people'
        }`,
        tone: 'success',
        splits: computed,
      };
    }

    if (splitType === 'EXACT') {
      const parsedSplits: Array<{ memberId: string; amountPaise: number }> = [];
      let assigned = 0;

      for (const m of members) {
        const raw = (exactInputs[m.id] ?? '').trim();
        if (!raw) {
          parsedSplits.push({ memberId: m.id, amountPaise: 0 });
          continue;
        }
        const paise = parseRupeesToPaise(raw);
        if (paise === null) {
          return {
            valid: false,
            message: `Invalid amount for ${m.name}`,
            tone: 'error',
            splits: [],
          };
        }
        assigned += paise;
        parsedSplits.push({ memberId: m.id, amountPaise: paise });
      }

      const diff = totalPaise - assigned;
      if (diff > 0) {
        return {
          valid: false,
          message: `${formatINR(diff)} left to assign`,
          tone: 'neutral',
          splits: [],
        };
      }
      if (diff < 0) {
        return {
          valid: false,
          message: `${formatINR(Math.abs(diff))} over total`,
          tone: 'error',
          splits: [],
        };
      }

      const computed = calculateExactSplit(
        totalPaise,
        parsedSplits.filter((s) => s.amountPaise > 0),
      );
      return {
        valid: true,
        message: 'Exact amounts match total',
        tone: 'success',
        splits: computed,
      };
    }

    if (splitType === 'PERCENTAGE') {
      const pctEntries: Array<{ memberId: string; percentage: number }> = [];
      let totalPct = 0;

      for (const m of members) {
        const raw = (percentInputs[m.id] ?? '').trim();
        const val = raw === '' ? 0 : Number(raw);
        if (!Number.isFinite(val) || val < 0) {
          return {
            valid: false,
            message: `Invalid percentage for ${m.name}`,
            tone: 'error',
            splits: [],
          };
        }
        totalPct += val;
        pctEntries.push({ memberId: m.id, percentage: val });
      }

      const diffPct = Number((100 - totalPct).toFixed(2));
      if (Math.abs(100 - totalPct) > 1e-4) {
        if (diffPct > 0) {
          return {
            valid: false,
            message: `${diffPct}% left to assign`,
            tone: 'neutral',
            splits: [],
          };
        }
        return {
          valid: false,
          message: `${Math.abs(diffPct)}% over 100%`,
          tone: 'error',
          splits: [],
        };
      }

      const nonZero = pctEntries.filter((e) => e.percentage > 0);
      const computed = calculatePercentageSplit(totalPaise, nonZero);
      return {
        valid: true,
        message: '100% assigned',
        tone: 'success',
        splits: computed.map((c) => ({
          ...c,
          rawInput: nonZero.find((n) => n.memberId === c.memberId)?.percentage,
        })),
      };
    }

    // SHARES
    const shareEntries: Array<{ memberId: string; shares: number }> = [];
    let totalShares = 0;
    for (const m of members) {
      const raw = (shareInputs[m.id] ?? '').trim();
      const val = raw === '' ? 0 : Number(raw);
      if (!Number.isFinite(val) || val < 0) {
        return {
          valid: false,
          message: `Invalid shares for ${m.name}`,
          tone: 'error',
          splits: [],
        };
      }
      totalShares += val;
      shareEntries.push({ memberId: m.id, shares: val });
    }

    if (totalShares <= 0) {
      return {
        valid: false,
        message: 'Assign at least 1 share',
        tone: 'error',
        splits: [],
      };
    }

    const nonZero = shareEntries.filter((e) => e.shares > 0);
    const computed = calculateSharesSplit(totalPaise, nonZero);
    return {
      valid: true,
      message: `Split across ${Number(totalShares.toFixed(2))} total shares`,
      tone: 'success',
      splits: computed.map((c) => ({
        ...c,
        rawInput: nonZero.find((n) => n.memberId === c.memberId)?.shares,
      })),
    };
  }, [
    totalPaise,
    splitType,
    members,
    equalSelected,
    exactInputs,
    percentInputs,
    shareInputs,
  ]);

  if (!open) return null;

  const canSubmit =
    description.trim().length > 0 &&
    Boolean(paidById) &&
    splitComputation.valid &&
    !submitting;

  const handleToggleEqual = (memberId: string) => {
    setEqualSelected((prev) => ({ ...prev, [memberId]: !prev[memberId] }));
  };

  const handleSelectAllEqual = () => {
    const allSelected = members.every((m) => equalSelected[m.id]);
    const next: Record<string, boolean> = {};
    for (const m of members) next[m.id] = !allSelected;
    setEqualSelected(next);
  };

  const handleStepShare = (memberId: string, delta: number) => {
    const current = Number(shareInputs[memberId] ?? '0') || 0;
    const next = Math.max(0, current + delta);
    setShareInputs((prev) => ({ ...prev, [memberId]: String(next) }));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setError(null);
    try {
      const payload = {
        description,
        amountPaise: totalPaise,
        paidById,
        splitType,
        splits: splitComputation.splits,
        date: fromDateInputValue(dateStr, editingExpense?.date),
      };

      if (editingExpense) {
        await updateExpense(groupSlug, editingExpense.id, payload);
      } else {
        const actorId = currentMemberId ?? paidById;
        await addExpense(groupSlug, {
          ...payload,
          createdBy: actorId,
        });
        const actorName =
          members.find((m) => m.id === actorId)?.name ?? 'Someone';
        sendGroupPushNotification({
          groupSlug,
          title: groupName || 'SplitLocal',
          body: `${actorName} added ${description.trim()} (${formatINR(totalPaise)})`,
          url: `/g/${groupSlug}`,
          excludeMemberId: actorId,
        });
      }
      onClose();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Failed to save expense. Try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const splitPreviewByMember = new Map(
    splitComputation.splits.map((s) => [s.memberId, s.amountPaise]),
  );

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center">
      <div className="w-full max-w-[480px] bg-white rounded-t-2xl sm:rounded-2xl shadow-xl max-h-[94dvh] flex flex-col pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <Receipt className="w-4 h-4" />
            </div>
            <h2 className="text-base font-semibold text-slate-900">
              {editingExpense ? 'Edit Expense' : 'Add Expense'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <div>
            <label
              htmlFor="exp-desc"
              className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1"
            >
              Description
            </label>
            <input
              id="exp-desc"
              type="text"
              placeholder="e.g., Cab from Airport, Dinner"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              autoFocus
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="exp-amount"
                className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1"
              >
                Amount (₹)
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 font-semibold">
                  ₹
                </span>
                <input
                  id="exp-amount"
                  type="text"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 pl-8 pr-3 py-2.5 text-slate-900 font-semibold placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="exp-date"
                className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1"
              >
                Date
              </label>
              <input
                id="exp-date"
                type="date"
                value={dateStr}
                onChange={(e) => setDateStr(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="exp-paid-by"
              className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1"
            >
              Paid By
            </label>
            <select
              id="exp-paid-by"
              value={paidById}
              onChange={(e) => setPaidById(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                  {m.id === currentMemberId ? ' (You)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
              Split Method
            </div>
            <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-100">
              {SPLIT_TABS.map((tab) => {
                const active = splitType === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSplitType(tab.id)}
                    className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-white text-emerald-700 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div
              className={`mt-2.5 px-3 py-2 rounded-xl text-xs font-medium flex items-center justify-between ${
                splitComputation.tone === 'success'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : splitComputation.tone === 'error'
                    ? 'bg-rose-50 text-rose-700 border border-rose-200'
                    : 'bg-slate-100 text-slate-700 border border-slate-200'
              }`}
            >
              <span>{splitComputation.message}</span>
              {splitType === 'EQUAL' && (
                <button
                  type="button"
                  onClick={handleSelectAllEqual}
                  className="text-emerald-700 font-semibold underline underline-offset-2 ml-2 shrink-0"
                >
                  {members.every((m) => equalSelected[m.id])
                    ? 'Deselect all'
                    : 'Select all'}
                </button>
              )}
            </div>

            <div className="mt-2.5 space-y-2">
              {members.map((member) => {
                const sharePaise = splitPreviewByMember.get(member.id) ?? 0;

                if (splitType === 'EQUAL') {
                  const checked = Boolean(equalSelected[member.id]);
                  return (
                    <button
                      key={member.id}
                      type="button"
                      onClick={() => handleToggleEqual(member.id)}
                      className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-left transition-colors ${
                        checked
                          ? 'bg-emerald-50/50 border-emerald-300'
                          : 'bg-white border-slate-200 opacity-70'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`w-5 h-5 rounded-md flex items-center justify-center border ${
                            checked
                              ? 'bg-emerald-500 border-emerald-500 text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {checked && <Check className="w-3.5 h-3.5" />}
                        </span>
                        <span className="text-sm font-medium text-slate-900">
                          {member.name}
                          {member.id === currentMemberId ? ' (You)' : ''}
                        </span>
                      </div>
                      <span className="text-sm font-semibold text-slate-700">
                        {checked && totalPaise > 0 ? formatINR(sharePaise) : '—'}
                      </span>
                    </button>
                  );
                }

                if (splitType === 'EXACT') {
                  return (
                    <div
                      key={member.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl border border-slate-200 bg-white"
                    >
                      <span className="text-sm font-medium text-slate-900 truncate">
                        {member.name}
                        {member.id === currentMemberId ? ' (You)' : ''}
                      </span>
                      <div className="relative w-28 shrink-0">
                        <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                          ₹
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="0"
                          value={exactInputs[member.id] ?? ''}
                          onChange={(e) =>
                            setExactInputs((prev) => ({
                              ...prev,
                              [member.id]: e.target.value,
                            }))
                          }
                          className="w-full rounded-lg border border-slate-200 pl-6 pr-2.5 py-1.5 text-right text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                    </div>
                  );
                }

                if (splitType === 'PERCENTAGE') {
                  return (
                    <div
                      key={member.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl border border-slate-200 bg-white"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 truncate">
                          {member.name}
                          {member.id === currentMemberId ? ' (You)' : ''}
                        </div>
                        {splitComputation.valid && totalPaise > 0 && (
                          <div className="text-xs text-slate-500">
                            {formatINR(sharePaise)}
                          </div>
                        )}
                      </div>
                      <div className="relative w-24 shrink-0">
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="0"
                          value={percentInputs[member.id] ?? ''}
                          onChange={(e) =>
                            setPercentInputs((prev) => ({
                              ...prev,
                              [member.id]: e.target.value,
                            }))
                          }
                          className="w-full rounded-lg border border-slate-200 pl-2.5 pr-7 py-1.5 text-right text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                        <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                          %
                        </span>
                      </div>
                    </div>
                  );
                }

                // SHARES
                return (
                  <div
                    key={member.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">
                        {member.name}
                        {member.id === currentMemberId ? ' (You)' : ''}
                      </div>
                      {splitComputation.valid && totalPaise > 0 && (
                        <div className="text-xs text-slate-500">
                          {formatINR(sharePaise)}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleStepShare(member.id, -1)}
                        className="w-8 h-8 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-100"
                        aria-label={`Decrease shares for ${member.name}`}
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={shareInputs[member.id] ?? '0'}
                        onChange={(e) =>
                          setShareInputs((prev) => ({
                            ...prev,
                            [member.id]: e.target.value,
                          }))
                        }
                        className="w-12 rounded-lg border border-slate-200 py-1.5 text-center text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={() => handleStepShare(member.id, 1)}
                        className="w-8 h-8 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-100"
                        aria-label={`Increase shares for ${member.name}`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {error}
            </div>
          )}

          <div className="pt-2">
            <button
              type="submit"
              disabled={!canSubmit}
              className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:bg-slate-200 disabled:text-slate-400 text-white font-semibold transition-colors"
            >
              {submitting
                ? 'Saving…'
                : editingExpense
                  ? 'Save Expense Changes'
                  : 'Save Expense'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
