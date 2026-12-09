'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { generateText, parseJSON } from '@/lib/ai'
import { runAction, type ActionResult } from '@/lib/actionResult'
import { buildSystemPrompt } from '@/lib/assistantPersonas'
import { getAssistantContextProfile } from '@/lib/actions/assistant'
import { getLocalDateStr, getLocalDayOfWeek, addDaysToDateStr } from '@/lib/utils'

/**
 * Revisión semanal asistida.
 *
 * `weekly_plans` ya tenía campo `reflection` y nunca se llenaba, porque no había
 * ningún momento que lo pidiera. Esto lo convierte en un ritual con datos reales
 * adelante: qué se cumplió, qué no, y qué hay que SACAR del plan.
 */

/** Lunes de la semana que contiene a `date` (o de la actual). */
export async function getWeekStart(date?: string): Promise<string> {
    const base = date || getLocalDateStr()
    const [y, m, d] = base.split('-').map(Number)
    const dow = new Date(y, m - 1, d).getDay()
    const isoDay = dow === 0 ? 7 : dow
    return addDaysToDateStr(base, 1 - isoDay)
}

function money(n: number): string {
    return `$${Math.round(n).toLocaleString('es-AR')}`
}

/** Resumen duro de la semana: solo números y hechos, sin interpretación. */
export async function buildWeekSummary(weekStart: string) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Unauthorized')

    const weekEnd = addDaysToDateStr(weekStart, 6)
    const uid = user.id
    const q = (table: string) => supabase.from(table).select('*').eq('user_id', uid)

    const [
        doneRes, openRes, habitsRes, logsRes, commitmentsRes,
        trainLogsRes, trainPlanRes, financesRes, journalRes,
        eveningRes, objectivesRes, planRes
    ] = await Promise.all([
        q('tasks').eq('status', 'Done').gte('updated_at', `${weekStart}T00:00:00-03:00`).lte('updated_at', `${weekEnd}T23:59:59-03:00`),
        q('tasks').in('status', ['Todo', 'InProgress']),
        q('habits').eq('is_active', true),
        q('habit_logs').gte('completed_at', `${weekStart}T00:00:00-03:00`).lte('completed_at', `${weekEnd}T23:59:59-03:00`),
        q('daily_commitments').gte('date', weekStart).lte('date', weekEnd),
        q('training_logs').gte('date', weekStart).lte('date', weekEnd),
        q('training_plans').eq('status', 'active').limit(1).maybeSingle(),
        q('finances').eq('month_year', weekStart.slice(0, 7)),
        q('journal_entries').gte('date', weekStart).lte('date', weekEnd),
        q('evening_ritual_logs').gte('date', weekStart).lte('date', weekEnd),
        q('objectives').eq('status', 'Active'),
        q('weekly_plans').eq('week_start_date', weekStart).maybeSingle()
    ])

    const done = doneRes.data || []
    const open = openRes.data || []
    const habits = habitsRes.data || []
    const habitLogs = logsRes.data || []
    const commitments = commitmentsRes.data || []
    const trainLogs = trainLogsRes.data || []
    const trainPlan = trainPlanRes.data
    const finances = financesRes.data || []
    const journal = journalRes.data || []
    const evenings = eveningRes.data || []
    const objectives = objectivesRes.data || []
    const plan = planRes.data

    const today = getLocalDateStr()
    const overdue = open.filter((t: any) => t.due_date && t.due_date < today)

    const habitStats = habits.map((h: any) => {
        const count = habitLogs.filter((l: any) => l.habit_id === h.id).length
        // La meta semanal depende de la frecuencia: un hábito de "2 por semana"
        // medido contra 7 siempre parece un fracaso.
        const target =
            h.frequency_type === 'custom_days' ? (h.frequency_days?.length || 7)
                : h.frequency_type === 'x_per_week' ? (Number(h.frequency_times_per_week) || 3)
                    : h.frequency_type === 'x_per_day' ? 7 * Math.max(Number(h.frequency_times_per_day) || 1, 1)
                        : 7
        return { title: h.title, count, target }
    })

    const commitmentsDone = commitments.filter((c: any) => c.status === 'done').length
    const commitmentsPartial = commitments.filter((c: any) => c.status === 'partial').length
    const commitmentsSkipped = commitments.filter((c: any) => c.status === 'skipped').length

    const moods = journal.filter((j: any) => j.mood).map((j: any) => j.mood)
    const avgMood = moods.length ? Number((moods.reduce((s: number, m: number) => s + m, 0) / moods.length).toFixed(1)) : null

    const income = finances.filter((f: any) => f.type === 'Income').reduce((s: number, f: any) => s + Number(f.amount), 0)
    const expense = finances.filter((f: any) => f.type !== 'Income').reduce((s: number, f: any) => s + Number(f.amount), 0)

    const plannedSessions = trainPlan?.days_per_week || 0

    return {
        weekStart,
        weekEnd,
        tasks: {
            completed: done.length,
            completedTitles: done.slice(0, 12).map((t: any) => t.title),
            open: open.length,
            overdue: overdue.length,
            overdueTitles: overdue.slice(0, 8).map((t: any) => `${t.title} (venció ${t.due_date})`),
            orphans: open.filter((t: any) => !t.objective_id).length
        },
        habits: habitStats,
        commitments: {
            signed: commitments.length,
            done: commitmentsDone,
            partial: commitmentsPartial,
            skipped: commitmentsSkipped,
            failureReasons: commitments
                .filter((c: any) => c.status === 'skipped' && c.reflection)
                .map((c: any) => `"${c.action}" → ${c.reflection}`)
        },
        training: {
            completed: trainLogs.filter((l: any) => l.completed).length,
            planned: plannedSessions,
            ropeMinutes: trainLogs.reduce((s: number, l: any) => s + Number(l.rope_minutes || 0), 0)
        },
        mood: { avg: avgMood, entries: journal.length },
        eveningRituals: evenings.length,
        finances: { monthIncome: income, monthExpense: expense, monthBalance: income - expense },
        objectives: objectives.map((o: any) => ({ title: o.title, progress: o.progress_pct ?? 0, timeframe: o.timeframe })),
        weeklyGoals: plan?.weekly_goals || null,
        existingReview: plan?.ai_review || null,
        existingReflection: plan?.reflection || null
    }
}

