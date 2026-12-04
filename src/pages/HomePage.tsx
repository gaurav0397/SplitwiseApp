import {
  ArrowRight,
  Link2,
  Plus,
  ReceiptIndianRupee,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { CreateGroupModal } from '../components/CreateGroupModal';
import { useAuth } from '../hooks/useAuth';
import { extractGroupSlug } from '../lib/slug';
import { getVisitedGroups, removeVisitedGroup } from '../lib/storage';
import type { VisitedGroup } from '../types/models';

export function HomePage() {
  const navigate = useNavigate();
  useAuth();

  const [groups, setGroups] = useState<VisitedGroup[]>(() => getVisitedGroups());
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinInput, setJoinInput] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);

  const handleCreated = (groupSlug: string) => {
    setCreateOpen(false);
    setGroups(getVisitedGroups());
    navigate(`/g/${groupSlug}`);
  };

  const handleJoinSubmit = (e: FormEvent) => {
    e.preventDefault();
    const slug = extractGroupSlug(joinInput);
    if (!slug) {
      setJoinError('Enter a valid SplitLocal group link or code (e.g. goa-trip-x8k2p9).');
      return;
    }
    setJoinError(null);
    setJoinOpen(false);
    setJoinInput('');
    navigate(`/g/${slug}`);
  };

  const handleRemoveGroup = (groupSlug: string) => {
    setGroups(removeVisitedGroup(groupSlug));
  };

  return (
    <AppShell>
      <header className="bg-emerald-500 text-white px-5 pt-7 pb-6 rounded-b-3xl shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-white/20 backdrop-blur-sm flex items-center justify-center">
            <ReceiptIndianRupee className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight">SplitLocal</h1>
            <p className="text-xs text-emerald-50">
              Instant expense splitting • Zero login • UPI ready
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 mt-5">
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="py-3 px-3.5 rounded-2xl bg-white text-emerald-700 hover:bg-emerald-50 font-semibold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors"
          >
            <Plus className="w-4 h-4" />
            Create Group
          </button>
          <button
            type="button"
            onClick={() => {
              setJoinError(null);
              setJoinOpen(true);
            }}
            className="py-3 px-3.5 rounded-2xl bg-emerald-600/80 hover:bg-emerald-600 text-white border border-white/25 font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
          >
            <Link2 className="w-4 h-4" />
            Join via Link
          </button>
        </div>
      </header>

      <main className="flex-1 px-4 py-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between mb-3 px-1">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Your Groups
          </h2>
          <span className="text-xs text-slate-400">{groups.length}</span>
        </div>

        {groups.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200/80 p-7 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 mx-auto flex items-center justify-center">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                No groups on this device yet
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Create a trip, flat, or dinner group, or paste an invite link from a friend.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {groups.map((group) => (
              <div
                key={group.groupSlug}
                className="bg-white rounded-2xl border border-slate-200/80 shadow-sm flex items-center overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => navigate(`/g/${group.groupSlug}`)}
                  className="flex-1 px-4 py-3.5 text-left flex items-center justify-between hover:bg-slate-50 transition-colors min-w-0"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 text-sm truncate">
                      {group.groupName}
                    </div>
                    <div className="text-xs text-slate-400 font-mono truncate mt-0.5">
                      {group.groupSlug}
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0 ml-3" />
                </button>
                <button
                  type="button"
                  onClick={() => handleRemoveGroup(group.groupSlug)}
                  className="px-3.5 py-4 text-slate-300 hover:text-rose-500 hover:bg-rose-50/60 transition-colors border-l border-slate-100"
                  title="Remove from this device"
                  aria-label={`Remove ${group.groupName} from device`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </main>

      <CreateGroupModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={handleCreated}
      />

      {joinOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center">
          <div className="w-full max-w-[480px] bg-white rounded-t-2xl sm:rounded-2xl shadow-xl pb-[env(safe-area-inset-bottom)]">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
                  <Link2 className="w-4 h-4" />
                </div>
                <h2 className="text-base font-semibold text-slate-900">
                  Join via Group Link or Code
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setJoinOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleJoinSubmit} className="px-5 py-4 space-y-4">
              <div>
                <label
                  htmlFor="join-slug"
                  className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5"
                >
                  Invite Link or Group Code
                </label>
                <input
                  id="join-slug"
                  type="text"
                  placeholder="https://.../g/goa-trip-x8k2p9 or goa-trip-x8k2p9"
                  value={joinInput}
                  onChange={(e) => setJoinInput(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  autoFocus
                />
              </div>

              {joinError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
                  {joinError}
                </div>
              )}

              <button
                type="submit"
                disabled={!joinInput.trim()}
                className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:bg-slate-200 disabled:text-slate-400 text-white font-semibold transition-colors"
              >
                Open Group
              </button>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
