/**
 * Two guards around tldraw's camera (5.5.2), for the Workspace's board.
 *
 * Found on 2026-12-10 from a page error on the Workspace, "At camera.x: Expected a number, got NaN", after which the board
 * was gone: tldraw's error screen in its place, the tools off. tldraw ends a camera move that has a duration by working the
 * zoom out again from the stage's width (width / (width / zoom)), which on some widths comes out one rounding step past the
 * zoom that was asked for. Past a zoom limit, tldraw clamps the zoom back and moves the focal point by
 * (1/z2 − 1/cz) / (1/rz − 1/cz): z2 the limit, cz the camera's zoom, rz the zoom that came back. When the camera is exactly
 * on that limit and the move ends in one step, the first difference is 0, and for some limits the second is 0 too (the two
 * zooms' reciprocals are the same number): 0 / 0 is NaN, and tldraw's store refuses the NaN camera with an uncaught error.
 * One step is what a busy page gives now and then (the whole move passes between two frames), and what a reader who asked
 * their system for reduced motion gets every time. tests/timmy-app-camera-guard.test.ts has the arithmetic, with the numbers
 * of the run that showed it; tests/timmy-app-workspace-zoom-limit-browser.test.ts does it in the page.
 *
 *  - zoomInside: a zoom for a move of ours, inside the limits by a margin no rounding step crosses, so the move never ends
 *    past a limit and tldraw has nothing to clamp (a card's focus: with the second guard alone, the camera would stay where
 *    it was and the card out of view);
 *  - keepCameraFinite: whatever else asks for it (Zoom in pressed on the limit, a path not thought of), a camera that is not
 *    a finite position is never stored. The camera stays where it is and the board stays up.
 *
 * Both use tldraw's public interface only (its camera options, its base zoom, its store's side effects).
 *
 * The Master board is left as it is: it has tldraw's own limits, 5 % and 800 %. 800 % comes back exact on every width; 5 %
 * broke on 2 of the 502,401 stage widths worked out (2026-12-10), neither of them a whole number of 64ths of a pixel.
 */

/** How far inside a zoom limit a move of ours ends: a billionth of the zoom, millions of rounding steps. */
export const ZOOM_MARGIN = 1e-9;

/** The zoom limits tldraw holds the camera to now: its first and last zoom steps, times its base zoom. */
export function zoomLimits(editor) {
  const steps = editor.getCameraOptions().zoomSteps;
  const base = editor.getBaseZoom();
  return { min: steps[0] * base, max: steps[steps.length - 1] * base };
}

/** A zoom for a move of ours: inside the limits by the margin. A zoom already inside is returned as it is. */
export function zoomInside(zoom, limits) {
  return Math.min(Math.max(zoom, limits.min * (1 + ZOOM_MARGIN)), limits.max * (1 - ZOOM_MARGIN));
}

const isPosition = (camera) => Number.isFinite(camera.x) && Number.isFinite(camera.y) && Number.isFinite(camera.z) && camera.z > 0;

/**
 * A camera that is not a finite position is never stored: the camera stays where it is. `onRefused` is told each one.
 * Returns tldraw's own function that takes the guard off again.
 */
export function keepCameraFinite(editor, onRefused = null) {
  return editor.sideEffects.registerBeforeChangeHandler('camera', (prev, next) => {
    if (isPosition(next)) return next;
    if (onRefused) onRefused(next);
    return prev;
  });
}
