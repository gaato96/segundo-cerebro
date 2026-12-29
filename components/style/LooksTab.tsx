'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import ReactMarkdown from 'react-markdown'
import { Camera, Check as CheckIcon, Loader2, Shirt, Sparkles, X } from 'lucide-react'
import { Panel, SectionLabel, EmptyState } from '@/components/ui/kit'
import { GarmentPhoto } from '@/components/style/GarmentPhoto'
import { askStylist, suggestLooks, wearLook, type StyleData } from '@/lib/actions/style'
import { CLIMATES, OCCASIONS, climateForMonth, type Look } from '@/lib/style'
import { blobToDataUrl, shrinkImage } from '@/lib/image'
import { cn } from '@/lib/utils'
import type { StyleTab } from '@/app/(app)/estilo/page.client'

const NET_ERROR = 'No hubo respuesta. Revisá la conexión y probá de nuevo.'

function Chips<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: readonly { id: T; label: string }[]; label: string }) {
    return (
        <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
            {options.map(o => (
                <button key={o.id} role="radio" aria-checked={value === o.id} onClick={() => onChange(o.id)}
                    className={cn('h-10 px-3.5 rounded-xl border text-sm transition-colors', value === o.id ? 'bg-raised border-[hsl(var(--hairline-strong))] text-foreground' : 'border-hairline text-muted-foreground hover:text-foreground')}>
                    {o.label}
                </button>
            ))}
        </div>
    )
}

export function LooksTab({ data, onGo }: { data: StyleData; onGo: (t: StyleTab) => void }) {
    const router = useRouter()
    const [occasion, setOccasion] = useState<string>('pareja')
    const [climate, setClimate] = useState<string>(climateForMonth(Number(data.today.slice(5, 7))))
    const [note, setNote] = useState('')
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const [result, setResult] = useState<{ looks: Look[]; tip: string | null; occasion: string } | null>(null)
    const [worn, setWorn] = useState<number | null>(null)

    const usable = data.garments.filter(g => g.use_for === 'salir' && g.fit !== 'chica').length
    const byId = new Map(data.garments.map(g => [g.id, g]))

    async function ask() {
        setLoading(true); setError(''); setWorn(null)
        try {
            const res = await suggestLooks({ occasion, climate, note })
            if (res.ok) setResult({ ...res.data, occasion: OCCASIONS.find(o => o.id === occasion)?.label || '' })
            else setError(res.error)
        } catch { setError(NET_ERROR) } finally { setLoading(false) }
    }

    async function wear(i: number) {
        if (!result) return
        setWorn(i)
        const res = await wearLook(result.looks[i].garment_ids, result.occasion).catch(() => ({ ok: false as const, error: NET_ERROR }))
        if (res.ok) router.refresh()
        else { setWorn(null); setError(res.error) }
    }

    return (
        <div className="space-y-8">
            {usable < 2 ? (
                <EmptyState icon={Shirt} title="Primero cargá tu ropa"
                    hint="Con dos o tres prendas para salir ya te puedo armar un look. Mientras tanto podés ver qué conviene comprar."
                    action={<div className="flex flex-wrap justify-center gap-2">
                        <button onClick={() => onGo('ropero')} className="btn-primary text-sm"><Camera className="w-4 h-4" /> Cargar ropa</button>
                        <button onClick={() => onGo('comprar')} className="btn-secondary text-sm">Ver qué comprar</button>
                    </div>} />
            ) : (
                <Panel className="space-y-5">
                    <div><SectionLabel>A dónde vas</SectionLabel><Chips label="Ocasión" value={occasion} onChange={setOccasion} options={OCCASIONS} /></div>
                    <div><SectionLabel>Clima</SectionLabel><Chips label="Clima" value={climate} onChange={setClimate} options={CLIMATES} /></div>
                    <input value={note} onChange={e => setNote(e.target.value)} maxLength={300} className="field" aria-label="Aclaración" placeholder="Algo más: es de noche, hay que caminar, quiero usar la camisa celeste…" />
                    <button onClick={ask} disabled={loading} className="btn-primary text-sm">
                        {loading ? <><Loader2 className="w-4 h-4 animate-spin" /> Mirando tu ropero…</> : <><Sparkles className="w-4 h-4" /> Armame el look</>}
                    </button>
                </Panel>
            )}
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}

            {result && (
                <section className="space-y-4">
                    <SectionLabel>{result.occasion}</SectionLabel>
                    {result.looks.map((l, i) => (
                        <Panel key={i}>
                            <h3 className="text-lg font-semibold">{l.title}</h3>
                            <div className="mt-3 grid grid-cols-3 sm:grid-cols-5 gap-2.5">
                                {l.garment_ids.map(id => byId.get(id)).filter(Boolean).map(g => (
                                    <div key={g!.id}>
                                        <GarmentPhoto g={g!} />
                                        <p className="text-xs mt-1.5 leading-snug">{g!.name}</p>
                                    </div>
                                ))}
                            </div>
                            <p className="text-sm mt-4 max-w-[65ch]">{l.why}</p>
                            {l.details && <p className="text-sm text-muted-foreground mt-1.5 max-w-[65ch]">{l.details}</p>}
                            {l.missing && <p className="text-xs text-muted-foreground mt-3 pt-3 border-t border-hairline">Lo mejoraría: {l.missing}</p>}
                            <button onClick={() => wear(i)} disabled={worn !== null} className="btn-secondary text-sm mt-4">
                                {worn === i ? <><CheckIcon className="w-4 h-4 text-emerald-300" /> Anotado</> : 'Me pongo este'}
                            </button>
                        </Panel>
                    ))}
                    {result.tip && <p className="text-sm text-muted-foreground max-w-[65ch]">{result.tip}</p>}
                </section>
            )}

            <AskStylist />

            {data.worn.length > 0 && (
                <section>
                    <SectionLabel>Lo último que usaste</SectionLabel>
                    <div className="rounded-2xl bg-card border border-hairline divide-y divide-hairline">
                        {data.worn.slice(0, 6).map(w => (
                            <div key={w.id} className="flex gap-4 px-4 py-3 text-sm">
                                <span className="font-mono text-xs text-muted-foreground pt-0.5 shrink-0">{w.date.slice(8, 10)}/{w.date.slice(5, 7)}</span>
                                <span className="min-w-0">
                                    {w.garment_ids.map(id => byId.get(id)?.name).filter(Boolean).join(' + ') || 'Prendas que ya no están'}
                                    {w.occasion && <span className="block text-xs text-muted-foreground">{w.occasion}</span>}
                                </span>
                            </div>
                        ))}
                    </div>
                </section>
            )}
        </div>
    )
}

