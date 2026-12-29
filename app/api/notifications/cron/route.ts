import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient, hasAdminCredentials } from '@/lib/supabase/admin'
import { sendPushToSubscriptions, isPushConfigured, type PushPayload } from '@/lib/push'
import { getLocalDateStr, getLocalDayOfWeek, addDaysToDateStr } from '@/lib/utils'
import { resolvePlanProgress } from '@/lib/trainingProgress'
import { buildTodayReminders } from '@/lib/reminders'
import { careStatus } from '@/lib/style'
import { openChat, pickSignal, writeOpening } from '@/lib/proactive'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Cron de notificaciones.
 *
 * Se llama cada 15 minutos (ver vercel.json). En cada corrida mira la hora local
 * de Argentina y decide qué avisos vencieron dentro de la ventana.
 *
 * La deduplicación es la tabla notification_log con UNIQUE(user_id, kind, ref_date, ref_id):
 * insertamos PRIMERO y solo mandamos si la inserción ganó. Así dos corridas
 * superpuestas no mandan el mismo aviso dos veces.
 */

const TZ = 'America/Argentina/Buenos_Aires'

/** Minutos desde medianoche en hora local argentina. */
function localMinutesNow(): number {
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false
    }).formatToParts(new Date())
    const h = Number(parts.find(p => p.type === 'hour')?.value || 0)
    const m = Number(parts.find(p => p.type === 'minute')?.value || 0)
    return h * 60 + m
}

/** "HH:MM" o "HH:MM:SS" -> minutos desde medianoche. */
function timeToMinutes(time?: string | null): number | null {
    if (!time) return null
    const [h, m] = String(time).split(':').map(Number)
    if (Number.isNaN(h) || Number.isNaN(m)) return null
    return h * 60 + m
}

/** ¿El horario objetivo cae dentro de esta corrida del cron? */
function isDue(target: string | null | undefined, now: number, windowMin: number): boolean {
    const t = timeToMinutes(target)
    if (t === null) return false
    return now >= t && now < t + windowMin
}

function hhmm(time?: string | null): string {
    return String(time || '').slice(0, 5)
}

/** Días desde el último registro de cualquier cosa (null si nunca registró nada). */
async function daysSinceLastActivity(supabase: any, userId: string, today: string): Promise<number | null> {
    const last = (table: string, col: string, extra?: (q: any) => any) => {
        let q = supabase.from(table).select(col).eq('user_id', userId)
        if (extra) q = extra(q)
        return q.order(col, { ascending: false }).limit(1)
    }
    const results = await Promise.all([
        last('habit_logs', 'completed_at', q => q.eq('auto', false)),
        last('morning_ritual_logs', 'date'),
        last('evening_ritual_logs', 'date'),
        last('journal_entries', 'date'),
        last('finances', 'created_at'),
        last('mental_notes', 'created_at'),
        last('daily_commitments', 'updated_at'),
        last('tasks', 'updated_at', q => q.eq('status', 'Done'))
    ])
    const dates = results
        .map((r: any) => {
            const row = r.data?.[0]
            const v = row && Object.values(row)[0]
            if (!v) return null
            const s = String(v)
            return s.length > 10 ? getLocalDateStr(new Date(s)) : s
        })
        .filter(Boolean) as string[]
    if (!dates.length) return null
    const lastDate = dates.sort().pop()!
    const [y1, m1, d1] = lastDate.split('-').map(Number)
    const [y2, m2, d2] = today.split('-').map(Number)
    return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000)
}

