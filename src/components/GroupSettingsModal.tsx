import { FileSpreadsheet, Plus, Settings, Trash2, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { updateGroupSettings } from '../lib/groupService';
import { createMemberId } from '../lib/slug';
import type { Expense, Group, Member, Settlement } from '../types/models';

interface GroupSettingsModalProps {
  open: boolean;
  group: Group;
  expenses: Expense[];
  settlements: Settlement[];
  onClose: () => void;
  onOpenImport?: () => void;
}

export function GroupSettingsModal({
  open,
  group,
  expenses,
  settlements,
  onClose,
  onOpenImport,
}: GroupSettingsModalProps) {
  const [name, setName] = useState(group.name);
  const [members, setMembers] = useState<Member[]>(group.members);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(group.name);
      setMembers(group.members.map((m) => ({ ...m })));
      setError(null);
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

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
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

          {onOpenImport && (
            <div className="pt-2 border-t border-slate-100">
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
        </form>
      </div>
    </div>
  );
}
