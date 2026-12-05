const GOOGLE_CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '').trim();
const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';
const DRIVE_SCOPES =
  'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email';
const BACKUP_FOLDER_NAME = 'SplitLocal Backups';

const KEY_CONNECTED = 'splitlocal_drive_connected';
const KEY_EMAIL = 'splitlocal_drive_email';
const KEY_TOKEN = 'splitlocal_drive_token';
const KEY_FOLDER_ID = 'splitlocal_drive_folder_id';
const KEY_FILE_PREFIX = 'splitlocal_drive_file_';
export const DRIVE_STATE_CHANGED_EVENT = 'splitlocal-drive-state-changed';

export const isGoogleDriveConfigured = Boolean(GOOGLE_CLIENT_ID);

export class DriveAuthExpiredError extends Error {
  constructor(message = 'Google Drive session expired. Tap to resume.') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

export interface DriveTokenInfo {
  accessToken: string;
  expiresAt: number;
}

export interface DriveGroupFileMeta {
  folderId: string;
  fileId: string;
  lastSyncedAt: number;
}

export interface GoogleDriveUploadResult {
  id: string;
  name: string;
  webViewLink?: string;
  lastSyncedAt: number;
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface TokenClient {
  requestAccessToken: (overrideConfig?: {
    prompt?: string;
    hint?: string;
  }) => void;
}

interface GoogleAccountsOAuth2 {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    hint?: string;
    callback: (response: TokenResponse) => void;
    error_callback?: (error: { type?: string; message?: string }) => void;
  }) => TokenClient;
  revoke?: (token: string, done?: () => void) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: GoogleAccountsOAuth2;
      };
    };
  }
}

function fileMetaKey(groupSlug: string): string {
  return `${KEY_FILE_PREFIX}${groupSlug}`;
}

function notifyDriveStateChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(DRIVE_STATE_CHANGED_EVENT));
  }
}

export function isDriveConnected(): boolean {
  try {
    return localStorage.getItem(KEY_CONNECTED) === 'true';
  } catch {
    return false;
  }
}

export function getSavedDriveEmail(): string | null {
  try {
    return localStorage.getItem(KEY_EMAIL);
  } catch {
    return null;
  }
}

