'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Plus, ShoppingBag, Sparkles, X } from 'lucide-react'
import { EmptyState, SectionLabel, Panel } from '@/components/ui/kit'
import { Modal, Field, Bar } from '@/components/ui/controls'
import { addBuy, buildBuyList, deleteBuy, markBought } from '@/lib/actions/style'
import { CATEGORIES, PHASES, type StyleBuy } from '@/lib/style'
import type { ActionResult } from '@/lib/actionResult'
import { formatCurrency } from '@/lib/utils'

export function BuysTab({ buys, hasGarments, budget, today }: { buys: StyleBuy[]; hasGarments: boolean; budget: number | null; today: string }) {
    const router = useRouter()
    const [busy, setBusy] = useState<string | null>(null)
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const [buying, setBuying] = useState<StyleBuy | null>(null)
    const [price, setPrice] = useState('')
    const [adding, setAdding] = useState(false)
    const [confirm, setConfirm] = useState(false)

    const pending = buys.filter(b => !b.bought_at)
    const bought = buys.filter(b => b.bought_at)
    const spentMonth = bought.filter(b => b.bought_at!.slice(0, 7) === today.slice(0, 7)).reduce((s, b) => s + Number(b.price || 0), 0)

    async function run<T>(key: string, fn: () => Promise<ActionResult<T>>): Promise<T | null> {
        setBusy(key); setError(''); setNotice('')
        const res = await fn().catch(() => ({ ok: false as const, error: 'No hubo respuesta. Revisá la conexión y probá de nuevo.' }))
        setBusy(null)
        if (!res.ok) { setError(res.error); return null }
        router.refresh()
        return res.data
    }

    async function build() {
        if (pending.length && !confirm) return setConfirm(true)
        setConfirm(false)
        const r = await run('build', buildBuyList)
        if (r) setNotice(r.adjusted ? 'Lista ajustada a lo que ya tenés.' : hasGarments ? 'La IA no respondió: te dejé la lista base. Podés rehacerla más tarde.' : 'Es la lista base. Cuando cargues tu ropa, rehacela y saco lo que ya tenés.')
    }

    const buildButton = (primary: boolean) => (
        <button onClick={build} disabled={busy === 'build'} className={`${primary ? 'btn-primary' : 'btn-secondary'} text-sm`}>
            {busy === 'build' ? <><Loader2 className="w-4 h-4 animate-spin" /> Armando la lista…</> : <><Sparkles className="w-4 h-4" /> {confirm ? 'Sí, reemplazar lo pendiente' : pending.length ? 'Rehacer según mi ropero' : 'Armar mi lista'}</>}
        </button>
    )

    return (
        <div className="space-y-8">
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
            {notice && <p role="status" className="text-sm text-emerald-300">{notice}</p>}

            {buys.length === 0 ? (
                <EmptyState icon={ShoppingBag} title="Todavía no hay lista" hint="Son unas 18 prendas en el estilo que me mostraste, ordenadas por prioridad. No hace falta comprar todo junto." action={buildButton(true)} />
            ) : (
                <Panel className="space-y-3">
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span>Ropero nuevo: <span className="font-mono">{bought.length} de {buys.length}</span></span>
                        {(spentMonth > 0 || budget) && <span className="text-xs text-muted-foreground">Este mes <span className="font-mono">{formatCurrency(spentMonth)}{budget ? ` de ${formatCurrency(budget)}` : ''}</span></span>}
                    </div>
                    <Bar pct={(bought.length / buys.length) * 100} tone="good" />
                    <div className="flex flex-wrap gap-2 pt-1">
                        {buildButton(false)}
                        <button onClick={() => setAdding(true)} className="btn-secondary text-sm"><Plus className="w-4 h-4" /> Agregar una</button>
                    </div>
                </Panel>
            )}

            {[1, 2, 3].map(phase => {
                const list = pending.filter(b => b.phase === phase)
                if (!list.length) return null
                return (
                    <section key={phase}>
                        <SectionLabel right={list.length}>{PHASES[phase].label}</SectionLabel>
                        <p className="text-sm text-muted-foreground -mt-1.5 mb-3">{PHASES[phase].hint}</p>
                        <div className="rounded-2xl bg-card border border-hairline divide-y divide-hairline">
                            {list.map(b => (
                                <div key={b.id} className="flex items-start gap-3 pl-4 pr-2 py-3.5">
                                    <div className="flex-1 min-w-0">
                                        <p className="text-[15px] font-medium">{b.name}</p>
                                        {b.why && <p className="text-sm text-muted-foreground mt-0.5 max-w-[60ch]">{b.why}</p>}
                                        {b.look_for && <p className="text-xs text-muted-foreground mt-1.5 max-w-[65ch]"><span className="text-foreground">Mirá:</span> {b.look_for}</p>}
                                    </div>
                                    <button onClick={() => { setBuying(b); setPrice('') }} className="btn-secondary !min-h-9 h-9 !px-3 text-xs shrink-0">Comprada</button>
                                    <button onClick={() => run(b.id, () => deleteBuy(b.id))} disabled={busy === b.id} aria-label={`Sacar ${b.name} de la lista`} className="w-9 h-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground shrink-0"><X className="w-4 h-4" /></button>
                                </div>
                            ))}
                        </div>
                    </section>
                )
            })}

            {bought.length > 0 && (
                <section>
                    <SectionLabel right={bought.length}>Compradas</SectionLabel>
                    <div className="rounded-2xl bg-card border border-hairline divide-y divide-hairline">
                        {bought.map(b => <div key={b.id} className="flex justify-between gap-3 px-4 py-3 text-sm"><span>{b.name}</span><span className="font-mono text-xs text-muted-foreground">{b.price ? formatCurrency(Number(b.price)) : ''}</span></div>)}
                    </div>
                </section>
            )}

            {buying && (
                <Modal title={buying.name} hint="Pasa a tu ropero como prenda nueva para salir." onClose={() => setBuying(null)}>
                    <form className="space-y-4" onSubmit={async e => { e.preventDefault(); if (await run('buy', () => markBought(buying.id, Number(price) || null))) setBuying(null) }}>
                        <Field label="Cuánto salió" hint="Opcional. Es para controlar tu presupuesto de ropa: no se carga en Finanzas."><input type="number" inputMode="numeric" min={0} value={price} onChange={e => setPrice(e.target.value)} className="field font-mono" /></Field>
                        {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
                        <button disabled={busy === 'buy'} className="btn-primary text-sm">Guardar</button>
                    </form>
                </Modal>
            )}
            {adding && <AddBuy onClose={() => setAdding(false)} onAdd={async (n, c) => { if (await run('add', () => addBuy(n, c))) setAdding(false) }} />}
        </div>
    )
}

function AddBuy({ onClose, onAdd }: { onClose: () => void; onAdd: (name: string, category: string) => void }) {
    const [name, setName] = useState('')
    const [category, setCategory] = useState('remera')
    return (
        <Modal title="Agregar a la lista" onClose={onClose}>
            <form className="space-y-4" onSubmit={e => { e.preventDefault(); onAdd(name, category) }}>
                <Field label="Prenda"><input required autoFocus maxLength={80} value={name} onChange={e => setName(e.target.value)} className="field" /></Field>
                <Field label="Tipo"><select value={category} onChange={e => setCategory(e.target.value)} className="field">{CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Field>
                <button className="btn-primary text-sm">Agregar</button>
            </form>
        </Modal>
    )
}
