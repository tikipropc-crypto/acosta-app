/* =====================================================================
   ACOSTA · Climatización y Refrigeración — Service Worker
   ---------------------------------------------------------------------
   Qué guarda en caché: SOLO los archivos públicos de la aplicación
   (index.html, manifest, iconos, la librería supabase-js y la fuente).
   Qué NO toca nunca: las peticiones a Supabase (inicio de sesión,
   consultas, funciones, tiempo real), ninguna petición que no sea GET
   ni ninguna petición con cabecera Authorization. Esas van siempre
   directas a internet, sin pasar por la caché.
   Todas las rutas son relativas: funciona en cualquier carpeta de
   GitHub Pages (por ejemplo /TRABAJOS-ACOSTA/).
   Para publicar una versión nueva: cambia VERSION (y APP_VERSION en
   index.html). Los dispositivos verán «Hay una versión nueva».
   ===================================================================== */
'use strict';
const VERSION = '2026.12.24-pwa1';
const CACHE = 'acosta-app-' + VERSION;
const SHELL = [
  './', './index.html', './manifest.webmanifest',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png',
  './icons/maskable-192.png', './icons/maskable-512.png',
  './icons/apple-touch-icon.png', './icons/favicon-32.png'
];
// Archivos públicos de terceros que usa la app (sin datos de usuario).
const PUBLIC_CDN = ['https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js'];
const PUBLIC_HOSTS = ['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })));
    await Promise.all(PUBLIC_CDN.map(async u => {
      try { const r = await fetch(u, { mode: 'cors', cache: 'reload' }); if (r.ok) await cache.put(u, r); } catch (e) { /* se guardará al usarla */ }
    }));
    // No se activa sola: la app pregunta antes de cambiar de versión (actualización controlada).
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('acosta-app-') && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  const d = event.data || {};
  if (d.type === 'SKIP_WAITING') self.skipWaiting();
  if (d.type === 'GET_VERSION' && event.ports && event.ports[0]) event.ports[0].postMessage({ version: VERSION });
});

const isSupabase = url => /(^|\.)supabase\.(co|in|net)$/i.test(url.hostname) || url.pathname.startsWith('/auth/v1') || url.pathname.startsWith('/rest/v1') || url.pathname.startsWith('/realtime/v1') || url.pathname.startsWith('/storage/v1') || url.pathname.startsWith('/functions/v1');

// Una respuesta redirigida no puede devolverse a una navegación: se copia.
async function clean(res){
  if (!res || !res.redirected) return res;
  const body = await res.blob();
  return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;                 // escrituras: siempre directas
  const url = new URL(req.url);
  if (isSupabase(url)) return;                      // login y base de datos: nunca por la caché
  if (req.headers.has('authorization')) return;     // nada con credenciales
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return;
  const sameOrigin = url.origin === self.location.origin;
  const inScope = sameOrigin && url.href.startsWith(self.registration.scope);

  // Páginas de la app: primero internet (siempre la versión publicada); sin conexión, la copia guardada.
  if (req.mode === 'navigate' && inScope) {
    event.respondWith((async () => {
      try {
        const res = await clean(await fetch(new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' })));
        // Solo se guarda la página principal, sin los parámetros de la dirección.
        const scopePath = new URL(self.registration.scope).pathname;
        if (res.ok && res.type === 'basic' && (url.pathname === scopePath || url.pathname === scopePath + 'index.html')) {
          const cache = await caches.open(CACHE);
          await cache.put('./index.html', res.clone());
        }
        return res;
      } catch (e) {
        const cache = await caches.open(CACHE);
        return (await cache.match('./index.html')) ||
          new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ACOSTA · Sin conexión</title><body style="font-family:system-ui,sans-serif;background:#0b2545;color:#fff;display:flex;min-height:100vh;align-items:center;justify-content:center;text-align:center;padding:24px"><div><h1>Sin conexión a internet</h1><p>ACOSTA necesita internet para cargar y guardar los datos. Conéctate y vuelve a intentarlo.</p></div>',
            { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
    })());
    return;
  }
  // Archivos de la app (iconos, manifest) y archivos públicos (librería y fuentes): caché y, si no está, internet.
  if (inScope || PUBLIC_HOSTS.includes(url.hostname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req, { ignoreSearch: inScope });
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok && (res.type === 'basic' || res.type === 'cors')) cache.put(req, res.clone()).catch(() => {});
      return res;
    })());
  }
  // Todo lo demás: comportamiento normal del navegador.
});