export async function GET(req: NextRequest) {
    // --- Autenticación ---
    const secret = process.env.CRON_SECRET
    const authHeader = req.headers.get('authorization')
    const isVercelCron = req.headers.get('x-vercel-cron') !== null

    if (!isVercelCron) {
        if (!secret) {
            return NextResponse.json(
                { error: 'CRON_SECRET no está configurado. Agregalo a las variables de entorno.' },
                { status: 500 }
            )
        }
        if (authHeader !== `Bearer ${secret}`) {
            return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
        }
    }

    if (!hasAdminCredentials()) {
        return NextResponse.json(
            { error: 'Falta SUPABASE_SERVICE_ROLE_KEY: el cron no puede leer datos de los usuarios.' },
            { status: 500 }
        )
    }
    if (!isPushConfigured()) {
        return NextResponse.json({ error: 'Faltan las claves VAPID.' }, { status: 500 })
    }

    const windowMin = Math.min(Math.max(Number(req.nextUrl.searchParams.get('window') || 15), 1), 60)
    // dry=1 muestra qué mandaría sin mandar ni dejar rastro; force=proactive no espera a las 18:30.
    const dryRun = req.nextUrl.searchParams.get('dry') === '1'
    const forceProactive = req.nextUrl.searchParams.get('force') === 'proactive'

    const supabase = createAdminClient()
    const now = localMinutesNow()
    const today = getLocalDateStr()
    const dow = getLocalDayOfWeek()
    const isoDay = dow === 0 ? 7 : dow
    const isSunday = dow === 0

    const { data: prefsList, error: prefsError } = await supabase
        .from('notification_prefs')
        .select('*')
        .eq('enabled', true)

    if (prefsError) {
        return NextResponse.json({ error: prefsError.message }, { status: 500 })
    }

    const report: any[] = []

    for (const prefs of prefsList || []) {
        const userId = prefs.user_id
        const due: { kind: string; refId: string; payload: PushPayload; prepare?: () => Promise<PushPayload> }[] = []

        // ---------- Datos del usuario ----------
        const q = (table: string) => supabase.from(table).select('*').eq('user_id', userId)

        const [commitRes, tasksRes, habitsRes, habitLogsRes, planRes, trainLogsRes, eveningRes, careRes] =
            await Promise.all([
                q('morning_ritual_logs').eq('date', today).maybeSingle(),
                q('tasks').in('status', ['Todo', 'InProgress']),
                q('habits').eq('is_active', true),
                q('habit_logs').gte('completed_at', `${today}T00:00:00-03:00`),
                q('training_plans').eq('status', 'active').order('start_date', { ascending: false }).limit(1).maybeSingle(),
                q('training_logs').limit(200),
                q('evening_ritual_logs').eq('date', today).maybeSingle(),
                supabase.from('care_routines').select('id, title, every_days, reminder_time, care_logs(date)')
                    .eq('user_id', userId).not('reminder_time', 'is', null)
                    .order('date', { referencedTable: 'care_logs', ascending: false }).limit(1, { referencedTable: 'care_logs' })
            ])

        const dayPlan = commitRes.data
        const openTasks = tasksRes.data || []
        const habits = habitsRes.data || []
        const habitLogs = habitLogsRes.data || []
        const plan = planRes.data
        const trainLogs = trainLogsRes.data || []
        const eveningDone = Boolean(eveningRes.data)

        const overdue = openTasks.filter((t: any) => t.due_date && t.due_date < today)
        const todayTasks = openTasks.filter((t: any) =>
            t.planned_date === today || (!t.planned_date && t.due_date && t.due_date <= today)
        )
        const doneHabitIds = new Set(habitLogs.map((l: any) => l.habit_id))
        const pendingHabits = habits.filter((h: any) => !doneHabitIds.has(h.id))

        // ¿Toca entrenar hoy y todavía no lo registró?
        // La semana la resuelve lib/trainingProgress, igual que la página y el
        // copiloto: si el plan quedó trabado en la semana 1, el aviso tiene que
        // ser de la semana 1 y no de la que diga el calendario.
        let trainingToday: { title: string; weekNumber: number; dayIndex: number } | null = null
        if (plan) {
            const weeks = plan.plan_data?.weeks || []
            const progress = resolvePlanProgress(plan, trainLogs, today)
            const weekNumber = progress.currentWeek
            if (!progress.finished && today >= plan.start_date) {
                const week = weeks.find((w: any) => w.week === weekNumber)
                const day = week?.days?.find((d: any) => d.day_iso === isoDay)
                if (day) {
                    const resolved = trainLogs.some(
                        (l: any) => l.week_number === weekNumber && l.day_index === day.index && (l.completed || l.skipped)
                    )
                    if (!resolved) trainingToday = { title: day.title, weekNumber, dayIndex: day.index }
                }
            }
        }

        // ---------- 2. Briefing de la mañana ----------
        if (prefs.morning_briefing && isDue(prefs.morning_time, now, windowMin)) {
            const lines: string[] = []
            if (dayPlan?.daily_objective) {
                lines.push(`Foco: ${dayPlan.daily_objective}`)
            } else {
                lines.push('Todavía no planificaste el día.')
            }
            if (todayTasks.length) lines.push(`${todayTasks.length} tarea${todayTasks.length > 1 ? 's' : ''} para hoy`)
            if (pendingHabits.length) lines.push(`${pendingHabits.length} hábito${pendingHabits.length > 1 ? 's' : ''} pendiente${pendingHabits.length > 1 ? 's' : ''}`)
            if (trainingToday) lines.push(`Entrenás: ${trainingToday.title}`)
            if (prefs.overdue_tasks && overdue.length) lines.push(`⚠ ${overdue.length} vencida${overdue.length > 1 ? 's' : ''}`)

            due.push({
                kind: 'morning',
                refId: '',
                payload: {
                    title: 'Tu día en una pantalla',
                    body: lines.join(' · '),
                    url: '/ritual',
                    tag: 'morning'
                }
            })
        }

        // ---------- 3. Entrenamiento que sigue sin hacerse ----------
        if (prefs.training_reminder && trainingToday && isDue('18:00', now, windowMin)) {
            due.push({
                kind: 'training',
                refId: `${trainingToday.weekNumber}-${trainingToday.dayIndex}`,
                payload: {
                    title: 'Todavía no entrenaste',
                    body: `${trainingToday.title}. Si no llegás con la sesión entera, hacé la entrada en calor y el primer ejercicio.`,
                    url: '/entrenamiento',
                    tag: 'training'
                }
            })
        }

        // ---------- 4. Ritual nocturno ----------
        if (prefs.evening_ritual && !eveningDone && isDue(prefs.evening_time, now, windowMin)) {
            due.push({
                kind: 'evening',
                refId: '',
                payload: {
                    title: 'Cerrá el día',
                    body: 'Mirá cómo salió el foco, pasá lo pendiente a mañana y anotá la victoria. Son 3 minutos.',
                    url: '/cierre',
                    tag: 'evening',
                    requireInteraction: true
                }
            })
        }

        // ---------- 5. Revisión semanal (domingos) ----------
        if (prefs.weekly_review && isSunday && isDue(prefs.weekly_review_time, now, windowMin)) {
            due.push({
                kind: 'weekly_review',
                refId: '',
                payload: {
                    title: 'Revisión de la semana',
                    body: 'Diez minutos para ver qué funcionó, qué no, y qué hay que sacar del plan.',
                    url: '/cierre?tab=semana',
                    tag: 'weekly'
                }
            })
        }

        // ---------- 6. Regreso después de días sin registrar ----------
        // A las 13:30, cuando termina el trabajo. A los 3, 5 y 7 días, y
        // después una vez por semana: insistir todos los días es la forma
        // más rápida de que silencies las notificaciones.
        if (prefs.return_nudge !== false && isDue('13:30', now, windowMin)) {
            const inactive = await daysSinceLastActivity(supabase, userId, today)
            if (inactive !== null && inactive >= 3 && ([3, 5, 7].includes(inactive) || inactive % 7 === 0)) {
                const long = inactive >= 7
                due.push({
                    kind: 'return',
                    refId: String(inactive),
                    payload: {
                        title: long ? `Hace ${inactive} días que no pasás por acá` : 'Volvé con algo chico',
                        body: long
                            ? 'No hace falta ponerse al día. 20 minutos de replanificación y arrancás limpio.'
                            : 'Hoy alcanza con una cosa: tildá un hábito o anotá lo que tenés en la cabeza en el Inbox.',
                        url: long ? '/replan' : '/',
                        tag: 'return'
                    }
                })
            }
        }

        // ---------- 7. Recordatorios con hora de tareas y hábitos ----------
        // Para que lleguen a horario el cron tiene que correr seguido (cada 5
        // minutos, ver migración 027). Con la app abierta en la PC, además,
        // avisa components/notifications/PcReminders con el mismo tag.
        if (prefs.item_reminders !== false) {
            const items = buildTodayReminders(openTasks, habits, doneHabitIds, today)
            for (const r of items) {
                if (!isDue(r.time, now, windowMin)) continue
                due.push({
                    kind: r.kind === 'habit' ? 'habit_reminder' : 'task_reminder',
                    refId: r.key,
                    payload: {
                        title: r.kind === 'habit' ? `Hábito: ${r.title}` : `Tarea: ${r.title}`,
                        body: r.kind === 'habit'
                            ? `Son las ${r.time}. Tocá para abrir y tildarlo.`
                            : `Son las ${r.time}. Tocá para abrir tus tareas.`,
                        url: r.url,
                        tag: `rem-${r.id}`,
                        requireInteraction: true
                    }
                })
            }
        }

        // ---------- 8. Cuidado personal (módulo Estilo) ----------
        for (const c of (careRes.data || []) as any[]) {
            const status = careStatus(c.care_logs?.[0]?.date ?? null, c.every_days, today)
            if (!status.due || !isDue(c.reminder_time, now, windowMin)) continue
            due.push({
                kind: 'care',
                refId: c.id,
                payload: { title: c.title, body: status.daysAgo ? `La última vez fue hace ${status.daysAgo} días. Tocá para marcarlo.` : 'Toca hoy. Tocá para marcarlo.', url: '/estilo?tab=cuidado', tag: `care-${c.id}` }
            })
        }

        // ---------- 9. El Copiloto escribe primero ----------
        if (prefs.proactive !== false && (forceProactive || isDue('18:30', now, windowMin))) {
            const signal = await pickSignal(supabase, userId, today).catch(e => { console.error('[proactivo]', e); return null })
            if (signal) due.push({
                kind: 'proactive',
                refId: signal.key,
                payload: { title: signal.title, body: signal.fallback, url: '/asistente', tag: 'proactive' },
                // La IA redacta recién cuando el aviso quedó reservado: así no se paga dos veces.
                prepare: async () => {
                    const body = await writeOpening(supabase, userId, signal)
                    const chat = await openChat(supabase, userId, signal, body)
                    return { title: signal.title, body, url: chat ? `/asistente?sesion=${chat}` : '/asistente', tag: 'proactive' }
                }
            })
        }

        if (!due.length) continue

        // ---------- Envío ----------
        const { data: subs } = await supabase
            .from('push_subscriptions')
            .select('id, endpoint, p256dh, auth')
            .eq('user_id', userId)

        if (!subs?.length) continue

        for (const item of due) {
            if (dryRun) {
                report.push({ userId, kind: item.kind, dryRun: true, body: item.payload.body })
                continue
            }
            // Reservamos el aviso antes de mandarlo: si ya existe, otra corrida lo tomó.
            const { data: claimed } = await supabase
                .from('notification_log')
                .insert({
                    user_id: userId,
                    kind: item.kind,
                    ref_date: today,
                    ref_id: item.refId,
                    title: item.payload.title,
                    body: item.payload.body
                })
                .select('id')
                .maybeSingle()

            if (!claimed) continue          // duplicado, ya se mandó

            const payload = item.prepare ? await item.prepare() : item.payload
            const result = await sendPushToSubscriptions(subs, payload)

            if (result.expired.length) {
                await supabase.from('push_subscriptions').delete().in('endpoint', result.expired)
            }
            await supabase
                .from('notification_log')
                .update({ delivered: result.delivered, body: payload.body })
                .eq('id', claimed.id)

            report.push({
                userId,
                kind: item.kind,
                delivered: result.delivered,
                expired: result.expired.length,
                errors: result.errors
            })
        }
    }

    return NextResponse.json({
        ok: true,
        localTime: `${String(Math.floor(now / 60)).padStart(2, '0')}:${String(now % 60).padStart(2, '0')}`,
        date: today,
        windowMin,
        dryRun,
        usersChecked: prefsList?.length || 0,
        sent: report
    })
}
