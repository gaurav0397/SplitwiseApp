import { Plus, Trash2, Users, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { createGroup } from '../lib/groupService';
import { upsertVisitedGroup } from '../lib/storage';

interface MemberDraft {
  key: string;
  name: string;
  upiId: string;
}

interface CreateGroupModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (groupSlug: string) => void;
}

function makeDraft(index: number): MemberDraft {
  return {
    key: `${Date.now()}_${index}_${Math.random().toString(36).slice(2, 6)}`,
    name: '',
    upiId: '',
  };
}

export function CreateGroupModal({
  open,
  onClose,
  onCreated,
}: CreateGroupModalProps) {
  const [groupName, setGroupName] = useState('');
  const [members, setMembers] = useState<MemberDraft[]>([
    makeDraft(0),
    makeDraft(1),
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const validMembers = members.filter((m) => m.name.trim().length > 0);
  const canSubmit = groupName.trim().length > 0 && validMembers.length >= 2 && !submitting;

  const handleAddRow = () => {
    setMembers((prev) => [...prev, makeDraft(prev.length)]);
  };

  const handleRemoveRow = (key: string) => {
    if (members.length <= 2) return;
    setMembers((prev) => prev.filter((m) => m.key !== key));
  };

  const handleMemberChange = (
    key: string,
    field: 'name' | 'upiId',
    value: string,
  ) => {
    setMembers((prev) =>
      prev.map((m) => (m.key === key ? { ...m, [field]: value } : m)),
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setError(null);
    try {
      const slug = await createGroup({
        name: groupName,
        members: validMembers.map((m) => ({
          name: m.name,
          upiId: m.upiId || undefined,
        })),
      });
      upsertVisitedGroup(slug, groupName.trim());
      setGroupName('');
      setMembers([makeDraft(0), makeDraft(1)]);
      onCreated(slug);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Failed to create group. Try again.',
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
              <Users className="w-4 h-4" />
            </div>
            <h2 className="text-base font-semibold text-slate-900">
              Create New Group
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          <div>
            <label
              htmlFor="group-name"
              className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5"
            >
              Group Name
            </label>
            <input
              id="group-name"
              type="text"
              placeholder="e.g., Goa Trip 2026"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
              autoFocus
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Members (min. 2)
              </span>
              <button
                type="button"
                onClick={handleAddRow}
                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 hover:text-emerald-700"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Friend
              </button>
            </div>

            <div className="space-y-2.5">
              {members.map((member, index) => (
                <div
                  key={member.key}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder={`Friend ${index + 1} name`}
                      value={member.name}
                      onChange={(e) =>
                        handleMemberChange(member.key, 'name', e.target.value)
                      }
                      className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    {members.length > 2 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveRow(member.key)}
                        className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                        aria-label="Remove member"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    placeholder="UPI ID (optional, e.g. amit@okicici)"
                    value={member.upiId}
                    onChange={(e) =>
                      handleMemberChange(member.key, 'upiId', e.target.value)
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              ))}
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
              {submitting ? 'Creating Group…' : 'Create Group & Open'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
