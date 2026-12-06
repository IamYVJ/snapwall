import { expect, test } from 'vitest';
import type { SavedEvent } from './saved';
import { SHARE_KEEP_MS, isFreshShare, shareChoices, type PendingShare } from './shared';

const ev = (id: string, path: string, role: SavedEvent['role'] = 'guest'): SavedEvent => ({ id, name: `Event ${id}`, date: null, path, role, seen: 0 });

test('a guest link goes straight to its wall', () => {
  expect(shareChoices([ev('1', 'e/guest-tok')])).toEqual([{ id: '1', name: 'Event 1', date: null, guestToken: 'guest-tok' }]);
});

test('a co-host link finds its wall through the admin token', () => {
  expect(shareChoices([ev('2', 'a/evt-2/admin-tok', 'admin')])).toEqual([
    { id: '2', name: 'Event 2', date: null, eventId: 'evt-2', adminToken: 'admin-tok' },
  ]);
});

test("the host's own events follow, without repeating ones opened by link", () => {
  const owned = [
    { id: '1', name: 'Event 1', date: null },
    { id: '3', name: 'Wedding', date: '2026-12-20' },
  ];
  expect(shareChoices([ev('1', 'e/guest-tok')], owned)).toEqual([
    { id: '1', name: 'Event 1', date: null, guestToken: 'guest-tok' },
    { id: '3', name: 'Wedding', date: '2026-12-20', eventId: '3', adminToken: null },
  ]);
});

test('skips a saved path it cannot open', () => {
  expect(shareChoices([ev('4', 'e'), ev('5', 'a/only-id', 'admin')])).toEqual([]);
});

test('a share is kept for a day, and only with files in it', () => {
  const now = 1_800_000_000_000;
  const share = (extra: Partial<PendingShare> = {}): PendingShare => ({ id: 'pending', files: [new File(['x'], 'a.jpg')], at: now, ...extra });
  expect(isFreshShare(share(), now)).toBe(true);
  expect(isFreshShare(share({ at: now - SHARE_KEEP_MS }), now)).toBe(true);
  expect(isFreshShare(share({ at: now - SHARE_KEEP_MS - 1 }), now)).toBe(false);
  expect(isFreshShare(share({ files: [] }), now)).toBe(false);
  expect(isFreshShare(undefined, now)).toBe(false);
});
