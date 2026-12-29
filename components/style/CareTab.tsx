'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Bell, Pencil, Plus } from 'lucide-react'
import { SectionLabel, Check, EmptyState } from '@/components/ui/kit'
import { Modal, Field } from '@/components/ui/controls'
import { deleteCare, logCare, saveCare } from '@/lib/actions/style'
import { CARE_IDEAS, careStatus, type CareRoutine } from '@/lib/style'
import type { ActionResult } from '@/lib/actionResult'
import { addDaysToDateStr, cn } from '@/lib/utils'

const every = (n: number) => n === 1 ? 'todos los días' : n % 7 === 0 ? (n === 7 ? 'cada semana' : `cada ${n / 7} semanas`) : `cada ${n} días`

export function CareTab({ care, today }: { care: CareRoutine[]; today: string }) {
    const router = useRouter()
    const [busy, setBusy] = useState<string | null>(null)
    const [error, setError] = useState('')
    const [edit, setEdit] = useState<Partial<CareRoutine> | null>(null)
    const days = Array.from({ length: 14 }, (_, i) => addDaysToDateStr(today, i - 13))
    const ideas = CARE_IDEAS.filter(i => !care.some(c => c.title.toLowerCase() === i.title.toLowerCase()))

    async function run(key: string, fn: () => Promise<ActionResult<true>>) {
        setBusy(key); setError('')
        const res = await fn().catch(() => ({ ok: false as const, error: 'No se guardó. Revisá la conexión.' }))
        if (res.ok) router.refresh()
        else setError(res.error)
        setBusy(null)
        return res.ok
    }

    return (
        <div className="space-y-8">
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
            {care.length === 0 ? <EmptyState icon={Bell} title="Sin rutinas" hint="Agregá una de las sugeridas o creá la tuya." /> : (
                <div className="rounded-2xl bg-card border border-hairline divide-y divide-hairline">
                    {care.map(c => {
                        const s = careStatus(c.last_done, c.every_days, today)
                        const doneToday = c.last_done === today
                        const set = new Set(c.days)
                        return (
                            <div key={c.id} className="flex items-center gap-1 pr-2">
                                <button disabled={busy === c.id} onClick={() => run(c.id, () => logCare(c.id, !doneToday))} aria-pressed={doneToday} aria-label={`${c.title}: ${doneToday ? 'desmarcar hoy' : 'marcar hecho hoy'}`}
                                    className="flex-1 min-w-0 flex items-center gap-3.5 px-4 py-4 text-left hover:bg-raised/50 transition-colors disabled:opacity-60 rounded-2xl">
                                    <Check done={doneToday} />
                                    <span className="flex-1 min-w-0">
                                        <span className="block text-[15px] font-medium">{c.title}</span>
                                        <span className="block text-xs text-muted-foreground mt-0.5">
                                            {every(c.every_days)}{c.reminder_time && ` · aviso ${c.reminder_time.slice(0, 5)}`}
                                        </span>
                                        <span className="flex gap-[3px] mt-2" aria-label="Últimos 14 días">
                                            {days.map(d => <span key={d} className={cn('w-1.5 h-1.5 rounded-full', set.has(d) ? 'bg-emerald-400' : 'bg-raised')} />)}
                                        </span>
                                    </span>
                                    <span className={cn('text-xs text-right shrink-0', doneToday ? 'text-emerald-300' : s.due && s.daysAgo !== null ? 'text-red-300' : 'text-muted-foreground')}>
                                        {doneToday ? 'hecho hoy' : s.label}
                                        {!doneToday && s.daysAgo !== null && <span className="block font-mono text-[11px] text-muted-foreground mt-0.5">hace {s.daysAgo} d</span>}
                                    </span>
                                </button>
                                <button onClick={() => setEdit(c)} aria-label={`Editar ${c.title}`} className="w-10 h-10 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground"><Pencil className="w-4 h-4" /></button>
                            </div>
                        )
                    })}
                </div>
            )}

            <section>
                <SectionLabel>Agregar</SectionLabel>
                <div className="flex flex-wrap gap-2">
                    {ideas.map(i => (
                        <button key={i.title} disabled={busy === i.title} onClick={() => run(i.title, () => saveCare(i))} className="h-10 px-3.5 rounded-xl border border-hairline text-sm text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 disabled:opacity-50">
                            <Plus className="w-3.5 h-3.5" /> {i.title}
                        </button>
                    ))}
                    <button onClick={() => setEdit({ title: '', every_days: 7 })} className="btn-secondary !min-h-10 h-10 text-sm"><Plus className="w-4 h-4" /> Otra</button>
                </div>
            </section>

            {edit && <CareForm initial={edit} today={today} onClose={() => setEdit(null)} run={run} />}
        </div>
    )
}

function CareForm({ initial, today, onClose, run }: { initial: Partial<CareRoutine>; today: string; onClose: () => void; run: (k: string, fn: () => Promise<ActionResult<true>>) => Promise<boolean> }) {
    const [title, setTitle] = useState(initial.title || '')
    const [days, setDays] = useState(String(initial.every_days || 7))
    const [time, setTime] = useState(initial.reminder_time?.slice(0, 5) || '')
    const [last, setLast] = useState('')
    const [confirm, setConfirm] = useState(false)

    async function save(e: React.FormEvent) {
        e.preventDefault()
        const ok = await run('form', async () => {
            const res = await saveCare({ id: initial.id, title, every_days: Number(days), reminder_time: time || null })
            if (res.ok && last && initial.id) return logCare(initial.id, true, last)
            return res
        })
        if (ok) onClose()
    }

    return (
        <Modal title={initial.id ? 'Editar rutina' : 'Nueva rutina'} onClose={onClose}>
            <form onSubmit={save} className="space-y-4">
                <Field label="Qué"><input required maxLength={60} value={title} onChange={e => setTitle(e.target.value)} className="field" placeholder="Ej: Corte de pelo" /></Field>
                <div className="grid grid-cols-2 gap-3">
                    <Field label="Cada cuántos días"><input required type="number" inputMode="numeric" min={1} max={365} value={days} onChange={e => setDays(e.target.value)} className="field font-mono" /></Field>
                    <Field label="Avisarme a las" hint="Opcional"><input type="time" value={time} onChange={e => setTime(e.target.value)} className="field font-mono" /></Field>
                </div>
                {initial.id && <Field label="Anotar una vez anterior" hint="Por ejemplo, la fecha del último corte"><input type="date" max={today} value={last} onChange={e => setLast(e.target.value)} className="field font-mono" /></Field>}
                <div className="flex items-center gap-2 pt-1">
                    <button className="btn-primary text-sm">Guardar</button>
                    {initial.id && <button type="button" onClick={async () => { if (!confirm) return setConfirm(true); if (await run('form', () => deleteCare(initial.id!))) onClose() }} className="btn-secondary text-sm ml-auto">{confirm ? 'Sí, borrar con su historial' : 'Borrar'}</button>}
                </div>
            </form>
        </Modal>
    )
}
