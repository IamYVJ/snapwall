/**
 * A guest's favourite photos and videos, kept on their own device and private to them. Saved per event by its ID,
 * which stays the same when the host replaces the guest link.
 */

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const favouritesKey = (eventId: string) => `snapwall.fav.${eventId}`;

function store(): Store | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

/** The IDs favourited for this event. Anything unreadable counts as none. */
export function readFavourites(eventId: string, s: Store | null = store()): Set<string> {
  try {
    const list = JSON.parse(s?.getItem(favouritesKey(eventId)) ?? '[]');
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function writeFavourites(eventId: string, ids: Set<string>, s: Store | null = store()): void {
  try {
    if (ids.size) s?.setItem(favouritesKey(eventId), JSON.stringify([...ids]));
    else s?.removeItem(favouritesKey(eventId));
  } catch {
    /* storage full or blocked: they last until the page closes */
  }
}

/** A copy with `id` added, or taken out if it was there. */
export function toggled(ids: Set<string>, id: string): Set<string> {
  const next = new Set(ids);
  if (!next.delete(id)) next.add(id);
  return next;
}
