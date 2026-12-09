import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildGroupDriveFileName,
  disconnectGoogleDrive,
  DriveAuthExpiredError,
  getGroupDriveFileMeta,
  getSavedDriveEmail,
  getSavedDriveToken,
  isDriveConnected,
  isDriveTokenValid,
  syncGroupBackupToDrive,
} from '../googleDriveBackup';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('googleDriveBackup', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    vi.stubGlobal('window', {
      dispatchEvent: vi.fn(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('builds deterministic single-file Drive names per group', () => {
    expect(buildGroupDriveFileName('goa-trip-x8k2p9')).toBe(
      'splitlocal-goa-trip-x8k2p9.json',
    );
  });

  it('validates token expiry with a 60s buffer', () => {
    const valid = { accessToken: 'tok', expiresAt: Date.now() + 120_000 };
    const expiring = { accessToken: 'tok', expiresAt: Date.now() + 30_000 };
    expect(isDriveTokenValid(valid)).toBe(true);
    expect(isDriveTokenValid(expiring)).toBe(false);
    expect(isDriveTokenValid(null)).toBe(false);
  });

  it('updates an existing Drive file in-place via PATCH without creating duplicates', async () => {
    localStorage.setItem('splitlocal_drive_connected', 'true');
    localStorage.setItem('splitlocal_drive_email', 'gaurav@gmail.com');
    localStorage.setItem(
      'splitlocal_drive_token',
      JSON.stringify({
        accessToken: 'valid-token',
        expiresAt: Date.now() + 300_000,
      }),
    );
    localStorage.setItem(
      'splitlocal_drive_file_goa-123',
      JSON.stringify({
        folderId: 'folder-1',
        fileId: 'file-1',
        lastSyncedAt: 1000,
      }),
    );

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'file-1',
          name: 'splitlocal-goa-123.json',
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await syncGroupBackupToDrive({
      groupSlug: 'goa-123',
      jsonContent: '{"version":1}',
    });

    expect(result.id).toBe('file-1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain(
      'https://www.googleapis.com/upload/drive/v3/files/file-1?uploadType=multipart',
    );
    expect((fetchMock.mock.calls[0][1] as RequestInit).method).toBe('PATCH');
    expect(getGroupDriveFileMeta('goa-123')?.fileId).toBe('file-1');
  });

  it('creates a new file via POST when cached fileId returns 404', async () => {
    localStorage.setItem('splitlocal_drive_connected', 'true');
    localStorage.setItem(
      'splitlocal_drive_token',
      JSON.stringify({
        accessToken: 'valid-token',
        expiresAt: Date.now() + 300_000,
      }),
    );
    localStorage.setItem(
      'splitlocal_drive_file_goa-123',
      JSON.stringify({
        folderId: 'folder-1',
        fileId: 'deleted-file',
        lastSyncedAt: 1000,
      }),
    );

    const fetchMock = vi
      .fn()
      // 1. PATCH deleted file -> 404
      .mockResolvedValueOnce(new Response('Not found', { status: 404 }))
      // 2. Search existing file in folder -> none
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ files: [] }), { status: 200 }),
      )
      // 3. POST new file -> 200
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'new-file-2',
            name: 'splitlocal-goa-123.json',
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const result = await syncGroupBackupToDrive({
      groupSlug: 'goa-123',
      jsonContent: '{"version":1}',
    });

    expect(result.id).toBe('new-file-2');
    expect((fetchMock.mock.calls[2][1] as RequestInit).method).toBe('POST');
    expect(getGroupDriveFileMeta('goa-123')?.fileId).toBe('new-file-2');
  });

  it('throws DriveAuthExpiredError on expired token or 401 and clears Drive keys on disconnect', async () => {
    localStorage.setItem('splitlocal_drive_connected', 'true');
    localStorage.setItem('splitlocal_drive_email', 'user@gmail.com');
    localStorage.setItem(
      'splitlocal_drive_token',
      JSON.stringify({
        accessToken: 'expired-token',
        expiresAt: Date.now() - 10_000,
      }),
    );
    localStorage.setItem('memberId_goa-123', 'm1');

    await expect(
      syncGroupBackupToDrive({ groupSlug: 'goa-123', jsonContent: '{}' }),
    ).rejects.toBeInstanceOf(DriveAuthExpiredError);

    disconnectGoogleDrive();

    expect(isDriveConnected()).toBe(false);
    expect(getSavedDriveEmail()).toBeNull();
    expect(getSavedDriveToken()).toBeNull();
    // Unrelated localStorage keys remain intact
    expect(localStorage.getItem('memberId_goa-123')).toBe('m1');
  });
});
