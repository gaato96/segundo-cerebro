'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { triageStaleTask, type StaleTask } from '@/lib/actions/weekly_review'
import { cn } from '@/lib/utils'

type Action = 'soltar' | 'semana' | 'mantener'

const LABEL: Record<Action, string> = {
    soltar: 'Soltar',
    semana: 'Semana que viene',
    mantener: 'Mantener'
}

const DONE: Record<Action, string> = {
    soltar: 'Soltada',
    semana: 'Para el lunes',
    mantener: 'Se queda'
}

/**
 * Paso de la revisión semanal: lo vencido o quieto hace semanas pide una
 * decisión. Si todo lo que entra no saca nada, la semana que viene se repite.
 */
export function StaleTriage({ tasks }: { tasks: StaleTask[] }) {
    const [decided, setDecided] = useState<Record<string, Action>>({})
    const [busy, setBusy] = useState<string | null>(null)
    const [error, setError] = useState('')

    async function decide(id: string, action: Action) {
        setBusy(id)
        setError('')
        const res = await triageStaleTask(id, action).catch(() => ({ error: 'No se pudo guardar.' }))
        setBusy(null)
        if ('error' in res && res.error) return setError(res.error)
        setDecided(d => ({ ...d, [id]: action }))
    }

    if (!tasks.length) {
        return <p className="text-sm text-muted-foreground">No hay nada vencido ni quieto hace semanas. La lista está sana.</p>
    }

    const pending = tasks.filter(t => !decided[t.id]).length

    return (
        <div>
            <p className="font-mono text-xs text-muted-foreground mb-3">
                {pending ? `${pending} por decidir` : 'Todo decidido'}
            </p>
            <ul className="divide-y divide-hairline border-y border-hairline">
                {tasks.map(t => {
                    const d = decided[t.id]
                    return (
                        <li key={t.id} className={cn('py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4', d && 'opacity-55')}>
                            <div className="flex-1 min-w-0">
                                <p className={cn('text-sm', d === 'soltar' && 'line-through')}>{t.title}</p>
                                <p className="font-mono text-[11px] text-muted-foreground mt-0.5">
                                    {t.why === 'vencida' ? `vencida hace ${t.days} ${t.days === 1 ? 'día' : 'días'}` : `sin movimiento hace ${t.days} días`}
                                </p>
                            </div>
                            {d ? (
                                <span className="text-xs text-muted-foreground shrink-0">{DONE[d]}</span>
                            ) : busy === t.id ? (
                                <Loader2 className="w-4 h-4 animate-spin text-muted-foreground shrink-0" />
                            ) : (
                                <div className="flex gap-1.5 shrink-0">
                                    {(Object.keys(LABEL) as Action[]).map(a => (
                                        <button
                                            key={a}
                                            onClick={() => decide(t.id, a)}
                                            disabled={!!busy}
                                            className="h-8 px-2.5 rounded-lg border border-hairline text-xs text-muted-foreground hover:text-foreground hover:bg-raised"
                                        >
                                            {LABEL[a]}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </li>
                    )
                })}
            </ul>
            {error && <p className="text-xs text-red-300 mt-2">{error}</p>}
        </div>
    )
}
