import { describe, expect, it } from 'vitest';
import {
  buildDirectionsUrl,
  formatDistance,
  formatRelativeTime,
  haversineMeters,
} from '../lib/geo';
import {
  buildInviteLink,
  generateInviteCode,
  getInviteCodeFromUrl,
  normalizeInviteCode,
} from '../lib/invite';
import { createDemoSession, stepDemoFriend } from '../lib/demo';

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

  it('formats relative freshness timestamps', () => {
    const now = Date.parse('2026-06-01T12:00:00Z');
    expect(formatRelativeTime(null, now)).toBe('Waiting for GPS…');
    expect(formatRelativeTime('2026-06-01T11:59:50Z', now)).toBe('Live now');
    expect(formatRelativeTime('2026-06-01T11:59:20Z', now)).toBe('40s ago');
    expect(formatRelativeTime('2026-06-01T11:55:00Z', now)).toBe('5m ago');
    expect(formatRelativeTime('2026-06-01T09:00:00Z', now)).toBe('3h ago');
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
  it('creates a circle with self and opposite-platform friend and moves friend smoothly', () => {
    const { session, members } = createDemoSession({
      displayName: 'Fabian',
      platform: 'android',
    });
    expect(session.mode).toBe('demo');
    expect(members).toHaveLength(2);
    expect(members[0].is_self).toBe(true);
    expect(members[1].platform).toBe('ios');

    const stepped = stepDemoFriend(members, 52.52, 13.405);
    expect(stepped[1].lat).not.toBeNull();
    expect(stepped[1].lng).not.toBeNull();
  });
});
