/* eslint-disable no-undef */
/**
 * Service worker del Segundo Cerebro.
 *
 * Se sirve como archivo estático y se registra a mano desde la app
 * (components/notifications/NotificationSettings.tsx).
 *
 * Va aparte de next-pwa a propósito: next-pwa v5 es un plugin de webpack y no
 * se ejecuta en los builds con Turbopack, así que no se puede confiar en que
 * regenere el sw.js con nuestros handlers adentro.
 *
 * Además guarda una copia de "Hoy" y del código de la app, para que abrirla sea
 * instantáneo aunque el servidor o la base estén en reposo. Solo "Hoy": las
 * pantallas donde se escribe (notas, journal) siempre se piden a la red, para no
 * editar nunca sobre una versión vieja.
 */

const ICON = '/icons/icon-192x192.png'

self.addEventListener('install', () => {
    // Reemplaza la versión anterior sin esperar a que se cierren las pestañas.
    self.skipWaiting()
})

self.addEventListener('activate', event => {
    event.waitUntil(self.clients.claim())
})

// ------------------------------------------------------------
// Apertura instantánea
// ------------------------------------------------------------
const PAGE_CACHE = 'sc-hoy-v1' // Sidebar.tsx lo borra al salir de la cuenta
const STATIC_CACHE = 'sc-static-v1'
const MAX_STATIC = 240
/** Si se vuelve a cargar enseguida (F5, o Next detectó un deploy nuevo) va a la red. */
const RELOAD_WINDOW_MS = 60 * 1000
let lastCopyServedAt = 0

/** Pide "Hoy" y guarda la copia. Si la sesión venció, borra la que había. */
async function fetchToday(request) {
    const res = await fetch(request)
    const cache = await caches.open(PAGE_CACHE)
    if (res.type === 'opaqueredirect' || res.redirected) await cache.delete('/')
    else if (res.ok) return { res, saved: cache.put('/', res.clone()).catch(() => {}) }
    return { res, saved: Promise.resolve() }
}

async function serveToday(event) {
    const now = Date.now()
    const copy = now - lastCopyServedAt > RELOAD_WINDOW_MS ? await caches.match('/', { cacheName: PAGE_CACHE }) : undefined
    if (copy) {
        lastCopyServedAt = now
        // La página ya pide sus datos nuevos (FreshGuard); la copia para la
        // próxima vez se renueva después, sin competir con ese pedido.
        event.waitUntil(new Promise(r => setTimeout(r, 6000))
            .then(() => fetchToday(new Request('/', { credentials: 'same-origin' })))
            .then(r => r.saved).catch(() => {}))
        return copy
    }
    const { res, saved } = await fetchToday(event.request)
    event.waitUntil(saved)
    return res
}

/** Los archivos de /_next/static nunca cambian de contenido: primero la copia. */
async function serveStatic(event) {
    const cache = await caches.open(STATIC_CACHE)
    const hit = await cache.match(event.request)
    if (hit) return hit
    const res = await fetch(event.request)
    if (res.ok) {
        const copy = res.clone()
        event.waitUntil((async () => {
            await cache.put(event.request, copy)
            const keys = await cache.keys()
            if (keys.length > MAX_STATIC) await Promise.all(keys.slice(0, 60).map(k => cache.delete(k)))
        })().catch(() => {}))
    }
    return res
}

self.addEventListener('fetch', event => {
    const { request } = event
    if (request.method !== 'GET') return
    const url = new URL(request.url)
    if (url.origin !== self.location.origin) return
    if (url.pathname.startsWith('/_next/static/')) event.respondWith(serveStatic(event))
    else if (request.mode === 'navigate' && url.pathname === '/' && !url.search) event.respondWith(serveToday(event))
})

self.addEventListener('push', event => {
    if (!event.data) return

    let payload
    try {
        payload = event.data.json()
    } catch (e) {
        payload = { title: 'Segundo Cerebro', body: event.data.text() }
    }

    const title = payload.title || 'Segundo Cerebro'
    const options = {
        body: payload.body || '',
        icon: payload.icon || ICON,
        badge: payload.badge || ICON,
        // Un tag repetido reemplaza la notificación anterior en vez de apilar ruido.
        tag: payload.tag || 'segundo-cerebro',
        renotify: Boolean(payload.renotify),
        requireInteraction: Boolean(payload.requireInteraction),
        data: Object.assign({ url: payload.url || '/' }, payload.data || {}),
        actions: payload.actions || []
    }

    event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', event => {
    event.notification.close()

    const target = (event.action && event.action.charAt(0) === '/')
        ? event.action
        : (event.notification.data && event.notification.data.url) || '/'

    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
            // Si la app ya está abierta, la enfocamos en vez de abrir otra pestaña.
            for (const client of clientList) {
                if ('focus' in client) {
                    client.focus()
                    if ('navigate' in client) client.navigate(target)
                    return undefined
                }
            }
            if (self.clients.openWindow) return self.clients.openWindow(target)
            return undefined
        })
    )
})
