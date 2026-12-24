import { describe, expect, it } from 'vitest';
import {
  buildDirectionsUrl,
  describeMovement,
  findMatchingPlace,
  formatDistance,
  formatDuration,
  formatRelativeTime,
  haversineMeters,
} from '../lib/geo';
import {
  buildInviteLink,
  generateInviteCode,
  getInviteCodeFromUrl,
  normalizeInviteCode,
} from '../lib/invite';
import { createDemoSession, deleteDemoPlace, stepDemoFriend, upsertDemoPlace } from '../lib/demo';
import type { SavedPlace } from '../types';

describe('geo helpers', () => {
  it('computes accurate Haversine distance between two coordinates', () => {
    // Berlin Brandenburg Gate -> Alexanderplatz (~2.3 km)
    const meters = haversineMeters(52.5163, 13.3777, 52.5219, 13.4132);
    expect(meters).toBeGreaterThan(2200);
    expect(meters).toBeLessThan(2700);
  });

  it('formats distances cleanly for nearby and far values', () => {
    expect(formatDistance(10)).toBe('Right here');
    expect(formatDistance(243)).toBe('240 m');
    expect(formatDistance(1850)).toBe('1.9 km');
    expect(formatDistance(12400)).toBe('12 km');
  });

  it('formats route durations cleanly', () => {
    expect(formatDuration(20)).toBe('1 min');
    expect(formatDuration(840)).toBe('14 min');
    expect(formatDuration(3600)).toBe('1 h');
    expect(formatDuration(4320)).toBe('1 h 12 min');
  });

  it('formats relative freshness timestamps', () => {
    const now = Date.parse('2026-06-01T12:00:00Z');
    expect(formatRelativeTime(null, now)).toBe('Waiting for GPS…');
    expect(formatRelativeTime('2026-06-01T11:59:50Z', now)).toBe('Live now');
    expect(formatRelativeTime('2026-06-01T11:59:20Z', now)).toBe('40s ago');
    expect(formatRelativeTime('2026-06-01T11:55:00Z', now)).toBe('5m ago');
    expect(formatRelativeTime('2026-06-01T09:00:00Z', now)).toBe('3h ago');
  });

  it('classifies movement speed and hides stale readings', () => {
    const now = Date.parse('2026-06-01T12:00:00Z');
    const fresh = '2026-06-01T11:59:30Z';
    const stale = '2026-06-01T11:50:00Z';

    expect(describeMovement(0.2, fresh, now)?.kind).toBe('stationary');
    expect(describeMovement(1.4, fresh, now)).toMatchObject({ kind: 'walking', emoji: '🚶', kmh: 5 });
    expect(describeMovement(4.5, fresh, now)).toMatchObject({ kind: 'cycling', emoji: '🚲', kmh: 16 });
    expect(describeMovement(15, fresh, now)).toMatchObject({ kind: 'driving', emoji: '🚗', kmh: 54 });
    expect(describeMovement(15, stale, now)).toBeNull();
  });

  it('matches personal and shared saved places within radius', () => {
    const { members } = createDemoSession({ displayName: 'Fabian', platform: 'android' });
    const places: SavedPlace[] = [
      {
        id: 'p1',
        circle_id: 'demo-circle',
        owner_member_id: 'demo-self',
        name: 'Zuhause',
        emoji: '🏠',
        lat: 52.52,
        lng: 13.405,
        radius_m: 120,
      },
      {
        id: 'p2',
        circle_id: 'demo-circle',
        owner_member_id: null,
        name: 'Gym',
        emoji: '🏋️',
        lat: 52.53,
        lng: 13.415,
        radius_m: 100,
      },
    ];

    expect(findMatchingPlace(52.5202, 13.4051, 'demo-self', places, members)?.label).toBe(
      '🏠 Zuhause'
    );
    expect(findMatchingPlace(52.5202, 13.4051, 'demo-friend', places, members)?.label).toBe(
      '🏠 Fabians Zuhause'
    );
    expect(findMatchingPlace(52.5301, 13.4151, 'demo-friend', places, members)?.label).toBe(
      '🏋️ Gym'
    );
    expect(findMatchingPlace(52.55, 13.45, 'demo-self', places, members)).toBeNull();
  });

  it('builds platform-appropriate directions URLs', () => {
    const iosUrl = buildDirectionsUrl(52.52, 13.405, 'Alex', 'ios');
    expect(iosUrl).toContain('maps://?daddr=52.520000,13.405000');
    expect(iosUrl).toContain('q=Alex');

    const androidUrl = buildDirectionsUrl(52.52, 13.405, 'Alex', 'android');
    expect(androidUrl).toBe('https://www.google.com/maps/dir/?api=1&destination=52.520000,13.405000');
  });
});