export function getSavedDriveToken(): DriveTokenInfo | null {
  try {
    const raw = localStorage.getItem(KEY_TOKEN);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DriveTokenInfo>;
    if (
      typeof parsed.accessToken === 'string' &&
      parsed.accessToken &&
      typeof parsed.expiresAt === 'number'
    ) {
      return {
        accessToken: parsed.accessToken,
        expiresAt: parsed.expiresAt,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function isDriveTokenValid(token: DriveTokenInfo | null): boolean {
  if (!token) return false;
  return Date.now() < token.expiresAt - 60_000;
}

export function getGroupDriveFileMeta(
  groupSlug: string,
): DriveGroupFileMeta | null {
  try {
    const raw = localStorage.getItem(fileMetaKey(groupSlug));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DriveGroupFileMeta>;
    if (
      typeof parsed.folderId === 'string' &&
      typeof parsed.fileId === 'string' &&
      typeof parsed.lastSyncedAt === 'number'
    ) {
      return {
        folderId: parsed.folderId,
        fileId: parsed.fileId,
        lastSyncedAt: parsed.lastSyncedAt,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function saveGroupDriveFileMeta(
  groupSlug: string,
  meta: DriveGroupFileMeta,
): void {
  try {
    localStorage.setItem(KEY_FOLDER_ID, meta.folderId);
    localStorage.setItem(fileMetaKey(groupSlug), JSON.stringify(meta));
    notifyDriveStateChanged();
  } catch {
    // Ignore storage errors
  }
}

function clearSavedToken(): void {
  try {
    localStorage.removeItem(KEY_TOKEN);
    notifyDriveStateChanged();
  } catch {
    // Ignore
  }
}

export function buildGroupDriveFileName(groupSlug: string): string {
  const safeSlug = groupSlug.replace(/[^a-zA-Z0-9_-]/g, '-') || 'group';
  return `splitlocal-${safeSlug}.json`;
}

let gisLoadPromise: Promise<void> | null = null;

function loadGoogleIdentityServices(): Promise<void> {
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gisLoadPromise) {
    return gisLoadPromise;
  }

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${GIS_SCRIPT_SRC}"]`,
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          gisLoadPromise = null;
          reject(new Error('Failed to load Google Sign-In script.'));
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Failed to load Google Identity Services.'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

async function requestDriveToken(options?: {
  prompt?: string;
  hint?: string;
}): Promise<DriveTokenInfo> {
  if (!isGoogleDriveConfigured) {
    throw new Error('VITE_GOOGLE_CLIENT_ID is not configured.');
  }

  await loadGoogleIdentityServices();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google OAuth2 client failed to initialize.');
  }

  return new Promise<DriveTokenInfo>((resolve, reject) => {
    const tokenClient = oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: DRIVE_SCOPES,
      hint: options?.hint,
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(
            new Error(
              response.error_description ||
                response.error ||
                'Google authorization did not return an access token.',
            ),
          );
          return;
        }
        const expiresInSec =
          typeof response.expires_in === 'number' && response.expires_in > 0
            ? response.expires_in
            : 3600;
        const tokenInfo: DriveTokenInfo = {
          accessToken: response.access_token,
          expiresAt: Date.now() + expiresInSec * 1000,
        };
        resolve(tokenInfo);
      },
      error_callback: (err) => {
        reject(
          new Error(
            err.message ||
              err.type ||
              'Google sign-in popup was closed or blocked.',
          ),
        );
      },
    });

    tokenClient.requestAccessToken({
      prompt: options?.prompt ?? '',
      hint: options?.hint,
    });
  });
}

async function fetchUserEmail(accessToken: string): Promise<string> {
  const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!res.ok) {
    throw new Error(`Could not fetch Google account email (${res.status}).`);
  }
  const data = (await res.json()) as { email?: string };
  if (!data.email) {
    throw new Error('Google account email was not returned.');
  }
  return data.email;
}

/**
 * Connect the user's personal Google Drive account once on this device,
 * save connection state + email + token in localStorage, and optionally run an initial backup.
 */
export async function connectGoogleDrive(initialBackup?: {
  groupSlug: string;
  jsonContent: string;
}): Promise<{ email: string }> {
  const savedEmail = getSavedDriveEmail() ?? undefined;
  const tokenInfo = await requestDriveToken({
    prompt: savedEmail ? '' : 'consent',
    hint: savedEmail,
  });

  const email = await fetchUserEmail(tokenInfo.accessToken);

  try {
    localStorage.setItem(KEY_CONNECTED, 'true');
    localStorage.setItem(KEY_EMAIL, email);
    localStorage.setItem(KEY_TOKEN, JSON.stringify(tokenInfo));
  } catch {
    // Ignore storage errors
  }

  if (initialBackup) {
    await syncGroupBackupToDrive(initialBackup);
  }

  notifyDriveStateChanged();
  return { email };
}

/**
 * Refresh the 1-hour OAuth token on explicit user tap (never unsolicited).
 */
export async function resumeGoogleDriveToken(): Promise<DriveTokenInfo> {
  const savedEmail = getSavedDriveEmail() ?? undefined;
  const tokenInfo = await requestDriveToken({
    prompt: '',
    hint: savedEmail,
  });

  try {
    localStorage.setItem(KEY_CONNECTED, 'true');
    localStorage.setItem(KEY_TOKEN, JSON.stringify(tokenInfo));
    if (!savedEmail) {
      const email = await fetchUserEmail(tokenInfo.accessToken);
      localStorage.setItem(KEY_EMAIL, email);
    }
  } catch {
    // Ignore
  }

  notifyDriveStateChanged();
  return tokenInfo;
}

/**
 * Revoke token if present and clear all splitlocal_drive_* keys from localStorage.
 */
export function disconnectGoogleDrive(): void {
  const token = getSavedDriveToken();
  if (token?.accessToken && window.google?.accounts?.oauth2?.revoke) {
    try {
      window.google.accounts.oauth2.revoke(token.accessToken, () => {});
    } catch {
      // Ignore revoke errors
    }
  }

  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith('splitlocal_drive_')) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore
  }

  notifyDriveStateChanged();
}

