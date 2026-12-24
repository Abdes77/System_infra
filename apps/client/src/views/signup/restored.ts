// The way back from the payment page can show this page again from the browser's cache, as it was
// left: still waiting. Then nothing is awaited any more.
import { useEffect } from 'react';

export function useIdleWhenRestored(setBusy: (busy: boolean) => void): void {
  useEffect(() => {
    const restored = (event: Event) => {
      if ((event as PageTransitionEvent).persisted) setBusy(false);
    };
    window.addEventListener('pageshow', restored);
    return () => window.removeEventListener('pageshow', restored);
  }, [setBusy]);
}
