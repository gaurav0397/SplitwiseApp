import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { serializeGroupBackupJson } from '../lib/backupService';
import {
  connectGoogleDrive,
  disconnectGoogleDrive,
  DRIVE_STATE_CHANGED_EVENT,
  DriveAuthExpiredError,
  getGroupDriveFileMeta,
  getSavedDriveEmail,
  getSavedDriveToken,
  isDriveConnected,
  isDriveTokenValid,
  isGoogleDriveConfigured,
  resumeGoogleDriveToken,
  syncGroupBackupToDrive,
} from '../lib/googleDriveBackup';
import type { Expense, Group, Settlement } from '../types/models';

export type DriveBackupStatus =
  | 'disconnected'
  | 'synced'
  | 'syncing'
  | 'needs_reauth'
  | 'error';

export interface AutoDriveBackupState {
  status: DriveBackupStatus;
  connected: boolean;
  email: string | null;
  lastSyncedAt: number | null;
  errorMessage: string | null;
  connect: () => Promise<void>;
  disconnect: () => void;
  backupNow: () => Promise<void>;
  resumeDriveSession: () => Promise<void>;
}

const AUTO_BACKUP_DEBOUNCE_MS = 4000;

export function useAutoDriveBackup(params: {
  group: Group | null;
  expenses: Expense[];
  settlements: Settlement[];
  loading: boolean;
}): AutoDriveBackupState {
  const { group, expenses, settlements, loading } = params;
  const groupSlug = group?.slug;

  const [connected, setConnected] = useState<boolean>(() => isDriveConnected());
  const [email, setEmail] = useState<string | null>(() => getSavedDriveEmail());
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(() =>
    groupSlug ? (getGroupDriveFileMeta(groupSlug)?.lastSyncedAt ?? null) : null,
  );
  const [status, setStatus] = useState<DriveBackupStatus>(() => {
    if (!isDriveConnected()) return 'disconnected';
    return isDriveTokenValid(getSavedDriveToken()) ? 'synced' : 'needs_reauth';
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const syncingRef = useRef(false);
  const lastSyncedSignatureRef = useRef<string | null>(null);

  const refreshLocalState = useCallback(() => {
    const conn = isDriveConnected();
    const savedEmail = getSavedDriveEmail();
    const fileMeta = groupSlug ? getGroupDriveFileMeta(groupSlug) : null;
    const tokenValid = isDriveTokenValid(getSavedDriveToken());

    setConnected(conn);
    setEmail(savedEmail);
    setLastSyncedAt(fileMeta?.lastSyncedAt ?? null);

    if (!conn) {
      setStatus('disconnected');
      setErrorMessage(null);
    } else if (!tokenValid) {
      setStatus('needs_reauth');
    } else if (!syncingRef.current) {
      setStatus((prev) => (prev === 'error' ? 'error' : 'synced'));
    }
  }, [groupSlug]);

  useEffect(() => {
    refreshLocalState();
    const handler = () => refreshLocalState();
    window.addEventListener(DRIVE_STATE_CHANGED_EVENT, handler);
    window.addEventListener('storage', handler);
    return () => {
      window.removeEventListener(DRIVE_STATE_CHANGED_EVENT, handler);
      window.removeEventListener('storage', handler);
    };
  }, [refreshLocalState]);

  const dataSignature = useMemo(() => {
    if (!group) return null;
    return JSON.stringify({
      name: group.name,
      simplifyDebts: group.simplifyDebts,
      members: group.members,
      expenses: expenses.map((e) => ({
        id: e.id,
        description: e.description,
        amountPaise: e.amountPaise,
        paidById: e.paidById,
        splitType: e.splitType,
        splits: e.splits,
        date: e.date,
      })),
      settlements: settlements.map((s) => ({
        id: s.id,
        fromId: s.fromId,
        toId: s.toId,
        amountPaise: s.amountPaise,
        date: s.date,
      })),
    });
  }, [group, expenses, settlements]);

  const performSync = useCallback(async () => {
    if (!group || !isGoogleDriveConfigured || !isDriveConnected()) return;
    if (syncingRef.current) return;

    const token = getSavedDriveToken();
    if (!isDriveTokenValid(token)) {
      setStatus('needs_reauth');
      return;
    }

    syncingRef.current = true;
    setStatus('syncing');
    setErrorMessage(null);
    try {
      const jsonContent = serializeGroupBackupJson(group, expenses, settlements);
      const res = await syncGroupBackupToDrive({
        groupSlug: group.slug,
        jsonContent,
      });
      lastSyncedSignatureRef.current = dataSignature;
      setLastSyncedAt(res.lastSyncedAt);
      setStatus('synced');
    } catch (err: unknown) {
      if (err instanceof DriveAuthExpiredError) {
        setStatus('needs_reauth');
        setErrorMessage(null);
      } else {
        setStatus('error');
        setErrorMessage(
          err instanceof Error ? err.message : 'Google Drive backup failed.',
        );
      }
    } finally {
      syncingRef.current = false;
    }
  }, [group, expenses, settlements, dataSignature]);

  // Auto-backup debounced by 4 seconds whenever group data changes after initial load
  useEffect(() => {
    if (
      loading ||
      !group ||
      !dataSignature ||
      !isGoogleDriveConfigured ||
      !connected
    ) {
      return;
    }

    if (lastSyncedSignatureRef.current === dataSignature) {
      return;
    }

    const timer = window.setTimeout(() => {
      if (!isDriveConnected()) return;
      const token = getSavedDriveToken();
      if (!isDriveTokenValid(token)) {
        setStatus('needs_reauth');
        return;
      }
      void performSync();
    }, AUTO_BACKUP_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [loading, group, dataSignature, connected, performSync]);

  const connect = useCallback(async () => {
    if (!group) {
      throw new Error('Group not loaded yet.');
    }
    setStatus('syncing');
    setErrorMessage(null);
    try {
      const jsonContent = serializeGroupBackupJson(group, expenses, settlements);
      const { email: connectedEmail } = await connectGoogleDrive({
        groupSlug: group.slug,
        jsonContent,
      });
      lastSyncedSignatureRef.current = dataSignature;
      setConnected(true);
      setEmail(connectedEmail);
      setLastSyncedAt(
        getGroupDriveFileMeta(group.slug)?.lastSyncedAt ?? Date.now(),
      );
      setStatus('synced');
    } catch (err: unknown) {
      refreshLocalState();
      const message =
        err instanceof Error ? err.message : 'Failed to connect Google Drive.';
      setErrorMessage(message);
      throw err;
    }
  }, [group, expenses, settlements, dataSignature, refreshLocalState]);

  const disconnect = useCallback(() => {
    lastSyncedSignatureRef.current = null;
    disconnectGoogleDrive();
    setConnected(false);
    setEmail(null);
    setLastSyncedAt(null);
    setStatus('disconnected');
    setErrorMessage(null);
  }, []);

  const resumeDriveSession = useCallback(async () => {
    setStatus('syncing');
    setErrorMessage(null);
    try {
      await resumeGoogleDriveToken();
      await performSync();
    } catch (err: unknown) {
      setStatus('needs_reauth');
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Could not resume Google Drive session.',
      );
      throw err;
    }
  }, [performSync]);

  const backupNow = useCallback(async () => {
    if (!group) return;
    const token = getSavedDriveToken();
    if (!isDriveTokenValid(token)) {
      await resumeDriveSession();
      return;
    }
    await performSync();
  }, [group, performSync, resumeDriveSession]);

  return {
    status,
    connected,
    email,
    lastSyncedAt,
    errorMessage,
    connect,
    disconnect,
    backupNow,
    resumeDriveSession,
  };
}