async function findOrCreateBackupFolder(accessToken: string): Promise<string> {
  const query = `name='${BACKUP_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
    query,
  )}&fields=files(id,name)&spaces=drive`;

  const searchRes = await fetch(searchUrl, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (searchRes.status === 401) {
    clearSavedToken();
    throw new DriveAuthExpiredError();
  }
  if (!searchRes.ok) {
    throw new Error(`Google Drive search failed (${searchRes.status}).`);
  }

  const searchJson = (await searchRes.json()) as {
    files?: Array<{ id: string; name: string }>;
  };
  if (searchJson.files && searchJson.files.length > 0) {
    const folderId = searchJson.files[0].id;
    try {
      localStorage.setItem(KEY_FOLDER_ID, folderId);
    } catch {
      // Ignore
    }
    return folderId;
  }

  const createRes = await fetch('https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: BACKUP_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });

  if (createRes.status === 401) {
    clearSavedToken();
    throw new DriveAuthExpiredError();
  }
  if (!createRes.ok) {
    throw new Error(
      `Failed to create "${BACKUP_FOLDER_NAME}" folder (${createRes.status}).`,
    );
  }

  const created = (await createRes.json()) as { id: string };
  try {
    localStorage.setItem(KEY_FOLDER_ID, created.id);
  } catch {
    // Ignore
  }
  return created.id;
}

async function findExistingFileInFolder(
  accessToken: string,
  folderId: string,
  fileName: string,
): Promise<string | null> {
  const query = `name='${fileName}' and '${folderId}' in parents and trashed=false`;
  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
    query,
  )}&fields=files(id,name)&spaces=drive`;

  const res = await fetch(searchUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 401) {
    clearSavedToken();
    throw new DriveAuthExpiredError();
  }
  if (!res.ok) return null;

  const json = (await res.json()) as { files?: Array<{ id: string }> };
  return json.files?.[0]?.id ?? null;
}

function buildMultipartBody(
  metadataObj: Record<string, unknown>,
  jsonContent: string,
): { body: string; boundary: string } {
  const boundary = `splitlocal_boundary_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2, 8)}`;

  const metadata = JSON.stringify(metadataObj);
  const body =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${jsonContent}\r\n` +
    `--${boundary}--`;

  return { body, boundary };
}

