/** The photo viewer's zoom and swipe arithmetic, kept apart from the component so it can be tested. */

export const MAX_ZOOM = 4;
/** How far a double tap zooms in. */
export const TAP_ZOOM = 2.5;

export interface View {
  scale: number;
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/**
 * Keeps a zoomed photo covering the screen: it can be moved only as far as it overhangs, so an edge never comes away
 * from the screen's edge. At 1× it sits in the middle.
 */
export function fit(v: View, photo: Size, screen: Size): View {
  const scale = clamp(v.scale, 1, MAX_ZOOM);
  const overX = Math.max(0, (photo.width * scale - screen.width) / 2);
  const overY = Math.max(0, (photo.height * scale - screen.height) / 2);
  return { scale, x: clamp(v.x, -overX, overX) || 0, y: clamp(v.y, -overY, overY) || 0 };
}

/**
 * Zooms to `scale` so the point of the photo under `at` stays under it, as with a pinch or double tap there. `at` is
 * measured from the photo's centre at 1×. `from` is the view when the gesture began, with `moved` how far the pinch's
 * midpoint has travelled since, which pans the photo along with the fingers.
 */
export function zoomAround(from: View, scale: number, at: { x: number; y: number }, moved = { x: 0, y: 0 }): View {
  const s = clamp(scale, 1, MAX_ZOOM);
  const k = s / from.scale;
  return { scale: s, x: at.x + moved.x - (at.x - from.x) * k, y: at.y + moved.y - (at.y - from.y) * k };
}

/** What a one-finger drag at 1× meant once it ends: on to the next or previous photo, close, or nothing. */
export function swipeOf(dx: number, dy: number): 'next' | 'prev' | 'close' | null {
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.2) return dx < 0 ? 'next' : 'prev';
  if (dy > 90 && dy > Math.abs(dx) * 1.2) return 'close';
  return null;
}
