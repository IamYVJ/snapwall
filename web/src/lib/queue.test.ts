import { expect, test } from 'vitest';
import { KEEP_MS, fromQueued, isStale, newQueueId, type QueuedUpload } from './queue';

const kept = (extra: Partial<QueuedUpload> = {}): QueuedUpload => ({
  id: 'q1',
  token: 'tok',
  name: 'IMG_0001.HEIC',
  type: '',
  lastModified: 1_700_000_000_000,
  uploader: 'Asha',
  blob: new Blob(['photo bytes']),
  prepared: false,
  added: 1_800_000_000_000,
  ...extra,
});

test('gives back the file as it was picked', async () => {
  const { file, prepared, slot, fileId } = fromQueued(kept());
  expect([file.name, file.type, file.lastModified, await file.text()]).toEqual(['IMG_0001.HEIC', '', 1_700_000_000_000, 'photo bytes']);
  expect(prepared).toBeUndefined();
  expect(slot).toBeUndefined();
  expect(fileId).toBeUndefined();
});

test('gives back the copy with location removed as already prepared, with the Drive session', () => {
  const slot = { uploadId: 'u1', uploadUrl: 'https://www.googleapis.com/upload/s' };
  const r = fromQueued(kept({ prepared: true, slot, fileId: 'drive-file' }));
  expect(r.prepared).toBe(r.file);
  expect(r.slot).toEqual(slot);
  expect(r.fileId).toBe('drive-file');
});

test('drops uploads older than Google keeps a session', () => {
  const q = kept();
  expect(isStale(q, q.added + KEEP_MS)).toBe(false);
  expect(isStale(q, q.added + KEEP_MS + 1)).toBe(true);
});

test('makes a new id each time', () => {
  expect(new Set(Array.from({ length: 100 }, newQueueId)).size).toBe(100);
});
