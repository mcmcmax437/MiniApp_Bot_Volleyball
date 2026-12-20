/**
 * The Mini App is laid out for a fixed scale, so zoom is turned off.
 * The viewport meta (user-scalable=no) is ignored by iOS WebKit and by
 * Telegram Desktop, so the gestures are blocked here as well:
 * - iOS pinch (gesturestart/gesturechange)
 * - two-finger touchmove on Android WebViews that still zoom
 * - Ctrl/Cmd + wheel and Ctrl/Cmd + "+", "-", "0" on desktop
 * Double-tap zoom is handled in CSS with `touch-action: manipulation`.
 */
export function disableZoom(): void {
  const stop = (e: Event) => e.preventDefault();

  document.addEventListener('gesturestart', stop, { passive: false });
  document.addEventListener('gesturechange', stop, { passive: false });
  document.addEventListener('gestureend', stop, { passive: false });

  document.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length > 1) e.preventDefault();
    },
    { passive: false },
  );

  window.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || e.metaKey) e.preventDefault();
    },
    { passive: false },
  );

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && ['+', '=', '-', '_', '0'].includes(e.key)) {
      e.preventDefault();
    }
  });
}
