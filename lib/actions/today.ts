'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { getAppDay } from '@/lib/actions/day'
import { syncRecurringTasks } from '@/lib/actions/tasks'
import { addDaysToDateStr, getLocalDateStr, isHabitScheduledForDate, getLocalHour } from '@/lib/utils'
import { planningQuarter } from '@/lib/quarter'
import { weekContext, replanNudge } from '@/lib/todayContext'
import { careStatus } from '@/lib/style'

/**
 * Todo lo que necesita la pantalla "Hoy" en una sola ida a la base.
 * El ciclo del día (Capturar → Planificar → Hacer → Cerrar) se deduce de acá.
 */

export type CycleStep = 'capturar' | 'planificar' | 'hacer' | 'cerrar' | 'cerrado'

export async function getTodayData() {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return null

    // Una sola consulta (función today_bundle, migración 030). Con más de 20 en
    // paralelo y la base en reposo, Supabase tardaba 2 a 5 segundos.
    const load = async () => {
        const target = planningQuarter(getLocalDateStr())
        const { data, error } = await supabase.rpc('today_bundle', { p_year: target.year, p_quarter: target.quarter })
        if (error) throw new Error(error.message)
        return data as any
    }
    let b = await load()
    if (!b) return null
    // Una vez por día: genera las tareas recurrentes y vuelve a leer.
    if (b.last_sync !== b.calendar_date) {
        await syncRecurringTasks(user.id)
        b = await load()
    }

    const today: string = b.date
    const appDay = { date: today, calendarDate: b.calendar_date as string, isAfterMidnight: today !== b.calendar_date, cutoffHour: b.cutoff as number }
    const log = b.ritual
    const allTasks = b.tasks as any[]
    const objTitle = new Map<string, string>((b.objectives as any[]).map(o => [o.id, o.title]))
    const withGoal = (t: any) => ({ ...t, objective_title: t.objective_id ? objTitle.get(t.objective_id) || null : null })

    // Las tareas del foco vienen aparte: pueden estar hechas o planificadas otro día.
    const focusIds: string[] = log?.mit_task_ids || []
    const byId = new Map((b.focus as any[]).map(t => [t.id, t]))
    const focusTasks: any[] = focusIds.map(id => byId.get(id)).filter(Boolean).map(withGoal)
    const focusSet = new Set(focusIds)
    const otherTasks = allTasks.filter(t => !focusSet.has(t.id) && t.status !== 'Done').map(withGoal)

    // Hábitos de hoy con los últimos 7 días (puntitos).
    const logs = b.habit_logs as { habit_id: string; completed_at: string }[]
    const dayOf = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(iso))
    const days = Array.from({ length: 7 }, (_, i) => addDaysToDateStr(today, i - 6))
    const habits = (b.habits as any[])
        .filter((h: any) => isHabitScheduledForDate(h, today))
        .map((h: any) => {
            const mine = logs.filter(l => l.habit_id === h.id).map(l => dayOf(l.completed_at))
            return {
                id: h.id,
                title: h.title,
                icon: h.icon,
                time_of_day: h.time_of_day,
                done_today: mine.includes(today),
                week: days.map(d => mine.includes(d))
            }
        })

    const month = b.month as { type: string; amount: number }[]
    const income = month.filter(f => f.type === 'Income').reduce((s, f) => s + Number(f.amount), 0)
    const expenses = month.filter(f => f.type !== 'Income').reduce((s, f) => s + Number(f.amount), 0)
    const todaySpend = Number(b.spent_today)

    const planned = !!log?.completed_at && (!!log?.daily_objective || focusTasks.length > 0)
    const closed = !!b.closed
    const hour = getLocalHour()
    const inboxCount = Number(b.inbox_count)

    let cycle: CycleStep
    if (closed) cycle = 'cerrado'
    else if (!planned) cycle = inboxCount > 0 ? 'capturar' : 'planificar'
    else if (hour >= 20 || appDay.isAfterMidnight) cycle = 'cerrar'
    else cycle = 'hacer'

    return {
        today,
        appDay,
        cycle,
        planned,
        focus: log?.daily_objective || null,
        focusTasks,
        otherTasks,
        events: b.events as any[],
        habits,
        inbox: { count: inboxCount, latest: b.inbox as any[] },
        money: { todaySpend, balance: income - expenses, hasData: month.length > 0 },
        book: b.book as any,
        // Lo que toca hoy de cuidado personal (módulo Estilo).
        care: (b.care as { id: string; title: string; every_days: number; last_done: string | null }[]).map(c => ({ ...c, ...careStatus(c.last_done, c.every_days, today) })).filter(c => c.due),
        minimal: !!b.minimal,
        routine: b.routine,
        notes: b.sticky as any[],
        week: weekContext(b.weekly, b.calendar_date),
        nudge: replanNudge(b.review, b.last_activity, b.calendar_date)
    }
}

export type TodayData = NonNullable<Awaited<ReturnType<typeof getTodayData>>>

/** Marca o desmarca un hábito en el día lógico. */
export async function toggleHabitToday(habitId: string, done: boolean) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'No autorizado' }
    const { date } = await getAppDay()

    if (done) {
        const { error } = await supabase.from('habit_logs').insert({ habit_id: habitId, user_id: user.id })
        if (error) return { error: error.message }
    } else {
        const { error } = await supabase
            .from('habit_logs')
            .delete()
            .eq('habit_id', habitId)
            .eq('user_id', user.id)
            .gte('completed_at', `${date}T00:00:00-03:00`)
            .lt('completed_at', `${addDaysToDateStr(date, 1)}T00:00:00-03:00`)
        if (error) return { error: error.message }
    }
    revalidatePath('/habits')
    revalidatePath('/')
    return { success: true }
}
