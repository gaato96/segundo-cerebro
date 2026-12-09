import { getEveningRitual, getEveningRitualStats } from '@/lib/actions/evening_ritual'
import { getDayPlan } from '@/lib/actions/morning_ritual'
import { getWeekStart, getWeeklyReview, getStaleTasks } from '@/lib/actions/weekly_review'
import { addDaysToDateStr } from '@/lib/utils'
import { getAppDay } from '@/lib/actions/day'
import { getExpenseHistory } from '@/lib/actions/expenses'
import { CierrePageClient } from './page.client'

export const dynamic = 'force-dynamic'

const EMPTY_PLAN = { log: null, tasks: [] as any[] }
const EMPTY_RITUAL_STATS = { total: 0, streak: 0, avgRating: null, doneToday: false }

export default async function CierrePage({
    searchParams
}: {
    searchParams: Promise<{ tab?: string; semana?: string }>
}) {
    const { tab, semana } = await searchParams
    // "Hoy" acá es el día lógico: si son las 01:30, el cierre sigue siendo
    // el del día anterior. Antes el sistema ya estaba en el día siguiente y
    // el cierre quedaba imposible de hacer.
    const appDay = await getAppDay()
    const today = appDay.date
    // ?semana=AAAA-MM-DD: el lunes se revisa la semana que terminó, no la que empieza.
    const weekStart = await getWeekStart(semana && /^\d{4}-\d{2}-\d{2}$/.test(semana) ? semana : undefined)

    const [ritual, ritualStats, dayPlan, tomorrowPlan, weeklyPlan, recentExpenses, staleTasks] = await Promise.all([
        getEveningRitual(today).catch(() => null),
        getEveningRitualStats().catch(() => EMPTY_RITUAL_STATS),
        getDayPlan(today).catch(() => EMPTY_PLAN),
        getDayPlan(addDaysToDateStr(today, 1)).catch(() => EMPTY_PLAN),
        getWeeklyReview(weekStart).catch(() => null),
        getExpenseHistory(3).catch(() => null),
        getStaleTasks().catch(() => [])
    ])

    // Lo gastado en el día que se está cerrando, para no irse a dormir sin cargarlo.
    const dayExpenses = recentExpenses
        ? recentExpenses.filter(r => r.date === today && r.type === 'Variable')
        : null
    const daySpend = dayExpenses
        ? { total: dayExpenses.reduce((s, r) => s + r.amount, 0), count: dayExpenses.length }
        : null

    return (
        <CierrePageClient
            ritual={ritual}
            dayPlan={dayPlan}
            tomorrowFocus={tomorrowPlan.log?.daily_objective || null}
            ritualStats={ritualStats}
            weekStart={weekStart}
            weeklyPlan={weeklyPlan}
            initialTab={tab === 'semana' ? 'semana' : 'dia'}
            appDay={appDay}
            daySpend={daySpend}
            staleTasks={staleTasks}
        />
    )
}