async function uploadMultipartFile(params: {
  accessToken: string;
  method: 'POST' | 'PATCH';
  fileId?: string;
  metadata: Record<string, unknown>;
  jsonContent: string;
}): Promise<Response> {
  const { body, boundary } = buildMultipartBody(
    params.metadata,
    params.jsonContent,
  );
  const url =
    params.method === 'PATCH' && params.fileId
      ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
          params.fileId,
        )}?uploadType=multipart&fields=id,name,webViewLink`
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink';

  return fetch(url, {
    method: params.method,
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });
}

/**
 * Upsert a single clean backup file (`splitlocal-{groupSlug}.json`) in the user's
 * "SplitLocal Backups" Google Drive folder. Updates in-place via PATCH if fileId
 * exists; falls back to POST if the file was deleted (404).
 */
export async function syncGroupBackupToDrive(params: {
  groupSlug: string;
  jsonContent: string;
}): Promise<GoogleDriveUploadResult> {
  const token = getSavedDriveToken();
  if (!isDriveTokenValid(token) || !token) {
    throw new DriveAuthExpiredError();
  }

  const accessToken = token.accessToken;
  const fileName = buildGroupDriveFileName(params.groupSlug);
  const existingMeta = getGroupDriveFileMeta(params.groupSlug);

  let folderId =
    existingMeta?.folderId ?? localStorage.getItem(KEY_FOLDER_ID) ?? '';
  if (!folderId) {
    folderId = await findOrCreateBackupFolder(accessToken);
  }

  // Try updating existing file in-place via PATCH
  if (existingMeta?.fileId) {
    const patchRes = await uploadMultipartFile({
      accessToken,
      method: 'PATCH',
      fileId: existingMeta.fileId,
      metadata: {
        name: fileName,
        mimeType: 'application/json',
      },
      jsonContent: params.jsonContent,
    });

    if (patchRes.status === 401) {
      clearSavedToken();
      throw new DriveAuthExpiredError();
    }

    if (patchRes.ok) {
      const uploaded = (await patchRes.json()) as {
        id: string;
        name: string;
        webViewLink?: string;
      };
      const lastSyncedAt = Date.now();
      saveGroupDriveFileMeta(params.groupSlug, {
        folderId,
        fileId: uploaded.id,
        lastSyncedAt,
      });
      return { ...uploaded, lastSyncedAt };
    }

    if (patchRes.status !== 404) {
      const errText = await patchRes.text().catch(() => '');
      throw new Error(
        `Google Drive update failed (${patchRes.status}): ${errText || 'Unknown error'}`,
      );
    }
    // 404 means the file was deleted in Drive — fall through to search/POST
  }

  // Check if file already exists in folder before creating to prevent duplicates
  const existingInFolderId = await findExistingFileInFolder(
    accessToken,
    folderId,
    fileName,
  );

  if (existingInFolderId) {
    const patchExistingRes = await uploadMultipartFile({
      accessToken,
      method: 'PATCH',
      fileId: existingInFolderId,
      metadata: { name: fileName, mimeType: 'application/json' },
      jsonContent: params.jsonContent,
    });
    if (patchExistingRes.status === 401) {
      clearSavedToken();
      throw new DriveAuthExpiredError();
    }
    if (patchExistingRes.ok) {
      const uploaded = (await patchExistingRes.json()) as {
        id: string;
        name: string;
        webViewLink?: string;
      };
      const lastSyncedAt = Date.now();
      saveGroupDriveFileMeta(params.groupSlug, {
        folderId,
        fileId: uploaded.id,
        lastSyncedAt,
      });
      return { ...uploaded, lastSyncedAt };
    }
  }

  // Create new file via POST
  let postRes = await uploadMultipartFile({
    accessToken,
    method: 'POST',
    metadata: {
      name: fileName,
      parents: [folderId],
      mimeType: 'application/json',
    },
    jsonContent: params.jsonContent,
  });

  if (postRes.status === 404) {
    // Cached folder was deleted; recreate folder and retry POST once
    folderId = await findOrCreateBackupFolder(accessToken);
    postRes = await uploadMultipartFile({
      accessToken,
      method: 'POST',
      metadata: {
        name: fileName,
        parents: [folderId],
        mimeType: 'application/json',
      },
      jsonContent: params.jsonContent,
    });
  }

  if (postRes.status === 401) {
    clearSavedToken();
    throw new DriveAuthExpiredError();
  }

  if (!postRes.ok) {
    const errText = await postRes.text().catch(() => '');
    throw new Error(
      `Google Drive upload failed (${postRes.status}): ${errText || 'Unknown error'}`,
    );
  }

  const uploaded = (await postRes.json()) as {
    id: string;
    name: string;
    webViewLink?: string;
  };
  const lastSyncedAt = Date.now();
  saveGroupDriveFileMeta(params.groupSlug, {
    folderId,
    fileId: uploaded.id,
    lastSyncedAt,
  });

  return { ...uploaded, lastSyncedAt };
}
