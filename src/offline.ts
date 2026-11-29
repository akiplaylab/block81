export function initializeOffline(base: string) {
  const workers = navigator.serviceWorker;
  const script = new URL(`${base}sw.js`, location.href).href;
  const status = document.querySelector<HTMLElement>('#offline-ready')!;
  let registration: ServiceWorkerRegistration | undefined;
  let checking = false;

  function controller() {
    const worker = workers.controller;
    return worker?.scriptURL === script ? worker : undefined;
  }

  function checkReady() {
    status.hidden = true;
    controller()?.postMessage('offline-status');
  }

  async function checkForUpdate() {
    if (checking || !navigator.onLine || document.visibilityState !== 'visible') return;
    checking = true;
    try {
      if (registration?.active) {
        await registration.update();
      } else if (!registration?.installing && !registration?.waiting) {
        registration = await workers.register(script, { scope: base, updateViaCache: 'none' });
      }
    } catch {
      return;
    } finally {
      checking = false;
    }
  }

  workers.addEventListener('message', event => {
    if (event.source === controller()) status.hidden = event.data?.offlineReady !== true;
  });
  workers.addEventListener('controllerchange', checkReady);
  window.addEventListener('pageshow', checkReady);
  window.addEventListener('online', checkForUpdate);
  document.addEventListener('visibilitychange', checkForUpdate);
  checkReady();
  void checkForUpdate();
}