export async function getWeeklyReview(weekStart: string) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Unauthorized')

    const { data, error } = await supabase
        .from('weekly_plans')
        .select('*')
        .eq('user_id', user.id)
        .eq('week_start_date', weekStart)
        .maybeSingle()

    if (error) throw error
    return data
}

export async function generateWeeklyReview(weekStart?: string): Promise<ActionResult<any>> {
    return runAction('generateWeeklyReview', () => buildWeeklyReview(weekStart))
}

async function buildWeeklyReview(weekStart?: string) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Unauthorized')

    const start = weekStart || await getWeekStart()
    const [summary, ctxProfile] = await Promise.all([
        buildWeekSummary(start),
        getAssistantContextProfile().catch(() => null)
    ])

    const facts = [
        `Semana del ${summary.weekStart} al ${summary.weekEnd}.`,
        `Tareas: cerró ${summary.tasks.completed}, quedan ${summary.tasks.open} abiertas, ${summary.tasks.overdue} vencidas, ${summary.tasks.orphans} sin objetivo asociado.`,
        summary.tasks.completedTitles.length ? `Cerró: ${summary.tasks.completedTitles.join(' | ')}.` : '',
        summary.tasks.overdueTitles.length ? `Vencidas: ${summary.tasks.overdueTitles.join(' | ')}.` : '',
        `Hábitos: ${summary.habits.map(h => `${h.title} ${h.count}/${h.target}`).join(' | ') || 'ninguno activo'}.`,
        `Compromisos diarios: firmó ${summary.commitments.signed}, cumplió ${summary.commitments.done}, a medias ${summary.commitments.partial}, salteó ${summary.commitments.skipped}.`,
        summary.commitments.failureReasons.length ? `Motivos de los que no cumplió: ${summary.commitments.failureReasons.join(' | ')}.` : '',
        `Entrenamiento: ${summary.training.completed} de ${summary.training.planned} sesiones${summary.training.ropeMinutes ? `, ${summary.training.ropeMinutes} min de soga` : ''}.`,
        `Ánimo promedio: ${summary.mood.avg ?? 'sin datos'} sobre 5 (${summary.mood.entries} entradas de journal).`,
        `Rituales nocturnos completados: ${summary.eveningRituals} de 7.`,
        `Finanzas del mes: ingresos ${money(summary.finances.monthIncome)}, gastos ${money(summary.finances.monthExpense)}, balance ${money(summary.finances.monthBalance)}.`,
        `Objetivos activos: ${summary.objectives.map(o => `${o.title} (${o.progress}%)`).join(' | ') || 'ninguno'}.`,
        summary.weeklyGoals ? `Metas que se había puesto para esta semana: ${summary.weeklyGoals}` : 'No se había puesto metas escritas para la semana.'
    ].filter(Boolean).join('\n')

    const system = buildSystemPrompt('estratega', ctxProfile?.tone_preference)

    const prompt = `
Estos son los datos duros de la semana del usuario:

<semana>
${facts}
</semana>

Hacé la revisión semanal. Reglas:
- Todo lo que digas tiene que apoyarse en un número de arriba. Nada genérico.
- En "recortar" tenés que nombrar algo concreto para ELIMINAR o postergar. Si todo lo que entra no saca nada, la semana que viene se repite el problema.
- "un_cambio" es UNA sola cosa para la semana que viene, chiquita y verificable.
- Si los compromisos vienen fallando por el mismo motivo, nombralo.
- Español rioplatense con voseo. Frases cortas.

Respondé SOLO con este JSON:
{
  "titular": "una frase que resuma la semana, honesta",
  "funciono": ["2 o 3 cosas que si funcionaron, con el dato que lo respalda"],
  "no_funciono": ["2 o 3 cosas que no, con el dato"],
  "patron": "el patrón que se repite y que el usuario probablemente no ve",
  "recortar": ["1 o 2 cosas concretas para sacar del plan"],
  "foco_semana": "el foco unico de la semana que viene",
  "un_cambio": "el unico cambio de sistema a probar, con criterio de exito"
}`.trim()

    const text = await generateText(prompt, { temperature: 0.6, maxOutputTokens: 1200, json: true })
    const review = parseJSON<any>(text)

    const payload = { ...review, generated_at: new Date().toISOString(), summary }

    const { error } = await supabase
        .from('weekly_plans')
        .upsert({
            user_id: user.id,
            week_start_date: start,
            ai_review: payload,
            reviewed_at: new Date().toISOString()
        }, { onConflict: 'user_id,week_start_date' })

    if (error) throw error

    revalidatePath('/cierre')
    revalidatePath('/planner')
    return payload
}

