import { expect, test } from 'vitest';
import { favouritesKey, readFavourites, toggled, writeFavourites } from './favourites';

function memory() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

test('favourites are kept per event', () => {
  const s = memory();
  writeFavourites('ev1', new Set(['a', 'b']), s);
  writeFavourites('ev2', new Set(['c']), s);
  expect([...readFavourites('ev1', s)]).toEqual(['a', 'b']);
  expect([...readFavourites('ev2', s)]).toEqual(['c']);
  expect(readFavourites('ev3', s).size).toBe(0);
});

test('none left removes the saved entry', () => {
  const s = memory();
  writeFavourites('ev1', new Set(['a']), s);
  writeFavourites('ev1', new Set(), s);
  expect(s.data.has(favouritesKey('ev1'))).toBe(false);
});

test('anything unreadable counts as no favourites', () => {
  const s = memory();
  s.setItem(favouritesKey('ev1'), '{not json');
  expect(readFavourites('ev1', s).size).toBe(0);
  s.setItem(favouritesKey('ev1'), JSON.stringify(['a', 7, null, 'b']));
  expect([...readFavourites('ev1', s)]).toEqual(['a', 'b']);
  expect(readFavourites('ev1', null).size).toBe(0);
});

test('toggling adds, then takes away, without changing the original', () => {
  const start = new Set(['a']);
  const on = toggled(start, 'b');
  expect([...on]).toEqual(['a', 'b']);
  expect([...toggled(on, 'a')]).toEqual(['b']);
  expect([...start]).toEqual(['a']);
});
