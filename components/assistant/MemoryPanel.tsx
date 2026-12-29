'use client'

import { useEffect, useState } from 'react'
import { BookOpen, Loader2, Trash2 } from 'lucide-react'
import { addMemory, deleteMemory, learnFromHistory, listMemories, type AssistantMemory } from '@/lib/actions/assistant_brain'

const ORIGIN: Record<string, string> = { charla: 'de una charla', manual: 'lo escribiste vos', repaso: 'de tu diario y charlas' }

/** Lo que el Copiloto recuerda de vos a largo plazo. Todo se puede ver y borrar. */
export function MemoryPanel() {
    const [items, setItems] = useState<AssistantMemory[] | null>(null)
    const [text, setText] = useState('')
    const [busy, setBusy] = useState<string | null>(null)
    const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null)

    async function load() {
        try { setItems(await listMemories()) } catch (e: any) { setItems([]); setMsg({ bad: true, text: `No pude leer la memoria: ${e?.message}` }) }
    }
    useEffect(() => { load() }, [])

    async function run(key: string, fn: () => Promise<{ ok: true; data: any } | { ok: false; error: string }>, done?: (data: any) => string) {
        setBusy(key); setMsg(null)
        const res = await fn().catch(() => ({ ok: false as const, error: 'No hubo respuesta. Probá de nuevo.' }))
        setBusy(null)
        if (!res.ok) { setMsg({ bad: true, text: res.error }); return false }
        if (done) setMsg({ bad: false, text: done(res.data) })
        await load()
        return true
    }

    return (
        <div>
            <p className="text-sm text-muted-foreground max-w-[60ch]">Esto lo tiene presente en todas las charlas, pasen los meses que pasen. Va sumando solo cuando le contás algo importante; vos podés agregar o borrar lo que quieras.</p>
            <form className="flex gap-2 mt-5" onSubmit={async e => { e.preventDefault(); if (text.trim() && await run('add', () => addMemory(text))) setText('') }}>
                <input value={text} onChange={e => setText(e.target.value)} maxLength={400} aria-label="Algo para recordar" placeholder="Ej: los martes juego al fútbol a la noche" className="flex-1 min-w-0 h-11 rounded-xl bg-raised border border-hairline px-3 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400/50" />
                <button disabled={!text.trim() || !!busy} className="btn-secondary text-sm">{busy === 'add' ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Recordar'}</button>
            </form>
            <button onClick={() => run('learn', learnFromHistory, n => n ? `Sumé ${n} ${n === 1 ? 'recuerdo' : 'recuerdos'}. Revisalos y borrá lo que no va.` : 'No encontré nada nuevo para recordar.')} disabled={!!busy} className="btn-secondary text-sm mt-3">
                {busy === 'learn' ? <><Loader2 className="w-4 h-4 animate-spin" /> Leyendo…</> : <><BookOpen className="w-4 h-4" /> Aprender de mi diario y charlas viejas</>}
            </button>
            {msg && <p role={msg.bad ? 'alert' : 'status'} className={`text-sm mt-3 ${msg.bad ? 'text-red-300' : 'text-emerald-300'}`}>{msg.text}</p>}
            {items === null ? <p className="text-sm text-muted-foreground flex gap-2 mt-8"><Loader2 className="w-4 h-4 animate-spin" /> Abriendo la memoria…</p>
                : items.length === 0 ? <p className="text-sm text-muted-foreground mt-8">Todavía no recuerda nada.</p>
                    : <ul className="mt-6 divide-y divide-hairline border-y border-hairline">
                        {items.map(m => (
                            <li key={m.id} className="flex items-start gap-2 py-3">
                                <div className="flex-1 min-w-0"><p className="text-sm break-words">{m.content}</p><p className="text-xs text-muted-foreground mt-1"><span className="font-mono">{m.created_at.slice(8, 10)}/{m.created_at.slice(5, 7)}</span> · {ORIGIN[m.origin] || ''}</p></div>
                                <button onClick={() => run(m.id, () => deleteMemory(m.id))} disabled={!!busy} aria-label={`Olvidar: ${m.content}`} className="w-10 h-10 shrink-0 flex items-center justify-center text-ink-faint hover:text-red-300">{busy === m.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}</button>
                            </li>
                        ))}
                    </ul>}
        </div>
    )
}