export async function saveWeeklyReflection(weekStart: string, reflection: string, weeklyGoals?: string) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Unauthorized')

    const update: Record<string, any> = {
        user_id: user.id,
        week_start_date: weekStart,
        reflection: reflection || null
    }
    if (weeklyGoals !== undefined) update.weekly_goals = weeklyGoals || null

    const { error } = await supabase
        .from('weekly_plans')
        .upsert(update, { onConflict: 'user_id,week_start_date' })

    if (error) throw error
    revalidatePath('/cierre')
    revalidatePath('/planner')
    revalidatePath('/')
}

/** ¿Hoy es domingo? Se usa para ofrecer la revisión en el momento justo. */
export async function isReviewDay(): Promise<boolean> {
    return getLocalDayOfWeek() === 0
}

// ============================================================
// REVISIÓN GUIADA: soltar lo que no va a pasar y llevar las metas a "Hoy"
// ============================================================

export interface StaleTask {
    id: string
    title: string
    due_date: string | null
    /** Por qué aparece: vencida o sin movimiento hace semanas. */
    why: 'vencida' | 'quieta'
    days: number
}

/**
 * Tareas que piden una decisión: vencidas o sin tocar hace 14 días o más.
 * Las recurrentes quedan afuera (se manejan solas).
 */