describe('invite helpers', () => {
  it('generates valid unambiguous NEAR-XXXX-XXXX codes', () => {
    const code = generateInviteCode();
    expect(code).toMatch(/^NEAR-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  });

  it('normalizes and extracts invite codes from URLs', () => {
    expect(normalizeInviteCode('  near-ab23-cd45 ')).toBe('NEAR-AB23-CD45');
    expect(getInviteCodeFromUrl('?code=near-ab23-cd45')).toBe('NEAR-AB23-CD45');
    expect(getInviteCodeFromUrl('?code=abc')).toBeNull();
    expect(buildInviteLink('near-ab23-cd45', 'https://user.github.io/nearus/')).toBe(
      'https://user.github.io/nearus/?code=NEAR-AB23-CD45'
    );
  });
});

describe('demo mode', () => {
  it('creates a circle with self, home place, opposite-platform friend and manages places', () => {
    const { session, members, places } = createDemoSession({
      displayName: 'Fabian',
      platform: 'android',
      homePlace: { lat: 47.5596, lng: 7.5886, label: 'Basel' },
    });
    expect(session.mode).toBe('demo');
    expect(members).toHaveLength(2);
    expect(members[0].is_self).toBe(true);
    expect(members[1].platform).toBe('ios');
    expect(places[0].name).toBe('Zuhause');

    const stepped = stepDemoFriend(members, 47.5596, 7.5886);
    expect(stepped[1].lat).not.toBeNull();
    expect(stepped[1].lng).not.toBeNull();

    const added = upsertDemoPlace({
      name: 'Uni',
      emoji: '🎓',
      lat: 47.558,
      lng: 7.584,
      personal: true,
    });
    expect(added.some((p) => p.name === 'Uni')).toBe(true);

    const uniId = added.find((p) => p.name === 'Uni')!.id;
    const afterDelete = deleteDemoPlace(uniId);
    expect(afterDelete.some((p) => p.name === 'Uni')).toBe(false);
  });
});

import {
  clearSession,
  loadActiveCircleId,
  loadSessions,
  removeStoredSession,
  upsertStoredSession,
} from '../lib/storage';
import type { Session } from '../types';

describe('multi-circle storage', () => {
  const makeStorage = () => {
    const map = new Map<string, string>();
    return {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
      clear: () => map.clear(),
    };
  };

  it('migrates legacy single session and manages multiple circles without data loss', () => {
    const mockStorage = makeStorage();
    const prev = (globalThis as { localStorage?: unknown }).localStorage;
    (globalThis as { localStorage: unknown }).localStorage = mockStorage;

    try {
      const first: Session = {
        mode: 'supabase',
        circleId: 'c1',
        circleName: 'Wir zwei',
        memberId: 'm1',
        deviceToken: 'tok1',
      };
      mockStorage.setItem('nearus.session.v1', JSON.stringify(first));

      expect(loadSessions()).toHaveLength(1);
      expect(loadActiveCircleId()).toBe('c1');

      const second: Session = {
        mode: 'supabase',
        circleId: 'c2',
        circleName: 'Familie',
        memberId: 'm2',
        deviceToken: 'tok2',
      };
      upsertStoredSession(second);

      expect(loadSessions()).toHaveLength(2);
      expect(loadActiveCircleId()).toBe('c2');

      const afterRemove = removeStoredSession('c2');
      expect(afterRemove.sessions).toHaveLength(1);
      expect(afterRemove.nextActive?.circleId).toBe('c1');
      expect(loadActiveCircleId()).toBe('c1');

      clearSession();
      expect(loadSessions()).toHaveLength(0);
    } finally {
      (globalThis as { localStorage?: unknown }).localStorage = prev;
    }
  });
});
