import {
  Check,
  Cloud,
  Download,
  FileSpreadsheet,
  FolderUp,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import {
  useEffect,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import { useNavigate } from 'react-router-dom';
import type { AutoDriveBackupState } from '../hooks/useAutoDriveBackup';
import {
  buildBackupFileName,
  createGroupBackupXlsx,
  parseAndValidateBackupJson,
  restoreGroupFromBackupJson,
  serializeGroupBackupJson,
  type GroupBackupV1,
} from '../lib/backupService';
import { formatINR } from '../lib/currency';
import { isGoogleDriveConfigured } from '../lib/googleDriveBackup';
import { updateGroupSettings } from '../lib/groupService';
import { createMemberId } from '../lib/slug';
import type { Expense, Group, Member, Settlement } from '../types/models';

interface GroupSettingsModalProps {
  open: boolean;
  group: Group;
  expenses: Expense[];
  settlements: Settlement[];
  driveBackup: AutoDriveBackupState;
  onClose: () => void;
  onOpenImport?: () => void;
  onToast?: (message: string) => void;
}

function formatRelativeBackupTime(timestampMs: number | null): string {
  if (!timestampMs) return 'Not backed up yet';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return 'Auto-backed up just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `Auto-backed up ${diffMin} ${diffMin === 1 ? 'min' : 'mins'} ago`;
  }
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    return `Auto-backed up ${diffHr} ${diffHr === 1 ? 'hr' : 'hrs'} ago`;
  }
  const dateText = new Date(timestampMs).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
  });
  return `Auto-backed up on ${dateText}`;
}

async function shareOrDownloadFile(file: File): Promise<'shared' | 'downloaded'> {
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({
        files: [file],
        title: file.name,
      });
      return 'shared';
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        return 'shared';
      }
      // Fall through to anchor download if share fails
    }
  }

  const url = URL.createObjectURL(file);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = file.name;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
}

