import { disableNetwork, enableNetwork } from 'firebase/firestore';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Check,
  CheckCircle2,
  Cloud,
  CloudAlert,
  FileSpreadsheet,
  MessageCircle,
  Plus,
  Receipt,
  RefreshCw,
  Settings,
  Share2,
  Sparkles,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { ExpenseDetailModal } from '../components/ExpenseDetailModal';
import { ExpenseModal } from '../components/ExpenseModal';
import { GroupSettingsModal } from '../components/GroupSettingsModal';
import { ImportSplitwiseModal } from '../components/ImportSplitwiseModal';
import { SettleUpModal, type SettleUpTarget } from '../components/SettleUpModal';
import { WhoAreYouModal } from '../components/WhoAreYouModal';
import { useAuth } from '../hooks/useAuth';
import { useAutoDriveBackup } from '../hooks/useAutoDriveBackup';
import { useGroupData } from '../hooks/useGroupData';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { formatINR } from '../lib/currency';
import {
  getDb,
  hasActiveFirestoreWrites,
  isFirebaseConfigured,
} from '../lib/firebase';
import { isGoogleDriveConfigured } from '../lib/googleDriveBackup';
import { deleteSettlement, setSimplifyDebts } from '../lib/groupService';
import { calculateGroupBalances } from '../lib/ledgerEngine';
import {
  disableGroupNotifications,
  enableGroupNotifications,
  isGroupAlertsEnabled,
  isIosNonStandalone,
  subscribeForegroundMessages,
} from '../lib/pushNotifications';
import { getSavedMemberId, saveMemberId } from '../lib/storage';
import type { Expense } from '../types/models';

type FeedTab = 'EXPENSES' | 'SUMMARY';

