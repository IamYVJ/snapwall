import { expect, test } from 'vitest';
import { MAX_ZOOM, fit, swipeOf, zoomAround } from './zoom';

const photo = { width: 400, height: 300 };
const screen = { width: 400, height: 600 };

test('at 1× the photo sits in the middle, wherever it was pushed', () => {
  expect(fit({ scale: 1, x: 120, y: -80 }, photo, screen)).toEqual({ scale: 1, x: 0, y: 0 });
});

test('zoomed, it moves only as far as it overhangs the screen', () => {
  // 2× is 800 × 600: 200 over each side, and exactly the screen's height.
  expect(fit({ scale: 2, x: 500, y: 90 }, photo, screen)).toEqual({ scale: 2, x: 200, y: 0 });
  expect(fit({ scale: 2, x: -500, y: 0 }, photo, screen)).toEqual({ scale: 2, x: -200, y: 0 });
});

test('zoom stays between 1× and the most', () => {
  expect(fit({ scale: 0.4, x: 0, y: 0 }, photo, screen).scale).toBe(1);
  expect(fit({ scale: 40, x: 0, y: 0 }, photo, screen).scale).toBe(MAX_ZOOM);
});

test('zooming keeps the point under the fingers in place', () => {
  const at = { x: 100, y: -50 };
  const v = zoomAround({ scale: 1, x: 0, y: 0 }, 2, at);
  // The photo point that was at `at` is (at - offset) / scale from the centre; it must still land on `at`.
  expect(v).toEqual({ scale: 2, x: -100, y: 50 });
  expect((at.x - v.x) / v.scale).toBe(100);
  expect((at.y - v.y) / v.scale).toBe(-50);
});

test('zooming from an already moved view keeps that point in place too', () => {
  const from = { scale: 2, x: -100, y: 50 };
  const at = { x: -60, y: 20 };
  const before = { x: (at.x - from.x) / from.scale, y: (at.y - from.y) / from.scale };
  const v = zoomAround(from, 3, at);
  expect({ x: (at.x - v.x) / v.scale, y: (at.y - v.y) / v.scale }).toEqual(before);
});

test('a pinch that travels pans the photo with it', () => {
  const v = zoomAround({ scale: 1, x: 0, y: 0 }, 1, { x: 0, y: 0 }, { x: 30, y: -10 });
  expect(v).toEqual({ scale: 1, x: 30, y: -10 });
});

test('a sideways drag goes on or back, a drag down closes, anything else does nothing', () => {
  expect(swipeOf(-80, 10)).toBe('next');
  expect(swipeOf(80, -10)).toBe('prev');
  expect(swipeOf(5, 140)).toBe('close');
  expect(swipeOf(30, 20)).toBeNull();
  // Mostly diagonal: not clearly either.
  expect(swipeOf(70, 65)).toBeNull();
  // Up never closes.
  expect(swipeOf(0, -200)).toBeNull();
});