function AskStylist() {
    const [q, setQ] = useState('')
    const [photo, setPhoto] = useState<string | null>(null)
    const [answer, setAnswer] = useState('')
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(false)
    const fileRef = useRef<HTMLInputElement>(null)

    async function pick(file?: File) {
        if (!file) return
        setError('')
        try { setPhoto(await blobToDataUrl(await shrinkImage(file, 900, 0.78))) } catch (e: any) { setError(e.message) }
        if (fileRef.current) fileRef.current.value = ''
    }
    async function send() {
        const text = q.trim() || (photo ? '¿Qué te parece esto?' : '')
        if (!text) return
        setLoading(true); setError(''); setAnswer('')
        try {
            const res = await askStylist(text, photo)
            if (res.ok) setAnswer(res.data)
            else setError(res.error)
        } catch { setError(NET_ERROR) } finally { setLoading(false) }
    }

    return (
        <section>
            <SectionLabel>Preguntar con una foto</SectionLabel>
            <Panel className="space-y-3">
                <p className="text-sm text-muted-foreground max-w-[60ch]">En el local, antes de pagar, o frente al espejo, antes de salir. Las fotos de acá no se guardan en tu ropero.</p>
                <div className="flex flex-wrap gap-2">
                    {['¿Me lo compro?', '¿Cómo me queda?', '¿Con qué lo combino?'].map(t => (
                        <button key={t} onClick={() => setQ(t)} className={cn('h-9 px-3 rounded-lg border text-xs', q === t ? 'bg-raised border-[hsl(var(--hairline-strong))]' : 'border-hairline text-muted-foreground hover:text-foreground')}>{t}</button>
                    ))}
                </div>
                <textarea value={q} onChange={e => setQ(e.target.value)} rows={2} maxLength={1000} aria-label="Pregunta" placeholder="O escribí tu pregunta…" className="field py-3 resize-none" />
                {photo && (
                    <div className="relative w-28">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={photo} alt="Foto adjunta" className="w-28 rounded-xl border border-hairline" />
                        <button onClick={() => setPhoto(null)} aria-label="Sacar la foto" className="absolute -top-2 -right-2 w-8 h-8 rounded-full bg-card border border-hairline flex items-center justify-center"><X className="w-4 h-4" /></button>
                    </div>
                )}
                <div className="flex flex-wrap gap-2">
                    <input ref={fileRef} type="file" accept="image/*" className="hidden" aria-label="Foto para preguntar" onChange={e => pick(e.target.files?.[0])} />
                    <button onClick={() => fileRef.current?.click()} className="btn-secondary text-sm"><Camera className="w-4 h-4" /> {photo ? 'Cambiar foto' : 'Sumar foto'}</button>
                    <button onClick={send} disabled={loading || (!q.trim() && !photo)} className="btn-secondary text-sm">{loading ? <><Loader2 className="w-4 h-4 animate-spin" /> Mirando…</> : 'Preguntar'}</button>
                </div>
                {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
                {answer && <div role="status" className="prose-note text-[15px] leading-relaxed max-w-[65ch] pt-3 border-t border-hairline"><ReactMarkdown>{answer}</ReactMarkdown></div>}
            </Panel>
        </section>
    )
}
