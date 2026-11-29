import { useEffect, useRef, useState } from 'preact/hooks';
import { library } from './storage';

export type OfflineStatus =
  | 'Preparing offline play'
  | 'Ready offline'
  | 'Offline download paused'
  | 'Browser play';

export function useOffline() {
  const [status, setStatus] = useState<OfflineStatus>('Browser play');
  const [updateReady, setUpdateReady] = useState(false);
  const [attempt, retry] = useState(0);
  const pending = useRef(false);
  const reloading = useRef(false);

  async function applyUpdate() {
    if (!pending.current || reloading.current || !library.db) return;
    reloading.current = true;
    await library.settled();
    if (library.db && pending.current) location.reload();
    else reloading.current = false;
  }

  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    let live = true;
    let interacted = false;
    let checking = false;
    let registered: ServiceWorkerRegistration | undefined;
    const started = performance.now();
    const sw = navigator.serviceWorker;
    const release = document.querySelector<HTMLMetaElement>('meta[name="parlor-release"]')?.content;
    const touched = () => { interacted = true; };
    const identify = () => sw.controller?.postMessage({type: 'PARLOR_PAGE', release});
    const receive = (event: MessageEvent) => {
      if (!live || !release || event.source !== sw.controller || event.data?.type !== 'PARLOR_RELEASE') return;
      pending.current = event.data.release !== release;
      setUpdateReady(pending.current);
      const inRoom = ['', '#', '#/', '#/settings', '#/stats', '#/credits'].includes(location.hash);
      if (!document.hidden && (inRoom || (!interacted && performance.now() - started < 10000)))
        void applyUpdate();
    };
    const routeChanged = () => { void applyUpdate(); };
    const check = () => {
      if (!registered || checking || document.hidden || !navigator.onLine) return;
      identify();
      if (registered.installing) return;
      checking = true;
      void registered.update().catch(() => {}).finally(() => { checking = false; });
    };
    const observe = () => {
      const worker = registered?.installing;
      worker?.addEventListener('statechange', () => {
        if (live && worker.state === 'redundant' && !registered?.active)
          setStatus('Offline download paused');
      });
    };

    setStatus('Preparing offline play');
    sw.addEventListener('message', receive);
    sw.addEventListener('controllerchange', identify);
    window.addEventListener('pointerdown', touched, true);
    window.addEventListener('keydown', touched, true);
    window.addEventListener('hashchange', routeChanged);
    window.addEventListener('online', check);
    window.addEventListener('focus', check);
    window.addEventListener('pageshow', check);
    document.addEventListener('visibilitychange', check);
    const timer = window.setInterval(check, 5 * 60_000);
    void sw.register('./sw.js', {scope: './', updateViaCache: 'none'})
      .then(async registration => {
        if (!live) return;
        registered = registration;
        registration.addEventListener('updatefound', observe);
        observe();
        if (attempt || sw.controller) check();
        await sw.ready;
        if (live) {
          identify();
          setStatus('Ready offline');
        }
      })
      .catch(() => { if (live) setStatus('Offline download paused'); });
    return () => {
      live = false;
      clearInterval(timer);
      registered?.removeEventListener('updatefound', observe);
      sw.removeEventListener('message', receive);
      sw.removeEventListener('controllerchange', identify);
      window.removeEventListener('pointerdown', touched, true);
      window.removeEventListener('keydown', touched, true);
      window.removeEventListener('hashchange', routeChanged);
      window.removeEventListener('online', check);
      window.removeEventListener('focus', check);
      window.removeEventListener('pageshow', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [attempt]);
  return {status, retry: () => retry(n => n + 1), updateReady: updateReady && !!library.db, applyUpdate};
}
