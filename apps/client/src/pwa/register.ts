// Registers the service worker (builds only) and lets a waiting one take over on a
// reload: the new worker removes the caches of the old build only when no page of the old build
// is left to need them.
const SCRIPT = '/sw.js';

/** Reloads once when a new worker takes over a page that an older worker controlled. */
function reloadOnTakeover(): void {
  if (!navigator.serviceWorker.controller) return; // first install: nothing to replace
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded) return;
    reloaded = true;
    window.location.reload();
  });
}

export async function registerServiceWorker(): Promise<void> {
  if (!__SERVICE_WORKER__ || !('serviceWorker' in navigator)) return;
  try {
    reloadOnTakeover();
    const registration = await navigator.serviceWorker.register(SCRIPT, {
      scope: '/',
      updateViaCache: 'none',
    });
    // This page was loaded (a reload, a new visit) while a newer worker waited. Online, the page
    // is of the newest build already and the waiting worker may take over; offline, the page
    // came from the cache of the old build, which must stay until the network is back.
    if (navigator.onLine) registration.waiting?.postMessage({ type: 'SKIP_WAITING' });
  } catch (error) {
    console.warn('the service worker could not be registered', error);
  }
}
