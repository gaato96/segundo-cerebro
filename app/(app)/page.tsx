import { redirect } from 'next/navigation'
import { getTodayData } from '@/lib/actions/today'
import { ReplanNudge } from '@/components/dashboard/ReplanNudge'
import { IdealRoutineWidget } from '@/components/dashboard/IdealRoutineWidget'
import { StickyNotesWidget } from '@/components/dashboard/StickyNotesWidget'
import { TodayView } from '@/components/today/TodayView'
import { FreshGuard } from '@/components/today/FreshGuard'
import { PageShell } from '@/components/ui/kit'
import { WeekStrip } from '@/components/weekly/WeekStrip'

export const dynamic = 'force-dynamic'

/**
 * Hoy: una cosa a la vez. El foco iluminado, la línea del día y lo demás en
 * silencio. El indicador de arriba dice en qué parte del ciclo estás.
 */
export default async function TodayPage() {
    const data = await getTodayData()
    if (!data) redirect('/login')
    const { nudge, week, minimal } = data

    return (
        <PageShell wide>
            <FreshGuard renderedAt={Date.now()} />
            {nudge && <div className="mb-6"><ReplanNudge nudge={nudge} /></div>}
            {(week.goals || week.pendingReview) && <div className="mb-6"><WeekStrip week={week} /></div>}
            <TodayView data={data} minimal={minimal} />
            {!minimal && <div className="mt-8"><IdealRoutineWidget routine={data.routine} /></div>}
            {!minimal && <div className="mt-8"><StickyNotesWidget initialNotes={data.notes} /></div>}
        </PageShell>
    )
}
