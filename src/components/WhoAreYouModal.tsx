import { Check, UserPlus, Users, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { addMemberToGroup } from '../lib/groupService';
import type { Member } from '../types/models';

interface WhoAreYouModalProps {
  open: boolean;
  groupSlug: string;
  groupName: string;
  members: Member[];
  currentMemberId: string | null;
  canDismiss: boolean;
  onSelectMember: (memberId: string) => void;
  onClose?: () => void;
}

export function WhoAreYouModal({
  open,
  groupSlug,
  groupName,
  members,
  currentMemberId,
  canDismiss,
  onSelectMember,
  onClose,
}: WhoAreYouModalProps) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newUpiId, setNewUpiId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleAddSelf = async (e: FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || submitting) return;

    setSubmitting(true);
    setError(null);
    try {
      const created = await addMemberToGroup(groupSlug, {
        name: newName,
        upiId: newUpiId || undefined,
      });
      setNewName('');
      setNewUpiId('');
      setShowAddForm(false);
      onSelectMember(created.id);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Could not add you to the group.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center">
      <div className="w-full max-w-[480px] bg-white rounded-t-2xl sm:rounded-2xl shadow-xl max-h-[90dvh] flex flex-col pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Who are you in this group?
              </h2>
              <p className="text-xs text-slate-500">{groupName}</p>
            </div>
          </div>
          {canDismiss && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          <p className="text-xs text-slate-500">
            Tap your name so SplitLocal can highlight what you owe or are owed. No login needed.
          </p>

          <div className="space-y-2">
            {members.map((member) => {
              const isSelected = member.id === currentMemberId;
              return (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => onSelectMember(member.id)}
                  className={`w-full flex items-center justify-between px-4 py-3 rounded-xl border text-left transition-colors ${
                    isSelected
                      ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                      : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-900'
                  }`}
                >
                  <div>
                    <div className="font-semibold text-sm">{member.name}</div>
                    {member.upiId && (
                      <div className="text-xs text-slate-500 font-mono">
                        {member.upiId}
                      </div>
                    )}
                  </div>
                  {isSelected && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                      <Check className="w-4 h-4" />
                      You
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {!showAddForm ? (
            <button
              type="button"
              onClick={() => setShowAddForm(true)}
              className="w-full mt-2 py-2.5 px-4 rounded-xl border border-dashed border-slate-300 text-sm font-medium text-slate-600 hover:border-emerald-400 hover:text-emerald-700 flex items-center justify-center gap-2 transition-colors"
            >
              <UserPlus className="w-4 h-4" />
              I&apos;m not listed — add my name
            </button>
          ) : (
            <form
              onSubmit={handleAddSelf}
              className="mt-2 p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5"
            >
              <div className="text-xs font-semibold text-slate-700">
                Join {groupName}
              </div>
              <input
                type="text"
                placeholder="Your name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                autoFocus
              />
              <input
                type="text"
                placeholder="Your UPI ID (optional, e.g. name@oksbi)"
                value={newUpiId}
                onChange={(e) => setNewUpiId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              {error && (
                <div className="text-xs text-rose-600">{error}</div>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="flex-1 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!newName.trim() || submitting}
                  className="flex-1 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold"
                >
                  {submitting ? 'Adding…' : 'Join Group'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
