import { ArrowRight, CheckCircle2, QrCode, Smartphone, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  formatINR,
  formatRupeesForInput,
  formatRupeesForUPI,
  parseRupeesToPaise,
} from '../lib/currency';
import { recordSettlement } from '../lib/groupService';
import { sendGroupPushNotification } from '../lib/pushNotifications';
import type { Member } from '../types/models';

export interface SettleUpTarget {
  fromId: string;
  toId: string;
  amountPaise: number;
}

interface SettleUpModalProps {
  open: boolean;
  groupSlug: string;
  groupName: string;
  members: Member[];
  currentMemberId: string | null;
  target: SettleUpTarget | null;
  onClose: () => void;
}

export function SettleUpModal({
  open,
  groupSlug,
  groupName,
  members,
  currentMemberId,
  target,
  onClose,
}: SettleUpModalProps) {
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [showQr, setShowQr] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (target) {
      setFromId(target.fromId);
      setToId(target.toId);
      setAmountInput(formatRupeesForInput(target.amountPaise));
    } else if (members.length >= 2) {
      setFromId(members[0].id);
      setToId(members[1].id);
      setAmountInput('');
    }
    setShowQr(false);
    setError(null);
  }, [open, target, members]);

  if (!open) return null;

  const parsedPaise = parseRupeesToPaise(amountInput);
  const amountPaise = parsedPaise !== null && parsedPaise > 0 ? parsedPaise : 0;
  const recipient = members.find((m) => m.id === toId);
  const hasUpi = Boolean(recipient?.upiId?.trim());

  const upiUri =
    hasUpi && recipient?.upiId && amountPaise > 0
      ? `upi://pay?pa=${recipient.upiId.trim()}&pn=${encodeURIComponent(
          recipient.name,
        )}&am=${formatRupeesForUPI(amountPaise)}&cu=INR&tn=SplitLocal`
      : null;

  const canSubmit =
    Boolean(fromId) &&
    Boolean(toId) &&
    fromId !== toId &&
    amountPaise > 0 &&
    !submitting;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setError(null);
    try {
      await recordSettlement(groupSlug, {
        fromId,
        toId,
        amountPaise,
      });
      const fromName = members.find((m) => m.id === fromId)?.name ?? 'Someone';
      const toName = members.find((m) => m.id === toId)?.name ?? 'Someone';
      sendGroupPushNotification({
        groupSlug,
        title: groupName || 'SplitLocal',
        body: `${fromName} paid ${toName} ${formatINR(amountPaise)}`,
        url: `/g/${groupSlug}`,
        excludeMemberId: currentMemberId ?? fromId,
      });
      onClose();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Failed to record settlement.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center">
      <div className="w-full max-w-[480px] bg-white rounded-t-2xl sm:rounded-2xl shadow-xl max-h-[92dvh] flex flex-col pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </div>
            <h2 className="text-base font-semibold text-slate-900">
              Settle Up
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
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <div>
              <label
                htmlFor="settle-from"
                className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1"
              >
                From (Payer)
              </label>
              <select
                id="settle-from"
                value={fromId}
                onChange={(e) => setFromId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="pt-5 text-slate-400">
              <ArrowRight className="w-4 h-4" />
            </div>

            <div>
              <label
                htmlFor="settle-to"
                className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1"
              >
                To (Receiver)
              </label>
              <select
                id="settle-to"
                value={toId}
                onChange={(e) => setToId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {fromId === toId && fromId && (
            <div className="text-xs text-rose-600">
              Payer and receiver must be different people.
            </div>
          )}

          <div>
            <label
              htmlFor="settle-amount"
              className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1"
            >
              Amount (₹)
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 font-semibold">
                ₹
              </span>
              <input
                id="settle-amount"
                type="text"
                inputMode="decimal"
                placeholder="0.00"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="w-full rounded-xl border border-slate-200 pl-8 pr-3 py-3 text-lg font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          {hasUpi && upiUri && (
            <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold text-emerald-900">
                    UPI Payment Available
                  </div>
                  <div className="text-xs text-emerald-700 font-mono">
                    {recipient?.upiId}
                  </div>
                </div>
                <span className="text-xs font-semibold text-emerald-800">
                  {formatINR(amountPaise)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <a
                  href={upiUri}
                  className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Smartphone className="w-4 h-4" />
                  Pay via UPI App
                </a>
                <button
                  type="button"
                  onClick={() => setShowQr((v) => !v)}
                  className="py-2.5 px-3 rounded-xl border border-emerald-300 bg-white hover:bg-emerald-50 text-emerald-800 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <QrCode className="w-4 h-4" />
                  {showQr ? 'Hide UPI QR' : 'Show UPI QR Code'}
                </button>
              </div>

              {showQr && (
                <div className="pt-2 flex flex-col items-center gap-2 bg-white rounded-xl p-4 border border-emerald-100">
                  <QRCodeSVG value={upiUri} size={184} includeMargin />
                  <div className="text-center">
                    <div className="text-xs font-semibold text-slate-900">
                      Scan with GPay / PhonePe / Paytm
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Paying {recipient?.name} • {formatINR(amountPaise)}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {!hasUpi && recipient && (
            <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500">
              No UPI ID saved for <span className="font-medium text-slate-700">{recipient.name}</span>.
              You can add it anytime in Group Settings.
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={!canSubmit}
            className="w-full py-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white font-semibold transition-colors"
          >
            {submitting ? 'Recording…' : 'Record Settlement'}
          </button>
        </form>
      </div>
    </div>
  );
}
