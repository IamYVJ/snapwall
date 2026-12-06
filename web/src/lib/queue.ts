/**
 * Uploads not finished yet, kept in this browser so they carry on after the page is reloaded or the phone discards it,
 * as iPhones do with a page left in the background. Each keeps the file itself and how far it got: the copy with
 * location removed once made, and the Drive upload session, which Google keeps for a week.
 *
 * Everything here is best effort. Storage can be full, blocked or missing (some private windows), and then uploads
 * simply aren't kept, the same as before this existed.
 */

export interface QueuedUpload {
  id: string;
  /** The event's guest token. */
  token: string;
  name: string;
  type: string;
  lastModified: number;
  uploader: string | null;
  /** The original file, or the copy with location removed once `prepared` is true. */
  blob: Blob;
  prepared: boolean;
  slot?: { uploadId: string; uploadUrl: string };
  fileId?: string;
  /** When it was picked, in ms. */
  added: number;
}

/** A week, as long as Google keeps an upload session. Older ones are dropped rather than kept forever. */
export const KEEP_MS = 7 * 86400_000;

export const isStale = (q: QueuedUpload, now = Date.now()) => now - q.added > KEEP_MS;

/** The file as the page uses it, and what the upload already has, for uploadFile's state. */
export function fromQueued(q: QueuedUpload): { file: File; prepared?: File; slot?: QueuedUpload['slot']; fileId?: string } {
  const file = new File([q.blob], q.name, { type: q.type, lastModified: q.lastModified });
  return { file, prepared: q.prepared ? file : undefined, slot: q.slot, fileId: q.fileId };
}

export const newQueueId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

const DB = 'snapwall-uploads';
const STORE = 'uploads';

let opening: Promise<IDBDatabase | null> | null = null;

function db(): Promise<IDBDatabase | null> {
  opening ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' }).createIndex('token', 'token');
      req.onsuccess = () => resolve(req.result);
      req.onerror = req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return opening;
}

function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return db().then(
    (d) =>
      new Promise<T | undefined>((resolve) => {
        if (!d) return resolve(undefined);
        try {
          const tx = d.transaction(STORE, mode);
          const req = fn(tx.objectStore(STORE));
          tx.oncomplete = () => resolve(req ? req.result : undefined);
          tx.onerror = tx.onabort = () => resolve(undefined);
        } catch {
          resolve(undefined);
        }
      }),
  );
}

// Writes go one after another, so a change to an upload never lands before the upload itself is stored.
let writes: Promise<unknown> = Promise.resolve();
const write = (fn: (store: IDBObjectStore) => IDBRequest | void) => (writes = writes.then(() => run('readwrite', fn)));

export const queue = {
  add: (q: QueuedUpload) => write((s) => s.put(q)),

  /** Records how far an upload got. Does nothing if it was already removed. */
  update: (id: string, change: Partial<Omit<QueuedUpload, 'id' | 'token'>>) =>
    write((s) => {
      const req = s.get(id);
      req.onsuccess = () => {
        if (req.result) s.put({ ...req.result, ...change });
      };
    }),

  remove: (id: string) => write((s) => s.delete(id)),

  /** This event's unfinished uploads, oldest first. Drops any, for any event, too old to finish. */
  async list(token: string): Promise<QueuedUpload[]> {
    await writes;
    const all = (await run<QueuedUpload[]>('readonly', (s) => s.getAll())) ?? [];
    const now = Date.now();
    for (const q of all) if (isStale(q, now)) queue.remove(q.id);
    return all.filter((q) => q.token === token && !isStale(q, now)).sort((a, b) => a.added - b.added);
  },
};

/**
 * Lets one tab at a time carry on an event's saved uploads, so two tabs of the same event don't both send them.
 * Resolves to a function that gives the claim up, or null if another tab has it. Closing the tab gives it up too.
 */
export function claimQueue(token: string): Promise<(() => void) | null> {
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  const none = () => undefined;
  if (!locks) return Promise.resolve(none);
  return new Promise((resolve) => {
    locks
      .request(`snapwall.uploads.${token}`, { ifAvailable: true }, (lock) => {
        if (!lock) return resolve(null);
        // Held until given up.
        return new Promise<void>((release) => resolve(() => release()));
      })
      .catch(() => resolve(none));
  });
}