export function GroupSettingsModal({
  open,
  group,
  expenses,
  settlements,
  driveBackup,
  onClose,
  onOpenImport,
  onToast,
}: GroupSettingsModalProps) {
  const navigate = useNavigate();

  const [name, setName] = useState(group.name);
  const [members, setMembers] = useState<Member[]>(group.members);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [driveBusy, setDriveBusy] = useState(false);
  const [exportingType, setExportingType] = useState<'json' | 'xlsx' | null>(
    null,
  );
  const [pendingRestore, setPendingRestore] = useState<GroupBackupV1 | null>(
    null,
  );
  const [restoreMode, setRestoreMode] = useState<'current' | 'new'>('current');
  const [restoring, setRestoring] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(group.name);
      setMembers(group.members.map((m) => ({ ...m })));
      setError(null);
      setBackupError(null);
      setPendingRestore(null);
      setRestoreMode('current');
      setDriveBusy(false);
      setExportingType(null);
      setRestoring(false);
    }
  }, [open, group]);

  if (!open) return null;

  const referencedIds = new Set<string>();
  for (const exp of expenses) {
    referencedIds.add(exp.paidById);
    for (const s of exp.splits) referencedIds.add(s.memberId);
  }
  for (const st of settlements) {
    referencedIds.add(st.fromId);
    referencedIds.add(st.toId);
  }

  const handleMemberChange = (
    id: string,
    field: 'name' | 'upiId',
    value: string,
  ) => {
    setMembers((prev) =>
      prev.map((m) => (m.id === id ? { ...m, [field]: value } : m)),
    );
  };

  const handleAddMember = () => {
    setMembers((prev) => [
      ...prev,
      { id: createMemberId(), name: '', upiId: '' },
    ]);
  };

  const handleRemoveMember = (id: string) => {
    if (referencedIds.has(id) || members.length <= 1) return;
    setMembers((prev) => prev.filter((m) => m.id !== id));
  };

  const validMembers = members.filter((m) => m.name.trim().length > 0);
  const canSave = name.trim().length > 0 && validMembers.length >= 1 && !saving;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSave) return;

    setSaving(true);
    setError(null);
    try {
      await updateGroupSettings(group.slug, {
        name,
        members: validMembers,
      });
      onClose();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Failed to save group settings.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConnectDrive = async () => {
    if (driveBusy || !isGoogleDriveConfigured) return;
    setDriveBusy(true);
    setBackupError(null);
    try {
      await driveBackup.connect();
      onToast?.(`Connected Google Drive & backed up ${group.name}`);
    } catch (err: unknown) {
      setBackupError(
        err instanceof Error
          ? err.message
          : 'Failed to connect Google Drive.',
      );
    } finally {
      setDriveBusy(false);
    }
  };

  const handleBackupNow = async () => {
    if (driveBusy || !isGoogleDriveConfigured) return;
    setDriveBusy(true);
    setBackupError(null);
    try {
      await driveBackup.backupNow();
      onToast?.(`Backed up splitlocal-${group.slug}.json to Google Drive`);
    } catch (err: unknown) {
      setBackupError(
        err instanceof Error
          ? err.message
          : 'Failed to back up to Google Drive.',
      );
    } finally {
      setDriveBusy(false);
    }
  };

  const handleDisconnectDrive = () => {
    driveBackup.disconnect();
    setBackupError(null);
    onToast?.('Disconnected Google Drive');
  };

  const handleShareOrDownloadJson = async () => {
    if (exportingType) return;
    setExportingType('json');
    setBackupError(null);
    try {
      const fileName = buildBackupFileName(group.slug, 'json');
      const jsonContent = serializeGroupBackupJson(group, expenses, settlements);
      const file = new File([jsonContent], fileName, {
        type: 'application/json',
      });
      const action = await shareOrDownloadFile(file);
      if (action === 'downloaded') {
        onToast?.(`Downloaded ${fileName}`);
      }
    } catch (err: unknown) {
      setBackupError(
        err instanceof Error ? err.message : 'Failed to export JSON backup.',
      );
    } finally {
      setExportingType(null);
    }
  };

  const handleExportXlsx = async () => {
    if (exportingType) return;
    setExportingType('xlsx');
    setBackupError(null);
    try {
      const fileName = buildBackupFileName(group.slug, 'xlsx');
      const bytes = createGroupBackupXlsx(group, expenses, settlements);
      const blobPart = new Uint8Array(bytes).buffer;
      const file = new File([blobPart], fileName, {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const action = await shareOrDownloadFile(file);
      if (action === 'downloaded') {
        onToast?.(`Downloaded ${fileName}`);
      }
    } catch (err: unknown) {
      setBackupError(
        err instanceof Error ? err.message : 'Failed to export Excel ledger.',
      );
    } finally {
      setExportingType(null);
    }
  };

  const handleBackupFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupError(null);
    try {
      const rawText = await file.text();
      const validated = parseAndValidateBackupJson(rawText);
      setPendingRestore(validated);
    } catch (err: unknown) {
      setPendingRestore(null);
      setBackupError(
        err instanceof Error ? err.message : 'Invalid backup file.',
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore || restoring) return;
    setRestoring(true);
    setBackupError(null);
    try {
      const summary = await restoreGroupFromBackupJson({
        backup: pendingRestore,
        targetGroupSlug: group.slug,
        createNewGroup: restoreMode === 'new',
      });

      setPendingRestore(null);
      onClose();
      onToast?.(
        `Restored ${summary.restoredExpenses} expenses and ${summary.restoredSettlements} settlements`,
      );
      if (summary.createdNewGroup) {
        navigate(`/g/${summary.groupSlug}`);
      }
    } catch (err: unknown) {
      setBackupError(
        err instanceof Error ? err.message : 'Failed to restore backup.',
      );
    } finally {
      setRestoring(false);
    }
  };

  const pendingTotalPaise = pendingRestore
    ? pendingRestore.expenses.reduce((s, e) => s + e.amountPaise, 0)
    : 0;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center">
      <div className="w-full max-w-[480px] bg-white rounded-t-2xl sm:rounded-2xl shadow-xl max-h-[92dvh] flex flex-col pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center">
              <Settings className="w-4 h-4" />
            </div>
            <h2 className="text-base font-semibold text-slate-900">
              Group Settings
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

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label
                htmlFor="settings-group-name"
                className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5"
              >
                Group Name
              </label>
              <input
                id="settings-group-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Members &amp; UPI IDs
                </span>
                <button
                  type="button"
                  onClick={handleAddMember}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 hover:text-emerald-700"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Member
                </button>
              </div>

              <div className="space-y-2.5">
                {members.map((member) => {
                  const isUsed = referencedIds.has(member.id);
                  return (
                    <div
                      key={member.id}
                      className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          placeholder="Member name"
                          value={member.name}
                          onChange={(e) =>
                            handleMemberChange(member.id, 'name', e.target.value)
                          }
                          className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                        {!isUsed && members.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveMember(member.id)}
                            className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                            title="Remove member"
                            aria-label={`Remove ${member.name}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        placeholder="UPI ID (e.g. name@okicici)"
                        value={member.upiId ?? ''}
                        onChange={(e) =>
                          handleMemberChange(member.id, 'upiId', e.target.value)
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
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

            <button
              type="submit"
              disabled={!canSave}
              className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:bg-slate-200 disabled:text-slate-400 text-white font-semibold transition-colors"
            >
              {saving ? 'Saving…' : 'Save Changes'}
            </button>
          </form>

          {/* Import from Splitwise */}
          {onOpenImport && (
            <div className="pt-4 border-t border-slate-100 space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Migrate Data
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenImport();
                }}
                className="w-full py-2.5 px-4 rounded-xl border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-50 text-emerald-800 text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <FileSpreadsheet className="w-4 h-4" />
                Import Splitwise Excel/CSV
              </button>
            </div>
          )}

          {/* Backup & Restore */}
          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Backup &amp; Restore
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Back up locally, share to Files/Drive, or restore a previous group snapshot.
              </p>
            </div>

            {/* Google Drive Auto-Backup Card */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/90 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-emerald-600 shrink-0">
                    <Cloud className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-slate-900">
                      Google Drive Auto-Backup
                    </div>
                    {!isGoogleDriveConfigured ? (
                      <div className="text-[11px] text-slate-500">
                        Add <code className="font-mono bg-slate-200/70 px-1 rounded">VITE_GOOGLE_CLIENT_ID</code> in <code className="font-mono bg-slate-200/70 px-1 rounded">.env</code> to enable
                      </div>
                    ) : driveBackup.connected ? (
                      <div className="text-[11px] text-slate-600">
                        {driveBackup.email ?? 'Connected'}
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-500">
                        Auto-backs up your groups to your personal Google Drive whenever expenses change.
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {!isGoogleDriveConfigured ? (
                <button
                  type="button"
                  disabled
                  className="w-full py-2.5 px-4 rounded-xl bg-slate-200 text-slate-400 text-xs font-semibold flex items-center justify-center gap-2 cursor-not-allowed"
                >
                  <Cloud className="w-4 h-4" />
                  Connect Google Drive
                </button>
              ) : !driveBackup.connected ? (
                <button
                  type="button"
                  onClick={handleConnectDrive}
                  disabled={driveBusy}
                  className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  <Cloud className="w-4 h-4" />
                  {driveBusy ? 'Connecting…' : 'Connect Google Drive'}
                </button>
              ) : (
                <div className="space-y-2.5 pt-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span
                      className={`inline-flex items-center gap-1 font-medium ${
                        driveBackup.status === 'needs_reauth'
                          ? 'text-amber-700'
                          : driveBackup.status === 'syncing'
                            ? 'text-emerald-700'
                            : 'text-emerald-700'
                      }`}
                    >
                      {driveBackup.status === 'syncing' ? (
                        <>
                          <RefreshCw className="w-3 h-3 animate-spin" />
                          Syncing to SplitLocal Backups…
                        </>
                      ) : driveBackup.status === 'needs_reauth' ? (
                        <>Session paused — tap Backup Now to resume</>
                      ) : (
                        <>
                          <Check className="w-3 h-3" />
                          {formatRelativeBackupTime(driveBackup.lastSyncedAt)}
                        </>
                      )}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleBackupNow}
                      disabled={driveBusy || driveBackup.status === 'syncing'}
                      className="flex-1 py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${
                          driveBusy || driveBackup.status === 'syncing'
                            ? 'animate-spin'
                            : ''
                        }`}
                      />
                      {driveBackup.status === 'needs_reauth'
                        ? 'Resume & Backup'
                        : 'Backup Now'}
                    </button>
                    <button
                      type="button"
                      onClick={handleDisconnectDrive}
                      disabled={driveBusy}
                      className="px-3 py-2 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 transition-colors"
                    >
                      Disconnect
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleShareOrDownloadJson}
                  disabled={exportingType !== null}
                  className="py-2.5 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Download className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    {exportingType === 'json'
                      ? 'Exporting…'
                      : 'Backup (.json)'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleExportXlsx}
                  disabled={exportingType !== null}
                  className="py-2.5 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    {exportingType === 'xlsx'
                      ? 'Exporting…'
                      : 'Export (.xlsx)'}
                  </span>
                </button>
              </div>

              <label className="w-full py-2.5 px-4 rounded-xl border border-dashed border-slate-300 hover:border-emerald-400 bg-slate-50 hover:bg-emerald-50/40 text-slate-700 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors">
                <FolderUp className="w-4 h-4 text-slate-500" />
                <span>Restore from Backup (.json)</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={handleBackupFileSelected}
                  disabled={restoring}
                  className="hidden"
                />
              </label>
            </div>

            {pendingRestore && (
              <div className="p-3.5 rounded-xl bg-amber-50/80 border border-amber-200 space-y-3">
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-amber-950">
                    Ready to restore “{pendingRestore.group.name}”
                  </div>
                  <div className="text-[11px] text-amber-800">
                    {pendingRestore.expenses.length}{' '}
                    {pendingRestore.expenses.length === 1
                      ? 'expense'
                      : 'expenses'}{' '}
                    ({formatINR(pendingTotalPaise)}),{' '}
                    {pendingRestore.settlements.length}{' '}
                    {pendingRestore.settlements.length === 1
                      ? 'settlement'
                      : 'settlements'}
                    , {pendingRestore.group.members.length} members
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setRestoreMode('current')}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold border transition-colors ${
                      restoreMode === 'current'
                        ? 'bg-white border-amber-400 text-amber-950 shadow-sm'
                        : 'border-transparent text-amber-800 hover:bg-amber-100/60'
                    }`}
                  >
                    Into this group
                  </button>
                  <button
                    type="button"
                    onClick={() => setRestoreMode('new')}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold border transition-colors ${
                      restoreMode === 'new'
                        ? 'bg-white border-amber-400 text-amber-950 shadow-sm'
                        : 'border-transparent text-amber-800 hover:bg-amber-100/60'
                    }`}
                  >
                    Create new group
                  </button>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingRestore(null)}
                    disabled={restoring}
                    className="flex-1 py-2 rounded-lg border border-amber-200 bg-white text-xs font-semibold text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmRestore}
                    disabled={restoring}
                    className="flex-1 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    {restoring ? 'Restoring…' : 'Confirm Restore'}
                  </button>
                </div>
              </div>
            )}

            {(backupError || driveBackup.errorMessage) && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
                {backupError ?? driveBackup.errorMessage}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
