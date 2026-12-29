'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { setAiBudget, type AiSpend } from '@/lib/actions/assistant_brain'
import { Bar } from '@/components/ui/controls'

const usd = (n: number) => `US$ ${n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** Cuánto va gastando la IA este mes y el tope que no puede pasar. */
export function AiSettings({ spend }: { spend: AiSpend }) {
    const router = useRouter()
    const [limit, setLimit] = useState(String(spend.limit))
    const [saving, setSaving] = useState(false)
    const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null)
    const value = Number(limit.replace(',', '.'))

    async function save(e: React.FormEvent) {
        e.preventDefault()
        setSaving(true); setMsg(null)
        const res = await setAiBudget(value).catch(() => ({ ok: false as const, error: 'No hubo respuesta. Probá de nuevo.' }))
        setSaving(false)
        setMsg(res.ok ? { bad: false, text: 'Tope guardado.' } : { bad: true, text: res.error })
        if (res.ok) router.refresh()
    }

    return (
        <div className="space-y-5">
            <div>
                <p className="text-sm flex justify-between gap-3 mb-2"><span>Este mes</span><span className="font-mono">{usd(spend.spent)} de {usd(spend.limit)}</span></p>
                <Bar pct={spend.limit > 0 ? Math.min((spend.spent / spend.limit) * 100, 100) : 100} />
            </div>
            {spend.areas.length > 0 && (
                <dl className="divide-y divide-hairline border-y border-hairline text-sm">
                    {spend.areas.map(a => <div key={a.area} className="flex justify-between gap-3 py-2.5"><dt className="text-muted-foreground first-letter:uppercase">{a.area}</dt><dd className="font-mono">{usd(a.cost)} · {a.calls} {a.calls === 1 ? 'uso' : 'usos'}</dd></div>)}
                </dl>
            )}
            <form onSubmit={save} className="flex items-end gap-2">
                <label className="text-sm">Tope por mes, en dólares
                    <input inputMode="decimal" value={limit} onChange={e => setLimit(e.target.value)} className="mt-1.5 block w-32 h-11 rounded-xl bg-raised border border-hairline px-3 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-amber-400/50" />
                </label>
                <button disabled={saving || !(value >= 0) || limit.trim() === '' || value === spend.limit} className="btn-secondary text-sm">{saving ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Guardar'}</button>
            </form>
            {msg && <p role={msg.bad ? 'alert' : 'status'} className={`text-sm ${msg.bad ? 'text-red-300' : 'text-emerald-300'}`}>{msg.text}</p>}
            <p className="text-xs text-muted-foreground max-w-[60ch]">Es una cuenta hecha con los precios de lista; lo que vale es la factura de Google. Si llegás al tope, el sistema sigue con un modelo gratis hasta el mes que viene.</p>
        </div>
    )
}
