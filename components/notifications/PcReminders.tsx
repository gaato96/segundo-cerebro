'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { buildTodayReminders, type DueReminder } from '@/lib/reminders'
import { getLocalDateStr } from '@/lib/utils'

/**
 * Misma lista que la server action getTodayReminders, pero directo a Supabase
 * (las reglas RLS filtran por usuario). Como server action se metía en la cola
 * de Next: al volver a la pestaña o cambiar de sección, la navegación esperaba
 * a que terminara.
 */
async function getTodayReminders(): Promise<{ today: string; reminders: DueReminder[] }> {
    const supabase = createClient()
    const today = getLocalDateStr()
    // De a una y sin apuro: en paralelo competían con la carga de la pantalla
    // por las pocas conexiones de la base.
    const prefsRes = await supabase.from('notification_prefs').select('enabled, item_reminders').maybeSingle()
    const tasksRes = await supabase.from('tasks')
        .select('id, title, status, due_date, planned_date, reminder_time, is_recurring, recurring_parent_id, parent_task_id')
        .in('status', ['Todo', 'InProgress'])
        .not('reminder_time', 'is', null)
    const habitsRes = await supabase.from('habits')
        .select('id, title, is_active, reminder_time, frequency_type, frequency_days')
        .eq('is_active', true)
        .not('reminder_time', 'is', null)
    const logsRes = await supabase.from('habit_logs')
        .select('habit_id')
        .gte('completed_at', `${today}T00:00:00-03:00`)
    if (tasksRes.error) throw tasksRes.error
    const prefs = prefsRes.data as { enabled?: boolean; item_reminders?: boolean } | null
    if (prefs && (prefs.enabled === false || prefs.item_reminders === false)) return { today, reminders: [] }
    const done = new Set((logsRes.data || []).map((l: any) => l.habit_id))
    return {
        today,
        reminders: buildTodayReminders(tasksRes.data || [], habitsRes.error ? [] : (habitsRes.data as any[]) || [], done, today)
    }
}

/**
 * Vigilante de recordatorios para la PC.
 *
 * Mientras tengas la app abierta en alguna pestaña (aunque esté de fondo o
 * minimizada), mira cada 20 segundos si llegó la hora de una tarea o hábito y
 * muestra una notificación del sistema. No depende del cron del servidor.
 *
 * - Los avisos ya mostrados se guardan por día en localStorage para no repetir.
 * - El tag es el mismo que usa el push del servidor: si llegan los dos, Windows
 *   muestra uno solo.
 * - Avisos atrasados (abriste la compu tarde) salen igual, hasta 3 horas después.
 */

const REFRESH_MS = 2 * 60 * 1000
const TICK_MS = 20 * 1000
const LATE_LIMIT_MIN = 180

function nowMinutesAR(): number {
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hour12: false
    }).formatToParts(new Date())
    const h = Number(parts.find(p => p.type === 'hour')?.value || 0)
    const m = Number(parts.find(p => p.type === 'minute')?.value || 0)
    return (h % 24) * 60 + m
}

function toMinutes(t: string): number {
    const [h, m] = t.split(':').map(Number)
    return h * 60 + m
}

function firedKey(today: string) {
    return `sc-reminders-fired-${today}`
}

function loadFired(today: string): Set<string> {
    try {
        return new Set(JSON.parse(localStorage.getItem(firedKey(today)) || '[]'))
    } catch {
        return new Set()
    }
}

function saveFired(today: string, fired: Set<string>) {
    try {
        localStorage.setItem(firedKey(today), JSON.stringify(Array.from(fired)))
        // Limpia días viejos
        for (let i = localStorage.length - 1; i >= 0; i--) {
            const k = localStorage.key(i)
            if (k && k.startsWith('sc-reminders-fired-') && k !== firedKey(today)) localStorage.removeItem(k)
        }
    } catch { /* sin storage */ }
}

async function show(r: DueReminder) {
    const title = r.kind === 'habit' ? `Hábito: ${r.title}` : `Tarea: ${r.title}`
    const body = r.kind === 'habit'
        ? `Son las ${r.time}. Tocá para abrir y tildarlo.`
        : `Son las ${r.time}. Tocá para abrir tus tareas.`
    const options: NotificationOptions & { renotify?: boolean } = {
        body,
        icon: '/icons/icon-192x192.png',
        badge: '/icons/icon-192x192.png',
        tag: `rem-${r.id}`,
        requireInteraction: true,
        data: { url: r.url }
    }

    try {
        const reg = 'serviceWorker' in navigator
            ? await Promise.race([
                navigator.serviceWorker.getRegistration(),
                new Promise<undefined>(res => setTimeout(() => res(undefined), 1500))
            ])
            : undefined
        if (reg) {
            await reg.showNotification(title, options)
            return
        }
    } catch { /* cae a Notification directa */ }

    const n = new Notification(title, options)
    n.onclick = () => {
        window.focus()
        window.location.href = r.url
        n.close()
    }
}

export function PcReminders() {
    const pathname = usePathname()
    const state = useRef<{ today: string; reminders: DueReminder[]; loadedAt: number }>({
        today: '', reminders: [], loadedAt: 0
    })

    // Al cambiar de página se refresca la lista (por si creaste o tildaste algo).
    useEffect(() => {
        state.current.loadedAt = 0
    }, [pathname])

    useEffect(() => {
        if (typeof window === 'undefined' || !('Notification' in window)) return
        let stopped = false
        let loading = false

        async function refresh() {
            if (loading) return
            loading = true
            try {
                const res = await getTodayReminders()
                state.current = { ...res, loadedAt: Date.now() }
            } catch { /* sin red: se reintenta en el próximo tick */ }
            finally { loading = false }
        }

        async function tick() {
            if (stopped || Notification.permission !== 'granted') return
            if (Date.now() - state.current.loadedAt > REFRESH_MS) await refresh()
            const { today, reminders } = state.current
            if (!today || !reminders.length) return

            const now = nowMinutesAR()
            const fired = loadFired(today)
            let changed = false
            for (const r of reminders) {
                if (fired.has(r.key)) continue
                const diff = now - toMinutes(r.time)
                if (diff < 0) continue
                fired.add(r.key)
                changed = true
                if (diff <= LATE_LIMIT_MIN) await show(r).catch(() => {})
            }
            if (changed) saveFired(today, fired)
        }

        const first = window.setTimeout(tick, 5000)
        const id = window.setInterval(tick, TICK_MS)
        const onFocus = () => { state.current.loadedAt = 0; tick() }
        window.addEventListener('focus', onFocus)
        window.addEventListener('sc:reminders-changed', onFocus)
        return () => {
            stopped = true
            window.clearTimeout(first)
            window.clearInterval(id)
            window.removeEventListener('focus', onFocus)
            window.removeEventListener('sc:reminders-changed', onFocus)
        }
    }, [])

    return null
}
