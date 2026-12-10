/**
 * The two guards around tldraw's camera (companion/timmy-app/src/camera-guard.js), and the arithmetic they exist for.
 *
 * Found on 2026-12-10 from GitHub's runs of the full suite (twice in five) and then on a slowed browser here: a page error
 * on the Workspace, "At camera.x: Expected a number, got NaN", after which tldraw replaced the board with its error screen.
 * tldraw 5.5.2 ends a camera move that has a duration by working the zoom out again from the stage's width; that can come
 * out one rounding step past the zoom that was asked for. Past a zoom limit it clamps the zoom back and moves the focal
 * point by a quotient; with the camera exactly on that limit and the move ended in one step, both parts of the quotient
 * can be 0. The first case below is that arithmetic, with the numbers of the run that showed it.
 * tests/timmy-app-workspace-zoom-limit-browser.test.ts does it in the page.
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error a plain script of the app, without types
import { ZOOM_MARGIN, keepCameraFinite, zoomInside, zoomLimits } from '../companion/timmy-app/src/camera-guard.js';

/** tldraw's own steps at the end of a move (Editor._animateViewport and getConstrainedCamera, 5.5.2), for one axis. */
function focalPointAfterTheMove(current: { x: number; z: number }, requestedX: number, width: number, endWidth: number, limits: { min: number; max: number }): number {
  const rz = width / endWidth; // the zoom, worked out again from the width
  if (!(rz < limits.min || rz > limits.max)) return requestedX;
  const z2 = Math.max(limits.min, Math.min(rz, limits.max));
  if (rz === current.z) return current.x;
  return current.x + (requestedX - current.x) * (1 / z2 - 1 / current.z) / (1 / rz - 1 / current.z);
}

describe('why the guards exist: tldraw\'s arithmetic at the end of a move, on a zoom limit', () => {
  it('the numbers of the run that showed it: the zoom comes back one rounding step past the limit, and the focal point is 0 / 0', () => {
    const base = 0.8502415458937198; const limits = { min: 0.25 * base, max: 2 * base }; const width = 1310;
    const camera = { x: -775.7443181818181, z: limits.max }; // already at the limit
    const endWidth = width / camera.z;
    expect(width / endWidth).toBeGreaterThan(limits.max);
    expect(width / endWidth - limits.max).toBeLessThan(1e-15);
    expect(Number.isNaN(focalPointAfterTheMove(camera, 275.2, width, endWidth, limits))).toBe(true);
  });
  it('it is not one unlucky number: of the stage widths and zoom limits tried, hundreds end the same way', () => {
    let tried = 0; let broken = 0;
    for (let width = 900; width <= 1900; width += 7.3125) for (let base = 0.5; base < 1; base += 0.000731) {
      const limits = { min: 0.25 * base, max: 2 * base };
      tried++;
      if (Number.isNaN(focalPointAfterTheMove({ x: 10, z: limits.max }, 20, width, width / limits.max, limits))) broken++;
    }
    expect(tried).toBeGreaterThan(90_000);
    expect(broken).toBeGreaterThan(500);
  });
});

describe('zoomInside: a zoom for a move of ours, never on a limit', () => {
  it('keeps a zoom inside the limits by the margin, and leaves a zoom that is inside as it is', () => {
    const limits = { min: 0.2, max: 1.7 };
    expect(zoomInside(5, limits)).toBe(limits.max * (1 - ZOOM_MARGIN));
    expect(zoomInside(0.01, limits)).toBe(limits.min * (1 + ZOOM_MARGIN));
    expect(zoomInside(1, limits)).toBe(1);
    expect(zoomInside(limits.max, limits)).toBeLessThan(limits.max);
    expect(zoomInside(limits.min, limits)).toBeGreaterThan(limits.min);
  });
  it('a move that ends at zoomInside(limit) never comes back past the limit, for every stage width and limit tried', () => {
    let past = 0; let tried = 0;
    for (let width = 900; width <= 1900; width += 7.3125) for (let base = 0.5; base < 1; base += 0.000731) {
      const limits = { min: 0.25 * base, max: 2 * base };
      for (const z of [zoomInside(limits.max, limits), zoomInside(limits.min, limits)]) {
        tried++;
        const back = width / (width / z);
        if (back > limits.max || back < limits.min) past++;
      }
    }
    expect(tried).toBeGreaterThan(180_000);
    expect(past).toBe(0);
  });
  it('the margin is far too small to see: less than a millionth of a pixel on a 4,000 px card', () => {
    expect(4000 * ZOOM_MARGIN).toBeLessThan(1e-5);
  });
  it('zoomLimits reads the limits tldraw holds the camera to: its first and last zoom steps, times its base zoom', () => {
    const editor = { getCameraOptions: () => ({ zoomSteps: [0.25, 0.5, 1, 2] }), getBaseZoom: () => 0.8 };
    expect(zoomLimits(editor)).toEqual({ min: 0.2, max: 1.6 });
  });
});

describe('keepCameraFinite: a camera that is not a position is never stored', () => {
  const board = () => {
    const handlers: ((prev: unknown, next: unknown) => unknown)[] = []; let undone = 0;
    const editor = { sideEffects: { registerBeforeChangeHandler: (type: string, fn: (prev: unknown, next: unknown) => unknown) => { expect(type).toBe('camera'); handlers.push(fn); return () => { undone++; }; } } };
    return { editor, change: (prev: unknown, next: unknown) => handlers[0](prev, next), undone: () => undone };
  };
  const at = { id: 'camera:page:page', x: 10, y: 20, z: 1.5 };

  it('a finite camera is stored as asked', () => {
    const b = board(); keepCameraFinite(b.editor);
    const next = { ...at, x: 30 };
    expect(b.change(at, next)).toBe(next);
  });
  it('NaN or infinite on any axis, or a zoom of 0 or less: the camera stays where it is, and the refusal is told', () => {
    const b = board(); const refused: unknown[] = [];
    keepCameraFinite(b.editor, (next: unknown) => refused.push(next));
    const bad = [{ ...at, x: NaN }, { ...at, y: NaN }, { ...at, z: NaN }, { ...at, x: Infinity }, { ...at, y: -Infinity }, { ...at, z: Infinity }, { ...at, z: 0 }, { ...at, z: -1 }];
    for (const next of bad) expect(b.change(at, next)).toBe(at);
    expect(refused).toHaveLength(bad.length);
  });
  it('it returns what tldraw gave it to take the guard off again', () => {
    const b = board(); const stop = keepCameraFinite(b.editor);
    stop();
    expect(b.undone()).toBe(1);
  });
});