export async function getStaleTasks(): Promise<StaleTask[]> {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return []
    const today = getLocalDateStr()
    const twoWeeksAgo = addDaysToDateStr(today, -14)

    const { data } = await supabase
        .from('tasks')
        .select('id, title, due_date, updated_at, is_recurring, recurring_parent_id, parent_task_id')
        .eq('user_id', user.id)
        .in('status', ['Todo', 'InProgress'])
        .is('recurring_parent_id', null)
        .not('is_recurring', 'is', true)
        .or(`due_date.lt.${today},updated_at.lt.${twoWeeksAgo}T00:00:00-03:00`)
        .order('due_date', { ascending: true, nullsFirst: false })
        .limit(30)

    const dayMs = 86_400_000
    const diff = (a: string, b: string) => Math.max(0, Math.round((new Date(`${a}T00:00:00`).getTime() - new Date(`${b}T00:00:00`).getTime()) / dayMs))

    return (data || [])
        .filter((t: any) => !t.parent_task_id)
        .map((t: any) => {
            const due = t.due_date ? String(t.due_date).slice(0, 10) : null
            const overdue = !!due && due < today
            return {
                id: t.id,
                title: t.title,
                due_date: due,
                why: overdue ? 'vencida' : 'quieta',
                days: overdue ? diff(today, due!) : diff(today, String(t.updated_at).slice(0, 10))
            } as StaleTask
        })
        .slice(0, 12)
}

/**
 * Decide qué pasa con una tarea estancada:
 * - soltar: se cancela (sale de todas las listas, queda en el historial).
 * - semana: vuelve al backlog con fecha límite el lunes que viene.
 * - mantener: se queda como está y deja de aparecer acá por dos semanas.
 */
export async function triageStaleTask(id: string, action: 'soltar' | 'semana' | 'mantener') {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'No autorizado' }

    const now = new Date().toISOString()
    const nextMonday = addDaysToDateStr(await getWeekStart(), 7)
    const update =
        action === 'soltar' ? { status: 'Cancelled', updated_at: now }
            : action === 'semana' ? { due_date: nextMonday, planned_date: null, updated_at: now }
                : { updated_at: now, ...(await keepDue(supabase, user.id, id)) }

    const { error } = await supabase.from('tasks').update(update).eq('id', id).eq('user_id', user.id)
    if (error) return { error: error.message }
    revalidatePath('/')
    revalidatePath('/tasks')
    revalidatePath('/cierre')
    return { success: true }
}

/** Mantener una vencida sin moverle la fecha la haría volver mañana: pasa a hoy. */
async function keepDue(supabase: any, uid: string, id: string) {
    const { data } = await supabase.from('tasks').select('due_date').eq('id', id).eq('user_id', uid).maybeSingle()
    const today = getLocalDateStr()
    return data?.due_date && String(data.due_date).slice(0, 10) < today ? { due_date: today } : {}
}

export interface WeekContext {
    /** Metas que te pusiste en la última revisión, para tenerlas a la vista. */
    goals: string | null
    /** Revisión pendiente: el domingo, la de esta semana; el lunes, la de la anterior. */
    pendingReview: { weekStart: string } | null
}

export async function getWeekContext(today: string): Promise<WeekContext> {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { goals: null, pendingReview: null }

    const current = await getWeekStart(today)
    const previous = addDaysToDateStr(current, -7)
    const { data } = await supabase
        .from('weekly_plans')
        .select('week_start_date, weekly_goals, reflection, reviewed_at')
        .eq('user_id', user.id)
        .in('week_start_date', [previous, current])

    const byWeek = new Map((data || []).map((r: any) => [String(r.week_start_date).slice(0, 10), r]))
    const prev = byWeek.get(previous)
    const cur = byWeek.get(current)
    const reviewed = (r: any) => !!(r?.reflection || r?.weekly_goals)

    const [y, m, d] = today.split('-').map(Number)
    const dow = new Date(y, m - 1, d).getDay()
    let pendingReview: WeekContext['pendingReview'] = null
    if (dow === 0 && !reviewed(cur)) pendingReview = { weekStart: current }
    else if (dow === 1 && !reviewed(prev)) pendingReview = { weekStart: previous }

    // El domingo ya se escriben las de la semana que viene: se muestran desde ahí.
    const goals = (dow === 0 && cur?.weekly_goals) ? cur.weekly_goals : prev?.weekly_goals || null
    return { goals: goals ? String(goals).trim() || null : null, pendingReview }
}
