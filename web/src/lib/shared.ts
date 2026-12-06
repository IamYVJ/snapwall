/**
 * Photos and videos shared to SnapWall from another app, such as the gallery's Share button on Android once SnapWall
 * is on the home screen. The service worker (public/sw.js) receives them and keeps them here, since the page it opens
 * next can't be handed files directly. The share page records which event they're for, and that event's wall takes
 * them into its uploads.
 *
 * The database's name, version and store are repeated in sw.js, which isn't bundled: change them in both places.
 */

import type { SavedEvent } from './saved';

const DB = 'snapwall-shared';
const STORE = 'shared';
const KEY = 'pending';

/** What the service worker stores, one share at a time: a newer share replaces one never added to an event. */
export interface PendingShare {
  id: typeof KEY;
  files: File[];
  /** When it was shared, in ms. */
  at: number;
  /** The guest token of the event picked for them, once picked. */
  token?: string;
}

/** A share left for a day is forgotten, so photos shared and then abandoned don't turn up on a later visit. */
export const SHARE_KEEP_MS = 86400_000;

export const isFreshShare = (s: PendingShare | undefined, now = Date.now()): s is PendingShare =>
  !!s && Array.isArray(s.files) && s.files.length > 0 && now - s.at <= SHARE_KEEP_MS;

/** An event shared photos can go to. A guest link opens its wall directly; a co-host or owner event asks the API for it. */
export type ShareChoice = { id: string; name: string; date: string | null } & (
  | { guestToken: string }
  | { eventId: string; adminToken: string | null }
);

/**
 * The events this device knows, newest first: those opened by link, then the signed-in host's own that aren't among
 * them. An admin link keeps its event's guest token out of the URL, so the wall is found through the API.
 */
export function shareChoices(saved: SavedEvent[], owned: { id: string; name: string; date: string | null }[] = []): ShareChoice[] {
  const fromLinks = saved.flatMap((e): ShareChoice[] => {
    const [kind, a, b] = e.path.split('/');
    if (kind === 'e' && a) return [{ id: e.id, name: e.name, date: e.date, guestToken: a }];
    if (kind === 'a' && a && b) return [{ id: e.id, name: e.name, date: e.date, eventId: a, adminToken: b }];
    return [];
  });
  const mine = owned.filter((o) => !fromLinks.some((c) => c.id === o.id)).map((o) => ({ ...o, eventId: o.id, adminToken: null }));
  return [...fromLinks, ...mine];
}

function db(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return db().then(
    (d) =>
      new Promise<T | undefined>((resolve) => {
        if (!d) return resolve(undefined);
        try {
          const tx = d.transaction(STORE, mode);
          const req = fn(tx.objectStore(STORE));
          tx.oncomplete = () => {
            d.close();
            resolve(req ? req.result : undefined);
          };
          tx.onerror = tx.onabort = () => {
            d.close();
            resolve(undefined);
          };
        } catch {
          d.close();
          resolve(undefined);
        }
      }),
  );
}

export const shared = {
  /** The share waiting for an event, if there is one still fresh. */
  async pending(): Promise<PendingShare | null> {
    const s = await run<PendingShare>('readonly', (st) => st.get(KEY));
    return isFreshShare(s) ? s : null;
  },

  /** Records which event the waiting share is for. */
  sendTo: (token: string) =>
    run('readwrite', (st) => {
      const req = st.get(KEY);
      req.onsuccess = () => {
        if (req.result) st.put({ ...req.result, token });
      };
    }),

  /** The files shared for this event, handed over once: they're removed as they're taken. */
  async take(token: string): Promise<File[]> {
    const s = await run<PendingShare>('readonly', (st) => st.get(KEY));
    if (!s || s.token !== token) return [];
    await shared.clear();
    return isFreshShare(s) ? s.files : [];
  },

  clear: () => run('readwrite', (st) => st.delete(KEY)),
};
