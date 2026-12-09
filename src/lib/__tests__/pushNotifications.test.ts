import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  hashFcmToken,
  isIosNonStandalone,
  isPushSupported,
  sendGroupPushNotification,
} from '../pushNotifications';

describe('pushNotifications helpers', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('hashes FCM tokens deterministically into Firestore-safe IDs', async () => {
    const h1 = await hashFcmToken('fcm-token-abc-123');
    const h2 = await hashFcmToken('fcm-token-abc-123');
    const h3 = await hashFcmToken('fcm-token-xyz-999');

    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).not.toContain('/');
    expect(h1.length).toBeGreaterThan(8);
  });

  it('detects Notification and serviceWorker browser support', () => {
    vi.stubGlobal('window', { Notification: {} });
    vi.stubGlobal('Notification', {});
    vi.stubGlobal('navigator', { serviceWorker: {} });
    expect(isPushSupported()).toBe(true);

    vi.stubGlobal('window', {});
    expect(isPushSupported()).toBe(false);
  });

  it('detects iOS Safari non-standalone mode vs installed standalone PWA', () => {
    vi.stubGlobal('navigator', {
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15',
      platform: 'iPhone',
      maxTouchPoints: 5,
    });
    vi.stubGlobal('window', {
      matchMedia: () => ({ matches: false }),
    });
    expect(isIosNonStandalone()).toBe(true);

    vi.stubGlobal('window', {
      matchMedia: () => ({ matches: true }),
    });
    expect(isIosNonStandalone()).toBe(false);
  });

  it('fires non-blocking POST to /api/notify without throwing on network failure', () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('Network offline'));
    vi.stubGlobal('fetch', fetchMock);

    expect(() =>
      sendGroupPushNotification({
        groupSlug: 'goa-trip-abc',
        title: 'Goa Trip',
        body: 'Gaurav added Instamart (₹683)',
        url: '/g/goa-trip-abc',
        excludeMemberId: 'm1',
      }),
    ).not.toThrow();

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/notify',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  });
});
