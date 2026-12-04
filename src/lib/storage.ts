import type { VisitedGroup } from '../types/models';

const VISITED_GROUPS_KEY = 'splitlocal_visited_groups';

function memberKey(groupSlug: string): string {
  return `memberId_${groupSlug}`;
}

export function getSavedMemberId(groupSlug: string): string | null {
  try {
    return localStorage.getItem(memberKey(groupSlug));
  } catch {
    return null;
  }
}

export function saveMemberId(groupSlug: string, memberId: string): void {
  try {
    localStorage.setItem(memberKey(groupSlug), memberId);
  } catch {
    // Ignore storage quota / private mode errors gracefully
  }
}

export function clearMemberId(groupSlug: string): void {
  try {
    localStorage.removeItem(memberKey(groupSlug));
  } catch {
    // Ignore
  }
}

export function getVisitedGroups(): VisitedGroup[] {
  try {
    const raw = localStorage.getItem(VISITED_GROUPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is VisitedGroup =>
          typeof item === 'object' &&
          item !== null &&
          typeof item.groupSlug === 'string' &&
          typeof item.groupName === 'string',
      )
      .sort((a, b) => (b.lastVisitedAt ?? 0) - (a.lastVisitedAt ?? 0));
  } catch {
    return [];
  }
}

export function upsertVisitedGroup(groupSlug: string, groupName: string): VisitedGroup[] {
  const existing = getVisitedGroups().filter((g) => g.groupSlug !== groupSlug);
  const updated: VisitedGroup[] = [
    { groupSlug, groupName, lastVisitedAt: Date.now() },
    ...existing,
  ];
  try {
    localStorage.setItem(VISITED_GROUPS_KEY, JSON.stringify(updated));
  } catch {
    // Ignore
  }
  return updated;
}

export function removeVisitedGroup(groupSlug: string): VisitedGroup[] {
  const updated = getVisitedGroups().filter((g) => g.groupSlug !== groupSlug);
  try {
    localStorage.setItem(VISITED_GROUPS_KEY, JSON.stringify(updated));
  } catch {
    // Ignore
  }
  return updated;
}
