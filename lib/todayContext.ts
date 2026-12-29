import { addDaysToDateStr, getWeekStartStr, getLocalDateStr } from '@/lib/utils'
import { quarterOf, planningQuarter, daysSince } from '@/lib/quarter'

/**
 * Avisos de "Hoy" calculados sobre lo que ya trajo today_bundle (migración 030).
 * Son funciones puras: antes cada aviso hacía sus propias consultas.
 */

export interface WeekContext {
    /** Metas que te pusiste en la última revisión, para tenerlas a la vista. */
    goals: string | null
    /** Revisión pendiente: el domingo, la de esta semana; el lunes, la de la anterior. */
    pendingReview: { weekStart: string } | null
}

export function weekContext(rows: any[], today: string): WeekContext {
    const current = getWeekStartStr(today)
    const previous = addDaysToDateStr(current, -7)
    const byWeek = new Map(rows.map(r => [String(r.week_start_date).slice(0, 10), r]))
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

export interface ReplanNudge {
    kind: 'returning' | 'quarter_start' | 'quarter_ending' | 'checkin'
    title: string
    body: string
    cta: string
}

/**
 * Cuándo te avisa el dashboard:
 * - Volviste después de 7+ días sin registrar nada → "modo regreso".
 * - El trimestre que toca planificar no tiene revisión cerrada.
 * - Ya la hiciste, pero pasó un mes → chequeo rápido de progreso.
 */
export function replanNudge(review: { status: string; completed_at: string | null } | null, lastActivity: string | null, today: string): ReplanNudge | null {
    const target = planningQuarter(today)
    const current = quarterOf(today)
    const inactive = daysSince(lastActivity, today)

    if (inactive !== null && inactive >= 7 && review?.status !== 'done') {
        return {
            kind: 'returning',
            title: `Hace ${inactive} días que no registrás nada`,
            body: 'No hace falta ponerse al día con todo. En 20 minutos ordenamos lo que quedó, soltamos lo vencido y armamos un plan chico para lo que queda del trimestre.',
            cta: 'Volver a ordenarme'
        }
    }

    if (!review || review.status !== 'done') {
        const ending = target.year !== current.year || target.quarter !== current.quarter
        return {
            kind: ending ? 'quarter_ending' : 'quarter_start',
            title: ending ? `${current.name} termina en ${current.daysLeft} días` : `Todavía no planificaste ${target.name}`,
            body: ending
                ? `Es el momento de cerrar el trimestre y armar ${target.name} antes de que arranque.`
                : `Quedan ${target.daysLeft} días del trimestre. Revisá cómo venís y decidí en qué enfocarte hasta el ${target.end.slice(8)}/${target.end.slice(5, 7)}.`,
            cta: 'Hacer la replanificación'
        }
    }

    const since = daysSince(review.completed_at ? getLocalDateStr(new Date(review.completed_at)) : null, today)
    if (since !== null && since >= 30 && since % 30 < 7) {
        return {
            kind: 'checkin',
            title: 'Chequeo mensual del trimestre',
            body: `Hiciste la replanificación hace ${since} días. Mirá si los objetivos avanzan al ritmo del calendario.`,
            cta: 'Ver el progreso'
        }
    }
    return null
}
