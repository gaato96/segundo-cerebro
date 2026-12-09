'use client'

import { captureItem, type CaptureKind } from '@/lib/actions/capture'

/**
 * Capturas sin conexión.
 *
 * Si no hay señal (o se corta justo al guardar), la captura no se pierde: queda
 * en este dispositivo y se sube sola apenas vuelve la conexión, en el orden en
 * que la escribiste. Vive en localStorage porque son textos cortos.
 */

const KEY = 'sc-capture-queue'

export interface QueuedCapture {
    id: string
    text: string
    kind: CaptureKind
    source: 'voice' | 'keyboard'
    at: string
}

type Listener = (n: number) => void
const listeners = new Set<Listener>()
let flushing: Promise<number> | null = null

function read(): QueuedCapture[] {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]') } catch { return [] }
}

function write(list: QueuedCapture[]) {
    try { localStorage.setItem(KEY, JSON.stringify(list)) } catch { /* sin storage */ }
    listeners.forEach(l => l(list.length))
}

export function queuedCount(): number {
    return typeof window === 'undefined' ? 0 : read().length
}

export function onQueueChange(l: Listener) {
    listeners.add(l)
    return () => { listeners.delete(l) }
}

export function enqueueCapture(item: Omit<QueuedCapture, 'id' | 'at'>) {
    const list = read()
    list.push({ ...item, id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, at: new Date().toISOString() })
    write(list)
}

/** ¿El error es de red (sin señal) y no de la app? */
export function isNetworkError(e: unknown): boolean {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return true
    const msg = String((e as any)?.message || e || '').toLowerCase()
    return e instanceof TypeError || /failed to fetch|network|load failed|conexi/.test(msg)
}

/**
 * Sube lo pendiente. Devuelve cuántas se subieron. Si una falla por red, corta
 * y deja el resto para el próximo intento; si falla por otra cosa (por ejemplo
 * la sesión venció), la deja en la cola igual para no perderla.
 */
export function flushCaptureQueue(): Promise<number> {
    if (flushing) return flushing
    flushing = (async () => {
        let sent = 0
        while (true) {
            const list = read()
            const next = list[0]
            if (!next) break
            if (typeof navigator !== 'undefined' && !navigator.onLine) break
            try {
                const res = await captureItem({ text: next.text, kind: next.kind, source: next.source })
                if (!res.ok) break
            } catch {
                break
            }
            write(read().filter(x => x.id !== next.id))
            sent++
        }
        return sent
    })().finally(() => { flushing = null })
    return flushing
}
