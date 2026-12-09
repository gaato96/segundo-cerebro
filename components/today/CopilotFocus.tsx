'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { MessageCircleHeart, Loader2, Check, RotateCcw, AlertTriangle } from 'lucide-react'
import { suggestMorningPlan, acceptFocusPlan, type MorningPlanSuggestion } from '@/lib/actions/morning_ritual'

/**
 * El Copiloto arma el foco del día desde "Hoy": mira tus tareas abiertas,
 * objetivos, hábitos y agenda, elige 1 a 3 tareas que ya existen y dice por
 * qué. Se acepta con un toque o se ajusta en "Planificar el día".
 */
export function CopilotFocus({ today }: { today: string }) {
    const router = useRouter()
    const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'saving'>('idle')
    const [plan, setPlan] = useState<MorningPlanSuggestion | null>(null)
    const [error, setError] = useState('')

    async function ask() {
        setState('loading')
        setError('')
        const res = await suggestMorningPlan(today).catch(() => null)
        if (!res || !res.ok) {
            setError(res && !res.ok ? res.error : 'No me pude conectar. Probá de nuevo.')
            setState('idle')
            return
        }
        setPlan(res.data)
        setState('ready')
    }

    async function accept() {
        if (!plan) return
        setState('saving')
        const res = await acceptFocusPlan(today, plan.daily_objective, plan.mit_task_ids).catch(() => ({ error: 'No se pudo guardar.' }))
        if ('error' in res && res.error) {
            setError(res.error)
            setState('ready')
            return
        }
        router.refresh()
    }

    if (state === 'idle' || state === 'loading') {
        return (
            <div className="mt-3">
                <button onClick={ask} disabled={state === 'loading'} className="btn-secondary text-sm">
                    {state === 'loading'
                        ? <><Loader2 className="w-4 h-4 animate-spin" /> Mirando tu día…</>
                        : <><MessageCircleHeart className="w-4 h-4" /> Que el Copiloto lo arme</>}
                </button>
                {error && <p className="text-xs text-red-300 mt-2">{error}</p>}
            </div>
        )
    }

    return (
        <div className="mt-5 rounded-xl border border-hairline bg-background/40 p-4 md:p-5">
            <p className="label-caps flex items-center gap-2"><MessageCircleHeart className="w-3.5 h-3.5" /> Propuesta del Copiloto</p>
            <p className="font-medium mt-2">{plan?.daily_objective}</p>
            {plan?.reasoning && <p className="text-sm text-muted-foreground mt-1">{plan.reasoning}</p>}

            <ol className="mt-4 space-y-2.5">
                {plan?.mits.map((m, i) => (
                    <li key={m.task_id} className="flex gap-3">
                        <span className="font-mono text-xs text-muted-foreground w-4 pt-0.5">{i + 1}</span>
                        <div className="min-w-0">
                            <p className="text-sm">{m.title}</p>
                            {m.reason && <p className="text-xs text-muted-foreground mt-0.5">{m.reason}</p>}
                        </div>
                    </li>
                ))}
            </ol>

            {plan?.warning && (
                <p className="mt-4 text-xs text-red-300 flex gap-2"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" /> {plan.warning}</p>
            )}
            {error && <p className="text-xs text-red-300 mt-3">{error}</p>}

            <div className="mt-5 flex flex-wrap items-center gap-2">
                <button onClick={accept} disabled={state === 'saving'} className="btn-secondary text-sm !border-emerald-400/40">
                    {state === 'saving' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Usar este foco
                </button>
                <button onClick={ask} disabled={state === 'saving'} className="btn-secondary text-sm">
                    <RotateCcw className="w-4 h-4" /> Otra propuesta
                </button>
                <Link href="/ritual" className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-4 decoration-hairline ml-1">
                    Ajustar a mano
                </Link>
            </div>
        </div>
    )
}
