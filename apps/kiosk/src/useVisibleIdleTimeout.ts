import { useEffect, useRef } from 'react';

// Switching windows is not the end of a visit. Count visible inactivity only;
// server-owned payment, session and pickup expiries are intentionally separate.
export function useVisibleIdleTimeout(
  onIdle: () => void,
  enabled = true,
  onWarning?: (soon: boolean) => void,
) {
  const callbacks = useRef({ onIdle, onWarning });
  useEffect(() => {
    callbacks.current = { onIdle, onWarning };
  }, [onIdle, onWarning]);
  useEffect(() => {
    if (!enabled) return;
    let last = Date.now();
    let hiddenAt: number | undefined = document.hidden ? last : undefined;
    const activity = () => {
      if (document.hidden) return;
      last = Date.now();
      callbacks.current.onWarning?.(false);
    };
    const visibility = () => {
      if (document.hidden) hiddenAt ??= Date.now();
      else if (hiddenAt !== undefined) {
        last += Date.now() - hiddenAt;
        hiddenAt = undefined;
      }
    };
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      const elapsed = Date.now() - last;
      callbacks.current.onWarning?.(elapsed >= 240000);
      if (elapsed >= 300000) {
        last = Date.now();
        callbacks.current.onIdle();
      }
    }, 1000);
    const events = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const;
    events.forEach((event) => window.addEventListener(event, activity, { passive: true }));
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.clearInterval(timer);
      events.forEach((event) => window.removeEventListener(event, activity));
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [enabled]);
}
