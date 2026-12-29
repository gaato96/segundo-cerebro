'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Loader2, X } from 'lucide-react'
import { dismissAssistantAction, runAssistantAction } from '@/lib/actions/assistant_brain'
import type { ActionStatus, AssistantAction } from '@/lib/assistantActions'
import { cn } from '@/lib/utils'

const CUT = 'Se cortó la conexión. Reabrí la charla para ver cómo quedó.'

/** Lo que el Copiloto propone hacer. No se ejecuta nada hasta tocar Confirmar. */
export function ActionCards({ messageId, actions, onChange }: { messageId: string; actions: AssistantAction[]; onChange: (actions: AssistantAction[]) => void }) {
    const router = useRouter()
    const [busy, setBusy] = useState<string | null>(null)
    const pending = actions.filter(a => a.status === 'pending')

    async function resolve(targets: AssistantAction[], to: 'done' | 'dismissed') {
        setBusy(targets.length > 1 ? 'all' : targets[0].id)
        let next = actions
        const mark = (id: string, status: ActionStatus, note: string | null = null) => {
            next = next.map(a => a.id === id ? { ...a, status, note } : a)
            onChange(next)
        }
        // De a una: comparten el mismo mensaje guardado.
        for (const a of targets) {
            const res = await (to === 'done' ? runAssistantAction : dismissAssistantAction)(messageId, a.id).catch(() => ({ ok: false as const, error: CUT }))
            if (res.ok) mark(a.id, to)
            else mark(a.id, 'pending', res.error)
        }
        setBusy(null)
        if (to === 'done') router.refresh()
    }

    return (
        <div className="mt-3 max-w-[65ch] rounded-2xl border border-hairline bg-card">
            <ul className="divide-y divide-hairline">
                {actions.map(a => (
                    <li key={a.id} className={cn('flex items-start gap-3 px-4 py-3', a.status === 'dismissed' && 'opacity-50')}>
                        <div className="min-w-0 flex-1">
                            <p className="text-xs text-muted-foreground">{a.label}</p>
                            <p className={cn('text-sm mt-0.5 break-words line-clamp-4', a.status === 'dismissed' && 'line-through')}>{a.title}</p>
                            {a.detail && <p className="font-mono text-xs text-muted-foreground mt-1">{a.detail}</p>}
                            {a.note && a.status === 'pending' && <p role="alert" className="text-xs text-red-300 mt-1">{a.note}</p>}
                        </div>
                        {a.status === 'done' ? <span className="shrink-0 text-xs text-emerald-300 inline-flex items-center gap-1.5 min-h-[40px]"><Check className="w-3.5 h-3.5" /> Hecho</span>
                            : a.status === 'dismissed' ? <span className="shrink-0 text-xs text-muted-foreground min-h-[40px] inline-flex items-center">Descartada</span>
                                : a.status === 'running' && !busy ? <span className="shrink-0 text-xs text-muted-foreground min-h-[40px] inline-flex items-center">Quedó a medias</span>
                                    : <div className="shrink-0 flex items-center">
                                        <button onClick={() => resolve([a], 'dismissed')} disabled={!!busy} aria-label={`Descartar: ${a.title}`} className="w-10 h-10 flex items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-40"><X className="w-4 h-4" /></button>
                                        <button onClick={() => resolve([a], 'done')} disabled={!!busy} className="btn-secondary text-xs min-h-[40px]">{busy === a.id ? <Loader2 className="w-4 h-4 animate-spin" aria-label="Haciendo" /> : 'Confirmar'}</button>
                                    </div>}
                    </li>
                ))}
            </ul>
            {(pending.length > 1 || busy === 'all') && (
                <div className="border-t border-hairline p-3 flex justify-end">
                    <button onClick={() => resolve(pending, 'done')} disabled={!!busy} className="btn-secondary text-sm">
                        {busy === 'all' ? <><Loader2 className="w-4 h-4 animate-spin" /> Haciendo…</> : `Confirmar las ${pending.length}`}
                    </button>
                </div>
            )}
        </div>
    )
}
