'use client'

import { useEffect, useRef, useState, type ComponentType } from 'react'
import { useRouter } from 'next/navigation'
import { CloudOff } from 'lucide-react'
import { flushCaptureQueue, onQueueChange, queuedCount } from '@/lib/captureQueue'

/**
 * Paleta (Ctrl+K), captura rápida y gasto rápido viajaban en el JS de todas las
 * pantallas aunque estuvieran cerrados. Ahora se descargan cuando el navegador
 * queda libre después de pintar, o antes si los pedís (atajo o evento). El
 * pedido que llegó mientras se descargaban se repite apenas montan, así que
 * nada se pierde.
 */

type Pending = { type: string; detail?: unknown }

function isTyping(target: EventTarget | null) {
    const el = target as HTMLElement | null
    if (!el) return false
    return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)
}

function LazyOverlay({
    load,
    events,
    keyToEvent,
    eager
}: {
    load: () => Promise<ComponentType>
    /** Eventos que abren el panel. */
    events: string[]
    /** Si la tecla abre el panel, el evento equivalente a repetir. */
    keyToEvent?: (e: KeyboardEvent) => string | null
    /** Montar ya, sin esperar (por ejemplo, /?capturar=1). */
    eager?: () => boolean
}) {
    const [Comp, setComp] = useState<ComponentType | null>(null)
    const pending = useRef<Pending | null>(null)
    const started = useRef(false)

    useEffect(() => {
        if (Comp) return
        const start = () => {
            if (started.current) return
            started.current = true
            load().then(C => setComp(() => C)).catch(() => { started.current = false })
        }
        const onEvent = (e: Event) => {
            pending.current = { type: e.type, detail: (e as CustomEvent).detail }
            start()
        }
        const onKey = (e: KeyboardEvent) => {
            const type = keyToEvent?.(e)
            if (!type) return
            e.preventDefault()
            pending.current = { type }
            start()
        }
        events.forEach(ev => window.addEventListener(ev, onEvent))
        window.addEventListener('keydown', onKey)

        if (eager?.()) start()
        const w = window as any
        const idle = w.requestIdleCallback
            ? w.requestIdleCallback(start, { timeout: 5000 })
            : window.setTimeout(start, 2500)

        return () => {
            events.forEach(ev => window.removeEventListener(ev, onEvent))
            window.removeEventListener('keydown', onKey)
            if (w.cancelIdleCallback) w.cancelIdleCallback(idle)
            else window.clearTimeout(idle)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [Comp])

    // Los efectos del hijo (sus listeners) ya corrieron: se repite el pedido.
    useEffect(() => {
        if (!Comp || !pending.current) return
        const p = pending.current
        pending.current = null
        window.dispatchEvent(new CustomEvent(p.type, { detail: p.detail }))
    }, [Comp])

    return Comp ? <Comp /> : null
}

/**
 * Sube las capturas que quedaron sin conexión apenas vuelve la señal (y al
 * abrir la app), y muestra cuántas esperan mientras tanto.
 */
function CaptureQueue() {
    const router = useRouter()
    const [n, setN] = useState(0)

    useEffect(() => {
        setN(queuedCount())
        const off = onQueueChange(setN)
        const flush = async () => {
            if (!queuedCount()) return
            const sent = await flushCaptureQueue()
            if (sent > 0) {
                window.dispatchEvent(new CustomEvent('sc:captured'))
                router.refresh()
            }
        }
        flush()
        const onVisible = () => { if (document.visibilityState === 'visible') flush() }
        window.addEventListener('online', flush)
        document.addEventListener('visibilitychange', onVisible)
        return () => {
            off()
            window.removeEventListener('online', flush)
            document.removeEventListener('visibilitychange', onVisible)
        }
    }, [router])

    if (!n) return null
    return (
        <div
            role="status"
            className="fixed z-[70] left-3 bottom-[96px] md:left-auto md:right-6 md:bottom-6 flex items-center gap-2 h-9 px-3 rounded-xl bg-card border border-hairline shadow-xl text-xs text-muted-foreground"
        >
            <CloudOff className="w-3.5 h-3.5" />
            <span><span className="font-mono text-foreground">{n}</span> {n === 1 ? 'captura espera' : 'capturas esperan'} señal</span>
        </div>
    )
}

export function LazyOverlays() {
    return (
        <>
            <CaptureQueue />
            <LazyOverlay
                load={() => import('./CommandPalette').then(m => m.CommandPalette)}
                events={['sc:palette']}
                keyToEvent={e => ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k' ? 'sc:palette' : null)}
            />
            <LazyOverlay
                load={() => import('./QuickCaptureButton').then(m => m.QuickCaptureButton)}
                events={['sc:quick-capture']}
                keyToEvent={e => {
                    const k = e.key.toLowerCase()
                    if ((e.ctrlKey || e.metaKey) && e.shiftKey && k === 'k') return 'sc:quick-capture'
                    if (k === 'c' && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target) && !document.querySelector('[role="dialog"]')) return 'sc:quick-capture'
                    return null
                }}
                eager={() => new URLSearchParams(window.location.search).get('capturar') === '1'}
            />
            <LazyOverlay
                load={() => import('../finances/QuickExpenseButton').then(m => m.QuickExpenseButton)}
                events={['sc:quick-expense']}
                keyToEvent={e => ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'l' ? 'sc:quick-expense' : null)}
            />
        </>
    )
}