export function GroupDashboardPage() {
  const { groupSlug } = useParams<{ groupSlug: string }>();
  const navigate = useNavigate();
  const { uid, authReady, authError } = useAuth();
  const isOnline = useOnlineStatus();
  const {
    group,
    expenses,
    settlements,
    loading,
    notFound,
    hasPendingWrites,
    fromCache,
    error,
  } = useGroupData(groupSlug, authReady, uid);
  const driveBackup = useAutoDriveBackup({
    group,
    expenses,
    settlements,
    loading,
  });
  const [resyncing, setResyncing] = useState(false);
  const [alertsEnabled, setAlertsEnabled] = useState<boolean>(() =>
    groupSlug ? isGroupAlertsEnabled(groupSlug) : false,
  );
  const [alertsBusy, setAlertsBusy] = useState(false);

  const [currentMemberId, setCurrentMemberId] = useState<string | null>(() =>
    groupSlug ? getSavedMemberId(groupSlug) : null,
  );
  const [identityPickerOpen, setIdentityPickerOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<FeedTab>('EXPENSES');

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [detailExpense, setDetailExpense] = useState<Expense | null>(null);

  const [settleModalOpen, setSettleModalOpen] = useState(false);
  const [settleTarget, setSettleTarget] = useState<SettleUpTarget | null>(null);

  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!groupSlug) return;
    setCurrentMemberId(getSavedMemberId(groupSlug));
    setAlertsEnabled(isGroupAlertsEnabled(groupSlug));
  }, [groupSlug]);

  useEffect(() => {
    const unsubscribe = subscribeForegroundMessages((alert) => {
      setToast(`${alert.title}: ${alert.body}`);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const validMemberSelected = useMemo(() => {
    if (!group || !currentMemberId) return false;
    return group.members.some((m) => m.id === currentMemberId);
  }, [group, currentMemberId]);

  const mustIdentify = Boolean(group && !loading && !validMemberSelected);

  const memberNameById = useMemo(() => {
    const map = new Map<string, string>();
    if (group) {
      for (const m of group.members) {
        map.set(m.id, m.name);
      }
    }
    return map;
  }, [group]);

  const balances = useMemo(() => {
    if (!group) return { memberBalances: [], transfers: [] };
    return calculateGroupBalances({
      members: group.members,
      expenses,
      settlements,
      simplifyDebts: group.simplifyDebts,
    });
  }, [group, expenses, settlements]);

  const currentMemberBalance = useMemo(() => {
    if (!currentMemberId) return 0;
    return (
      balances.memberBalances.find((b) => b.memberId === currentMemberId)
        ?.netPaise ?? 0
    );
  }, [balances.memberBalances, currentMemberId]);

  const totalGroupSpendPaise = useMemo(
    () => expenses.reduce((sum, exp) => sum + exp.amountPaise, 0),
    [expenses],
  );

  const handleSelectIdentity = (memberId: string) => {
    if (!groupSlug) return;
    saveMemberId(groupSlug, memberId);
    setCurrentMemberId(memberId);
    setIdentityPickerOpen(false);
  };

  const handleToggleSimplify = async () => {
    if (!group || !groupSlug) return;
    await setSimplifyDebts(groupSlug, !group.simplifyDebts);
  };

  const handleToggleAlerts = async () => {
    if (!groupSlug || alertsBusy) return;
    if (isIosNonStandalone()) {
      setToast(
        'Tap Share -> Add to Home Screen first to enable iPhone push notifications.',
      );
      return;
    }
    if (!currentMemberId) {
      setIdentityPickerOpen(true);
      return;
    }

    setAlertsBusy(true);
    try {
      if (alertsEnabled) {
        await disableGroupNotifications(groupSlug);
        setAlertsEnabled(false);
        setToast('Group alerts turned off');
      } else {
        await enableGroupNotifications(groupSlug, currentMemberId);
        setAlertsEnabled(true);
        setToast('Alerts enabled for this group');
      }
    } catch (err: unknown) {
      setToast(
        err instanceof Error ? err.message : 'Could not update push alerts.',
      );
    } finally {
      setAlertsBusy(false);
    }
  };

  const handleManualResync = async () => {
    if (resyncing || !isFirebaseConfigured) return;
    if (hasPendingWrites || hasActiveFirestoreWrites()) {
      setToast('Writes in progress — syncing automatically');
      return;
    }
    setResyncing(true);
    try {
      const db = getDb();
      await disableNetwork(db);
      if (hasActiveFirestoreWrites()) {
        await enableNetwork(db);
        return;
      }
      await enableNetwork(db);
      setToast('Synced with server');
    } catch {
      setToast('Offline — will sync when connected');
    } finally {
      setResyncing(false);
    }
  };

  const handleShareInvite = async () => {
    if (!group) return;
    const shareUrl = window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${group.name} — SplitLocal`,
          text: `Join our "${group.name}" expense group on SplitLocal:`,
          url: shareUrl,
        });
        return;
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setToast('Invite link copied to clipboard!');
    } catch {
      setToast(`Share link: ${shareUrl}`);
    }
  };

  const buildWhatsAppSummaryText = () => {
    if (!group) return '';
    const lines: string[] = [
      `*${group.name} — SplitLocal Summary*`,
      `Total group spend: ${formatINR(totalGroupSpendPaise)}`,
      '',
      '*Net Balances:*',
    ];

    for (const mb of balances.memberBalances) {
      const name = memberNameById.get(mb.memberId) ?? 'Member';
      if (mb.netPaise > 0) {
        lines.push(`• ${name}: gets back ${formatINR(mb.netPaise)}`);
      } else if (mb.netPaise < 0) {
        lines.push(`• ${name}: owes ${formatINR(-mb.netPaise)}`);
      } else {
        lines.push(`• ${name}: settled`);
      }
    }

    lines.push('');
    lines.push(
      group.simplifyDebts
        ? '*Smart Settlements:*'
        : '*Pairwise Settlements:*',
    );
    if (balances.transfers.length === 0) {
      lines.push('All settled up!');
    } else {
      for (const t of balances.transfers) {
        const from = memberNameById.get(t.fromId) ?? 'Member';
        const to = memberNameById.get(t.toId) ?? 'Member';
        lines.push(`• ${from} → ${to}: ${formatINR(t.amountPaise)}`);
      }
    }

    lines.push('');
    lines.push(`Open group: ${window.location.href}`);
    return lines.join('\n');
  };

  const handleShareWhatsApp = () => {
    const text = buildWhatsAppSummaryText();
    const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleCopySummary = async () => {
    try {
      await navigator.clipboard.writeText(buildWhatsAppSummaryText());
      setToast('Summary copied!');
    } catch {
      setToast('Could not copy summary');
    }
  };

  const openAddExpense = () => {
    setEditingExpense(null);
    setExpenseModalOpen(true);
  };

  const openEditExpense = (expense: Expense) => {
    setDetailExpense(null);
    setEditingExpense(expense);
    setExpenseModalOpen(true);
  };

  const openSettleModal = (target: SettleUpTarget | null) => {
    setSettleTarget(target);
    setSettleModalOpen(true);
  };

  if (loading || !authReady) {
    return (
      <AppShell hasPendingWrites={hasPendingWrites}>
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
          <div className="w-8 h-8 rounded-full border-2 border-emerald-500 border-t-transparent animate-spin mb-3" />
          <p className="text-sm font-medium text-slate-600">
            Syncing group ledger…
          </p>
        </div>
      </AppShell>
    );
  }

  if (authError || error) {
    return (
      <AppShell hasPendingWrites={hasPendingWrites}>
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
          <p className="text-sm font-semibold text-rose-600">
            {authError ?? error}
          </p>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-semibold"
          >
            Back to Home
          </button>
        </div>
      </AppShell>
    );
  }

  if (notFound || !group || !groupSlug) {
    return (
      <AppShell>
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
          <h2 className="text-lg font-bold text-slate-900">Group not found</h2>
          <p className="text-xs text-slate-500 max-w-xs">
            Check the group link or code (<span className="font-mono">{groupSlug}</span>) and try again.
          </p>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="px-4 py-2.5 rounded-xl bg-emerald-500 text-white text-sm font-semibold"
          >
            Go Home
          </button>
        </div>
      </AppShell>
    );
  }

  const currentMemberName = currentMemberId
    ? memberNameById.get(currentMemberId)
    : undefined;

  return (
    <AppShell hasPendingWrites={hasPendingWrites}>
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80 px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="p-2 -ml-1 rounded-xl text-slate-600 hover:bg-slate-100 shrink-0"
              aria-label="Back to Home"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base font-bold text-slate-900 truncate">
                {group.name}
              </h1>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setIdentityPickerOpen(true)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-2 py-0.5 rounded-full transition-colors"
                >
                  <UserCheck className="w-3 h-3" />
                  <span>{currentMemberName ? `You: ${currentMemberName}` : 'Select yourself'}</span>
                </button>
                <span className="text-[11px] text-slate-400">
                  • {group.members.length} members
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <span
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-semibold border ${
                resyncing || hasPendingWrites
                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                  : isOnline && !fromCache
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
              }`}
              title={
                resyncing || hasPendingWrites
                  ? 'Syncing with Firestore'
                  : isOnline && !fromCache
                    ? 'Live real-time sync active'
                    : 'Offline / cached data'
              }
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  resyncing || hasPendingWrites
                    ? 'bg-amber-500 animate-pulse'
                    : isOnline && !fromCache
                      ? 'bg-emerald-500'
                      : 'bg-rose-500'
                }`}
              />
              {resyncing || hasPendingWrites
                ? 'Syncing'
                : isOnline && !fromCache
                  ? 'Live'
                  : 'Offline'}
            </span>
            {isGoogleDriveConfigured && driveBackup.connected && (
              driveBackup.status === 'needs_reauth' ||
              driveBackup.status === 'error' ? (
                <button
                  type="button"
                  onClick={() => {
                    void driveBackup
                      .resumeDriveSession()
                      .then(() =>
                        setToast('Google Drive backup resumed & synced'),
                      )
                      .catch(() =>
                        setToast('Could not resume Google Drive session'),
                      );
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition-colors"
                  title="Tap to refresh Google Drive session"
                >
                  <CloudAlert className="w-3 h-3 shrink-0" />
                  <span className="whitespace-nowrap">
                    Drive paused · Tap to resume
                  </span>
                </button>
              ) : driveBackup.status === 'syncing' ? (
                <span
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200"
                  title="Backing up to Google Drive…"
                >
                  <Cloud className="w-3.5 h-3.5 animate-pulse" />
                  <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    setToast(
                      `Auto-backed up to ${driveBackup.email ?? 'Google Drive'}`,
                    )
                  }
                  className="inline-flex items-center gap-0.5 px-2 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 transition-colors"
                  title={`Backed up to ${driveBackup.email ?? 'Google Drive'}`}
                  aria-label="Google Drive auto-backup active"
                >
                  <Cloud className="w-3.5 h-3.5" />
                  <Check className="w-3 h-3" />
                </button>
              )
            )}
            <button
              type="button"
              onClick={handleToggleAlerts}
              disabled={alertsBusy}
              className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-xl text-[11px] font-semibold transition-colors ${
                alertsEnabled
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                  : 'text-slate-600 hover:text-emerald-700 hover:bg-emerald-50'
              }`}
              title={
                isIosNonStandalone()
                  ? 'Tap Share -> Add to Home Screen first to enable iPhone push notifications.'
                  : alertsEnabled
                    ? 'Alerts On (tap to disable)'
                    : 'Enable Alerts'
              }
              aria-label={alertsEnabled ? 'Alerts On' : 'Enable Alerts'}
            >
              <Bell className={`w-4 h-4 ${alertsEnabled ? 'fill-emerald-500/20' : ''}`} />
              <span className="hidden sm:inline">
                {alertsEnabled ? 'Alerts On' : 'Enable Alerts'}
              </span>
            </button>
            <button
              type="button"
              onClick={handleManualResync}
              disabled={resyncing || hasPendingWrites || hasActiveFirestoreWrites()}
              className="p-2 rounded-xl text-slate-600 hover:text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 transition-colors"
              title="Force resync"
              aria-label="Force resync"
            >
              <RefreshCw
                className={`w-4 h-4 ${resyncing ? 'animate-spin' : ''}`}
              />
            </button>
            <button
              type="button"
              onClick={handleShareInvite}
              className="p-2 rounded-xl text-slate-600 hover:text-emerald-700 hover:bg-emerald-50 transition-colors"
              title="Share Invite Link"
              aria-label="Share Invite Link"
            >
              <Share2 className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="p-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              title="Group Settings"
              aria-label="Group Settings"
            >
              <Settings className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Toast */}
      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 bg-slate-900 text-white text-xs font-medium px-4 py-2 rounded-full shadow-lg flex items-center gap-1.5">
          <Check className="w-3.5 h-3.5 text-emerald-400" />
          {toast}
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 px-4 py-4 pb-[calc(6.25rem+env(safe-area-inset-bottom))] space-y-4">
        {/* Balances Card */}
        <section className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Your Net Balance
              </div>
              <div
                className={`text-lg font-bold ${
                  currentMemberBalance > 0
                    ? 'text-emerald-600'
                    : currentMemberBalance < 0
                      ? 'text-rose-600'
                      : 'text-slate-700'
                }`}
              >
                {currentMemberBalance > 0
                  ? `You are owed ${formatINR(currentMemberBalance)}`
                  : currentMemberBalance < 0
                    ? `You owe ${formatINR(-currentMemberBalance)}`
                    : "You're all settled up"}
              </div>
            </div>

            {group.members.length >= 2 && (
              <button
                type="button"
                onClick={() =>
                  openSettleModal(
                    currentMemberId
                      ? {
                          fromId: currentMemberId,
                          toId:
                            group.members.find((m) => m.id !== currentMemberId)
                              ?.id ?? group.members[0].id,
                          amountPaise:
                            currentMemberBalance < 0
                              ? -currentMemberBalance
                              : 0,
                        }
                      : null,
                  )
                }
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors"
              >
                Settle Up
              </button>
            )}
          </div>

          {/* Smart Settlement Toggle */}
          <div className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200/70">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles
                className={`w-4 h-4 shrink-0 ${
                  group.simplifyDebts ? 'text-emerald-600' : 'text-slate-400'
                }`}
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900">
                  Smart Settlement (Simplify Debts)
                </div>
                <div className="text-[11px] text-slate-500 truncate">
                  {group.simplifyDebts
                    ? 'Minimizes total number of transfers'
                    : 'Direct pairwise debts only'}
                </div>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={group.simplifyDebts}
              onClick={handleToggleSimplify}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                group.simplifyDebts ? 'bg-emerald-500' : 'bg-slate-300'
              }`}
              aria-label="Toggle Smart Settlement"
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                  group.simplifyDebts ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Transfer List */}
          {balances.transfers.length === 0 ? (
            <div className="py-4 text-center flex flex-col items-center gap-1.5 text-slate-500">
              <CheckCircle2 className="w-6 h-6 text-emerald-500" />
              <p className="text-xs font-medium">
                Everyone in {group.name} is settled up!
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {balances.transfers.map((transfer) => {
                const fromName =
                  memberNameById.get(transfer.fromId) ?? 'Someone';
                const toName = memberNameById.get(transfer.toId) ?? 'Someone';
                const isYouOwing = transfer.fromId === currentMemberId;
                const isOwedToYou = transfer.toId === currentMemberId;

                const rowClasses = isYouOwing
                  ? 'bg-rose-50/80 border-rose-200 text-rose-900'
                  : isOwedToYou
                    ? 'bg-emerald-50/80 border-emerald-200 text-emerald-900'
                    : 'bg-slate-50 border-slate-200/80 text-slate-800';

                return (
                  <div
                    key={`${transfer.fromId}-${transfer.toId}`}
                    className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border ${rowClasses}`}
                  >
                    <div className="text-xs sm:text-sm font-medium min-w-0">
                      {isYouOwing ? (
                        <>
                          <span className="font-bold">You</span> owe{' '}
                          <span className="font-semibold">{toName}</span>{' '}
                          <span className="font-bold">
                            {formatINR(transfer.amountPaise)}
                          </span>
                        </>
                      ) : isOwedToYou ? (
                        <>
                          <span className="font-semibold">{fromName}</span> owes{' '}
                          <span className="font-bold">you</span>{' '}
                          <span className="font-bold">
                            {formatINR(transfer.amountPaise)}
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="font-semibold">{fromName}</span> owes{' '}
                          <span className="font-semibold">{toName}</span>{' '}
                          <span className="font-bold">
                            {formatINR(transfer.amountPaise)}
                          </span>
                        </>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => openSettleModal(transfer)}
                      className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        isYouOwing
                          ? 'bg-rose-600 hover:bg-rose-700 text-white'
                          : isOwedToYou
                            ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                            : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-200'
                      }`}
                    >
                      Settle Up
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Tabbed Feed */}
        <section className="space-y-3">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-200/70">
            <button
              type="button"
              onClick={() => setActiveTab('EXPENSES')}
              className={`py-2 rounded-xl text-xs font-semibold transition-colors ${
                activeTab === 'EXPENSES'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Expenses ({expenses.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('SUMMARY')}
              className={`py-2 rounded-xl text-xs font-semibold transition-colors ${
                activeTab === 'SUMMARY'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Balances Summary
            </button>
          </div>

          {activeTab === 'EXPENSES' ? (
            expenses.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center space-y-3">
                <div className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-500 mx-auto flex items-center justify-center">
                  <Receipt className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-800">
                    No expenses yet
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Tap <span className="font-semibold">+ Add Expense</span> below to split your first bill.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setImportModalOpen(true)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold transition-colors"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  Import Splitwise Excel/CSV
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {expenses.map((expense) => {
                  const payerName =
                    expense.paidById === currentMemberId
                      ? 'You'
                      : (memberNameById.get(expense.paidById) ?? 'Someone');
                  const mySplitPaise =
                    expense.splits.find((s) => s.memberId === currentMemberId)
                      ?.amountPaise ?? 0;

                  let stakeLabel = 'Not involved';
                  let stakeColor = 'text-slate-400';

                  if (currentMemberId) {
                    if (expense.paidById === currentMemberId) {
                      const lentPaise = expense.amountPaise - mySplitPaise;
                      if (lentPaise > 0) {
                        stakeLabel = `You lent ${formatINR(lentPaise)}`;
                        stakeColor = 'text-emerald-600';
                      } else {
                        stakeLabel = 'Paid for yourself';
                        stakeColor = 'text-slate-500';
                      }
                    } else if (mySplitPaise > 0) {
                      stakeLabel = `You borrowed ${formatINR(mySplitPaise)}`;
                      stakeColor = 'text-rose-600';
                    }
                  }

                  const dateLabel = new Date(expense.date).toLocaleDateString(
                    'en-IN',
                    { day: 'numeric', month: 'short' },
                  );

                  return (
                    <button
                      key={expense.id}
                      type="button"
                      onClick={() => setDetailExpense(expense)}
                      className="w-full text-left bg-white hover:bg-slate-50/80 rounded-2xl border border-slate-200/80 px-4 py-3 flex items-center justify-between gap-3 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 flex flex-col items-center justify-center shrink-0 leading-tight">
                          <span className="text-[10px] font-bold uppercase text-slate-500">
                            {dateLabel.split(' ')[1] ?? ''}
                          </span>
                          <span className="text-xs font-bold text-slate-800">
                            {dateLabel.split(' ')[0] ?? ''}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 truncate">
                            {expense.description}
                          </div>
                          <div className="text-xs text-slate-500 truncate">
                            {payerName} paid {formatINR(expense.amountPaise)}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className={`text-xs font-semibold ${stakeColor}`}>
                          {stakeLabel}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )
          ) : (
            <div className="space-y-3">
              {/* WhatsApp Share CTA */}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleShareWhatsApp}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-[#25D366] hover:bg-[#20bd5a] text-white text-xs font-semibold flex items-center justify-center gap-2 shadow-sm transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  Share Summary on WhatsApp
                </button>
                <button
                  type="button"
                  onClick={handleCopySummary}
                  className="py-2.5 px-3.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold"
                >
                  Copy
                </button>
              </div>

              {/* Per-member Breakdown */}
              <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50/80 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <span>Member</span>
                  <span>Net Balance</span>
                </div>
                {balances.memberBalances.map((mb) => {
                  const name = memberNameById.get(mb.memberId) ?? 'Member';
                  const isYou = mb.memberId === currentMemberId;
                  return (
                    <div key={mb.memberId} className="px-4 py-3 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-slate-900">
                          {name}
                          {isYou ? ' (You)' : ''}
                        </span>
                        <span
                          className={`text-sm font-bold ${
                            mb.netPaise > 0
                              ? 'text-emerald-600'
                              : mb.netPaise < 0
                                ? 'text-rose-600'
                                : 'text-slate-500'
                          }`}
                        >
                          {mb.netPaise > 0
                            ? `+${formatINR(mb.netPaise)}`
                            : formatINR(mb.netPaise)}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                        <span>Paid: {formatINR(mb.totalPaidPaise)}</span>
                        <span>Share: {formatINR(mb.totalOwedPaise)}</span>
                        {(mb.settlementsPaidPaise > 0 ||
                          mb.settlementsReceivedPaise > 0) && (
                          <span>
                            Settled: +{formatINR(mb.settlementsPaidPaise)} / -
                            {formatINR(mb.settlementsReceivedPaise)}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Recorded Settlements History */}
              {settlements.length > 0 && (
                <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Recorded Settlements ({settlements.length})
                  </div>
                  <div className="divide-y divide-slate-100">
                    {settlements.map((st) => {
                      const from = memberNameById.get(st.fromId) ?? 'Member';
                      const to = memberNameById.get(st.toId) ?? 'Member';
                      const dateText = new Date(st.date).toLocaleDateString(
                        'en-IN',
                        { day: 'numeric', month: 'short' },
                      );
                      return (
                        <div
                          key={st.id}
                          className="px-4 py-2.5 flex items-center justify-between text-xs"
                        >
                          <div className="flex items-center gap-1.5 text-slate-700 min-w-0">
                            <span className="font-semibold truncate">{from}</span>
                            <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="font-semibold truncate">{to}</span>
                            <span className="text-slate-400">• {dateText}</span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-bold text-emerald-700">
                              {formatINR(st.amountPaise)}
                            </span>
                            <button
                              type="button"
                              onClick={() => deleteSettlement(groupSlug, st.id)}
                              className="p-1 text-slate-300 hover:text-rose-500"
                              title="Delete settlement"
                              aria-label="Delete settlement"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </main>

      {/* Floating Action Button (+ Add Expense) */}
      <div className="fixed bottom-[calc(1.25rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 w-full max-w-[480px] px-4 pointer-events-none flex justify-end z-30">
        <button
          type="button"
          onClick={openAddExpense}
          className="pointer-events-auto inline-flex items-center gap-2 px-5 py-3.5 rounded-full bg-emerald-500 hover:bg-emerald-600 active:scale-[0.98] text-white font-semibold text-sm shadow-lg shadow-emerald-500/30 transition-all"
        >
          <Plus className="w-5 h-5" />
          Add Expense
        </button>
      </div>

      {/* Modals */}
      <WhoAreYouModal
        open={mustIdentify || identityPickerOpen}
        groupSlug={groupSlug}
        groupName={group.name}
        members={group.members}
        currentMemberId={currentMemberId}
        canDismiss={!mustIdentify}
        onSelectMember={handleSelectIdentity}
        onClose={() => setIdentityPickerOpen(false)}
      />

      <GroupSettingsModal
        open={settingsOpen}
        group={group}
        expenses={expenses}
        settlements={settlements}
        driveBackup={driveBackup}
        onClose={() => setSettingsOpen(false)}
        onOpenImport={() => setImportModalOpen(true)}
        onToast={(message) => setToast(message)}
      />

      <ImportSplitwiseModal
        open={importModalOpen}
        groupSlug={groupSlug}
        groupMembers={group.members}
        currentMemberId={currentMemberId}
        onClose={() => setImportModalOpen(false)}
        onImported={(message) => setToast(message)}
      />

      <ExpenseModal
        open={expenseModalOpen}
        groupSlug={groupSlug}
        groupName={group.name}
        members={group.members}
        currentMemberId={currentMemberId}
        editingExpense={editingExpense}
        onClose={() => {
          setExpenseModalOpen(false);
          setEditingExpense(null);
        }}
      />

      <ExpenseDetailModal
        expense={detailExpense}
        groupSlug={groupSlug}
        members={group.members}
        currentMemberId={currentMemberId}
        onClose={() => setDetailExpense(null)}
        onEdit={openEditExpense}
      />

      <SettleUpModal
        open={settleModalOpen}
        groupSlug={groupSlug}
        groupName={group.name}
        members={group.members}
        currentMemberId={currentMemberId}
        target={settleTarget}
        onClose={() => {
          setSettleModalOpen(false);
          setSettleTarget(null);
        }}
      />
    </AppShell>
  );
}
