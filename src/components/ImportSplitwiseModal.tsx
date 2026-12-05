import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FileSpreadsheet,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { formatINR } from '../lib/currency';
import { importSplitwiseEntries } from '../lib/groupService';
import {
  autoMatchFileMembers,
  CREATE_NEW_MEMBER_VALUE,
  parseSplitwiseFile,
  type ParsedSplitwiseResult,
} from '../lib/splitwiseImporter';
import type { Member } from '../types/models';

interface ImportSplitwiseModalProps {
  open: boolean;
  groupSlug: string;
  groupMembers: Member[];
  currentMemberId: string | null;
  onClose: () => void;
  onImported: (message: string) => void;
}

type ImportStep = 1 | 2 | 3;

export function ImportSplitwiseModal({
  open,
  groupSlug,
  groupMembers,
  currentMemberId,
  onClose,
  onImported,
}: ImportSplitwiseModalProps) {
  const [step, setStep] = useState<ImportStep>(1);
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedSplitwiseResult | null>(null);
  const [memberMapping, setMemberMapping] = useState<Record<string, string>>(
    {},
  );
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setStep(1);
      setFileName('');
      setParsed(null);
      setMemberMapping({});
      setParsing(false);
      setImporting(false);
      setError(null);
    }
  }, [open]);

  const newMembersCount = useMemo(
    () =>
      Object.values(memberMapping).filter((v) => v === CREATE_NEW_MEMBER_VALUE)
        .length,
    [memberMapping],
  );

  const previewItems = useMemo(() => {
    if (!parsed) return [];
    const combined = [...parsed.expenses, ...parsed.settlements].sort(
      (a, b) => b.date - a.date,
    );
    return combined.slice(0, 5);
  }, [parsed]);

  if (!open) return null;

  const resolvePreviewName = (fileMember: string): string => {
    const mapped = memberMapping[fileMember];
    if (!mapped || mapped === CREATE_NEW_MEMBER_VALUE) {
      return fileMember;
    }
    return groupMembers.find((m) => m.id === mapped)?.name ?? fileMember;
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setParsing(true);
    setError(null);
    try {
      const buffer = await file.arrayBuffer();
      const result = parseSplitwiseFile(buffer);
      if (result.expenses.length === 0 && result.settlements.length === 0) {
        throw new Error(
          'No valid expense or settlement rows were found in this file.',
        );
      }

      setFileName(file.name);
      setParsed(result);
      setMemberMapping(
        autoMatchFileMembers(result.fileMembers, groupMembers),
      );
      setStep(2);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not read this Splitwise export file.',
      );
    } finally {
      setParsing(false);
      e.target.value = '';
    }
  };

  const handleImportAll = async () => {
    if (!parsed || importing) return;

    setImporting(true);
    setError(null);
    try {
      const summary = await importSplitwiseEntries({
        groupSlug,
        memberMapping,
        expenses: parsed.expenses,
        settlements: parsed.settlements,
        createdBy: currentMemberId ?? groupMembers[0]?.id ?? '',
      });

      const parts = [
        `Imported ${summary.importedExpenses} ${
          summary.importedExpenses === 1 ? 'expense' : 'expenses'
        }`,
      ];
      if (summary.importedSettlements > 0) {
        parts.push(
          `${summary.importedSettlements} ${
            summary.importedSettlements === 1 ? 'settlement' : 'settlements'
          }`,
        );
      }
      onImported(parts.join(' and '));
      onClose();
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to import Splitwise entries.',
      );
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center">
      <div className="w-full max-w-[480px] bg-white rounded-t-2xl sm:rounded-2xl shadow-xl max-h-[92dvh] flex flex-col pb-[env(safe-area-inset-bottom)]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Import from Splitwise
              </h2>
              <p className="text-[11px] text-slate-500">
                Step {step} of 3 •{' '}
                {step === 1
                  ? 'Upload Export'
                  : step === 2
                    ? 'Map Members'
                    : 'Preview & Import'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={importing}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Step Indicator */}
        <div className="grid grid-cols-3 gap-1.5 px-5 pt-3">
          {[1, 2, 3].map((s) => (
            <div
              key={s}
              className={`h-1.5 rounded-full transition-colors ${
                s <= step ? 'bg-emerald-500' : 'bg-slate-200'
              }`}
            />
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {step === 1 && (
            <div className="space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Export your group spreadsheet from Splitwise (
                <span className="font-medium text-slate-800">
                  Export as spreadsheet / .xlsx / .csv
                </span>
                ) and select it below. Everything is parsed locally in your browser.
              </p>

              <label className="block cursor-pointer rounded-2xl border-2 border-dashed border-emerald-300 bg-emerald-50/50 hover:bg-emerald-50 transition-colors p-7 text-center space-y-2.5">
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleFileChange}
                  disabled={parsing}
                  className="hidden"
                />
                <div className="w-11 h-11 rounded-2xl bg-emerald-100 text-emerald-700 mx-auto flex items-center justify-center">
                  <Upload className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-emerald-900">
                    {parsing
                      ? 'Parsing spreadsheet…'
                      : 'Tap to choose .xlsx, .xls, or .csv'}
                  </div>
                  <div className="text-[11px] text-emerald-700 mt-0.5">
                    Supports Splitwise Date, Description, Category, Cost &amp; Currency exports
                  </div>
                </div>
              </label>
            </div>
          )}

          {step === 2 && parsed && (
            <div className="space-y-3.5">
              <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-600 flex items-center justify-between">
                <span className="truncate font-medium text-slate-800">
                  {fileName}
                </span>
                <span className="shrink-0 ml-2 text-slate-500">
                  {parsed.fileMembers.length} members
                </span>
              </div>

              <p className="text-xs text-slate-500">
                Match each name from the Splitwise file to a member in this group, or create a new member.
              </p>

              <div className="space-y-2.5">
                {parsed.fileMembers.map((fileMember) => {
                  const selected =
                    memberMapping[fileMember] ?? CREATE_NEW_MEMBER_VALUE;
                  const isCreatingNew = selected === CREATE_NEW_MEMBER_VALUE;
                  return (
                    <div
                      key={fileMember}
                      className="p-3 rounded-xl bg-white border border-slate-200 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-800 truncate">
                          {fileMember}
                        </span>
                        {isCreatingNew && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full shrink-0">
                            <UserPlus className="w-3 h-3" />
                            New member
                          </span>
                        )}
                      </div>
                      <select
                        value={selected}
                        onChange={(e) =>
                          setMemberMapping((prev) => ({
                            ...prev,
                            [fileMember]: e.target.value,
                          }))
                        }
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      >
                        {groupMembers.map((gm) => (
                          <option key={gm.id} value={gm.id}>
                            {gm.name}
                          </option>
                        ))}
                        <option value={CREATE_NEW_MEMBER_VALUE}>
                          + Create as new member ({fileMember})
                        </option>
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {step === 3 && parsed && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1">
                <div className="flex items-center gap-2 text-sm font-bold text-emerald-900">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    Found {parsed.expenses.length}{' '}
                    {parsed.expenses.length === 1 ? 'expense' : 'expenses'} (
                    {formatINR(parsed.totalExpensePaise)}) and{' '}
                    {parsed.settlements.length}{' '}
                    {parsed.settlements.length === 1
                      ? 'settlement'
                      : 'settlements'}
                  </span>
                </div>
                {newMembersCount > 0 && (
                  <p className="text-xs text-emerald-800 pl-6">
                    +{newMembersCount} new{' '}
                    {newMembersCount === 1 ? 'member' : 'members'} will be added to the group.
                  </p>
                )}
              </div>

              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                  Preview (first {previewItems.length} items)
                </div>
                <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                  {previewItems.map((item, idx) => {
                    const dateText = new Date(item.date).toLocaleDateString(
                      'en-IN',
                      { day: 'numeric', month: 'short', year: 'numeric' },
                    );
                    if (item.kind === 'SETTLEMENT') {
                      return (
                        <div
                          key={`st_${idx}`}
                          className="px-3.5 py-2.5 bg-white flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-emerald-700 truncate">
                              Settlement: {resolvePreviewName(item.fromFileMember)}{' '}
                              → {resolvePreviewName(item.toFileMember)}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {dateText}
                            </div>
                          </div>
                          <span className="text-xs font-bold text-emerald-700 shrink-0">
                            {formatINR(item.amountPaise)}
                          </span>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={`exp_${idx}`}
                        className="px-3.5 py-2.5 bg-white flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 truncate">
                            {item.description}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {dateText} • Paid by{' '}
                            {resolvePreviewName(item.paidByFileMember)}
                          </div>
                        </div>
                        <span className="text-xs font-bold text-slate-900 shrink-0">
                          {formatINR(item.amountPaise)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {error}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        {step > 1 && (
          <div className="px-5 py-3.5 border-t border-slate-100 flex gap-2.5">
            <button
              type="button"
              onClick={() => setStep(step === 3 ? 2 : 1)}
              disabled={importing}
              className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold flex items-center gap-1.5"
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </button>

            {step === 2 ? (
              <button
                type="button"
                onClick={() => setStep(3)}
                className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-semibold flex items-center justify-center gap-1.5"
              >
                Preview Import
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleImportAll}
                disabled={importing}
                className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:bg-slate-200 disabled:text-slate-400 text-white text-sm font-semibold"
              >
                {importing ? 'Importing…' : 'Import All'}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
