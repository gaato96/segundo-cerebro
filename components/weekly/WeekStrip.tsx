import Link from 'next/link'
import { ArrowRight, CalendarRange } from 'lucide-react'
import type { WeekContext } from '@/lib/actions/weekly_review'

/**
 * En "Hoy": las metas que te pusiste en la última revisión semanal (para no
 * olvidarlas el martes) y, domingo o lunes, el aviso de que toca revisar.
 */
export function WeekStrip({ week }: { week: WeekContext }) {
    if (!week.goals && !week.pendingReview) return null
    const goals = (week.goals || '').split('\n').map(l => l.replace(/^[-•*\d.)\s]+/, '').trim()).filter(Boolean).slice(0, 3)

    return (
        <section className="rounded-2xl border border-hairline bg-card px-4 py-3.5 md:px-5 flex flex-col md:flex-row md:items-center gap-3 md:gap-6">
            {goals.length > 0 && (
                <div className="flex-1 min-w-0">
                    <p className="label-caps flex items-center gap-2"><CalendarRange className="w-3.5 h-3.5" /> Metas de la semana</p>
                    <ul className="mt-1.5 flex flex-col md:flex-row md:flex-wrap gap-x-5 gap-y-1">
                        {goals.map((g, i) => (
                            <li key={i} className="text-sm flex gap-2 min-w-0">
                                <span className="font-mono text-xs text-muted-foreground pt-px">{i + 1}</span>
                                <span className="truncate">{g}</span>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
            {week.pendingReview && (
                <Link
                    href={`/cierre?tab=semana&semana=${week.pendingReview.weekStart}`}
                    className="btn-secondary text-sm shrink-0 self-start md:self-auto"
                >
                    {goals.length ? 'Revisión semanal pendiente' : 'Toca la revisión semanal · 10 min'} <ArrowRight className="w-4 h-4" />
                </Link>
            )}
        </section>
    )
}
