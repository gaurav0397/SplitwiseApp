const SLUG_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

function randomChars(length: number): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += SLUG_ALPHABET[bytes[i] % SLUG_ALPHABET.length];
  }
  return out;
}

export function createGroupSlug(groupName: string): string {
  const base = groupName
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);

  const prefix = base || 'group';
  return `${prefix}-${randomChars(6)}`;
}

export function createMemberId(): string {
  return `m_${randomChars(8)}`;
}

/**
 * Extract a groupSlug from a pasted invite URL, path (/g/goa-trip-x8k2p9), or raw code.
 */
export function extractGroupSlug(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const url = new URL(trimmed);
      const match = /\/g\/([a-zA-Z0-9_-]+)/.exec(url.pathname);
      return match ? match[1] : null;
    }
  } catch {
    // Fall through to path/slug parsing
  }

  const pathMatch = /(?:^|\/)g\/([a-zA-Z0-9_-]+)/.exec(trimmed);
  if (pathMatch) {
    return pathMatch[1];
  }

  if (/^[a-zA-Z0-9_-]{3,80}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}
