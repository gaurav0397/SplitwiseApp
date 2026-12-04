import { WifiOff, CloudUpload, AlertTriangle } from 'lucide-react';
import type { ReactNode } from 'react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { isFirebaseConfigured } from '../lib/firebase';

interface AppShellProps {
  children: ReactNode;
  hasPendingWrites?: boolean;
}

export function AppShell({ children, hasPendingWrites = false }: AppShellProps) {
  const isOnline = useOnlineStatus();

  return (
    <div className="min-h-[100dvh] bg-slate-100 flex justify-center">
      <div className="w-full max-w-[480px] min-h-[100dvh] bg-slate-50 shadow-sm flex flex-col relative">
        {!isFirebaseConfigured && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 py-2.5 flex items-start gap-2.5 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">Firebase not configured.</span>{' '}
              Copy <code className="font-mono bg-amber-100 px-1 rounded">.env.example</code> to{' '}
              <code className="font-mono bg-amber-100 px-1 rounded">.env</code> and add your Firebase keys.
            </div>
          </div>
        )}

        {!isOnline && (
          <div className="bg-slate-800 text-white px-4 py-2 flex items-center justify-center gap-2 text-xs font-medium">
            <WifiOff className="w-3.5 h-3.5 text-amber-400" />
            <span>Offline mode — changes are saved locally &amp; will sync automatically</span>
          </div>
        )}

        {isOnline && hasPendingWrites && (
          <div className="bg-emerald-50 border-b border-emerald-200 text-emerald-800 px-4 py-1.5 flex items-center justify-center gap-2 text-xs font-medium">
            <CloudUpload className="w-3.5 h-3.5 animate-pulse" />
            <span>Syncing local changes…</span>
          </div>
        )}

        <div className="flex-1 flex flex-col">{children}</div>
      </div>
    </div>
  );
}
