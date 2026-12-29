'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Camera, Loader2, Plus, Shirt } from 'lucide-react'
import { EmptyState, SectionLabel } from '@/components/ui/kit'
import { Modal, Field, Segmented, StatStrip } from '@/components/ui/controls'
import { GarmentPhoto } from '@/components/style/GarmentPhoto'
import { deleteGarment, readGarmentPhoto, saveGarment, type GarmentDraft } from '@/lib/actions/style'
import { CATEGORIES, type Condition, type Fit, type Garment, type UseFor } from '@/lib/style'
import { blobToDataUrl, shrinkImage } from '@/lib/image'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'

const EMPTY: GarmentDraft = { name: '', category: 'remera', color: null, use_for: 'salir', condition: 'buena', fit: 'bien', notes: null }
type Read = { blob: Blob; url: string; draft: GarmentDraft; warning?: string }

/** Achica la foto y le pide la ficha a la IA. Si la IA falla, se completa a mano. */
async function readPhoto(file: File): Promise<Read> {
    const blob = await shrinkImage(file, 900, 0.8)
    const url = await blobToDataUrl(blob)
    const res = await readGarmentPhoto(url).catch(() => null)
    return res?.ok ? { blob, url, draft: res.data } : { blob, url, draft: EMPTY, warning: 'No pude leer la foto sola. Completá los datos a mano.' }
}

export function WardrobeTab({ garments, userId }: { garments: Garment[]; userId: string }) {
    const router = useRouter()
    const [filter, setFilter] = useState<'salir' | 'casa' | 'baja'>('salir')
    const [files, setFiles] = useState<File[]>([])
    const [form, setForm] = useState<Garment | 'new' | null>(null)
    const fileRef = useRef<HTMLInputElement>(null)

    const count = (u: UseFor) => garments.filter(g => g.use_for === u).length
    const shown = garments.filter(g => g.use_for === filter)
    const small = garments.filter(g => g.fit === 'chica' && g.use_for !== 'baja').length

    return (
        <div className="space-y-6">
            <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" aria-label="Fotos de ropa" onChange={e => { setFiles(Array.from(e.target.files || []).slice(0, 30)); e.target.value = '' }} />
            <div className="flex flex-wrap gap-2">
                <button onClick={() => fileRef.current?.click()} className="btn-primary text-sm"><Camera className="w-4 h-4" /> Cargar fotos</button>
                <button onClick={() => setForm('new')} className="btn-secondary text-sm"><Plus className="w-4 h-4" /> Sin foto</button>
            </div>

            {garments.length === 0 ? (
                <EmptyState icon={Shirt} title="Tu ropero está vacío" hint="Estirá la prenda sobre la cama, con luz, y sacale una foto. Podés elegir varias juntas: las revisamos de a una." />
            ) : (
                <>
                    <StatStrip items={[
                        { label: 'Para salir', value: count('salir') },
                        { label: 'Entrecasa', value: count('casa') },
                        { label: 'Gastadas', value: garments.filter(g => g.condition === 'gastada').length },
                        { label: 'Te quedan chicas', value: small }
                    ]} />
                    <Segmented value={filter} onChange={setFilter} options={[
                        { id: 'salir', label: 'Para salir', count: count('salir') },
                        { id: 'casa', label: 'Entrecasa', count: count('casa') },
                        { id: 'baja', label: 'Donar o tirar', count: count('baja') }
                    ]} />
                    {shown.length === 0 && <p className="text-sm text-muted-foreground">Nada en este grupo.</p>}
                    {CATEGORIES.map(c => {
                        const list = shown.filter(g => g.category === c.id)
                        if (!list.length) return null
                        return (
                            <section key={c.id}>
                                <SectionLabel right={list.length}>{c.plural}</SectionLabel>
                                <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-3">
                                    {list.map(g => (
                                        <button key={g.id} onClick={() => setForm(g)} className="text-left group">
                                            <GarmentPhoto g={g} className="group-hover:border-[hsl(var(--hairline-strong))]" />
                                            <span className="block text-xs mt-1.5 leading-snug">{g.name}</span>
                                            <span className="block text-[11px] text-muted-foreground mt-0.5">
                                                {[g.fit !== 'bien' && `queda ${g.fit}`, g.condition === 'gastada' && 'gastada', g.wear_count > 0 && `${g.wear_count} ${g.wear_count === 1 ? 'uso' : 'usos'}`].filter(Boolean).join(' · ')}
                                            </span>
                                        </button>
                                    ))}
                                </div>
                            </section>
                        )
                    })}
                </>
            )}

            {files.length > 0 && <PhotoQueue files={files} userId={userId} onClose={() => { setFiles([]); router.refresh() }} />}
            {form && (
                <Modal title={form === 'new' ? 'Nueva prenda' : 'Editar prenda'} onClose={() => setForm(null)}>
                    <GarmentForm initial={form === 'new' ? EMPTY : form} photo={form === 'new' ? null : form.photo_url}
                        onSave={async d => {
                            const res = await saveGarment(d, form === 'new' ? {} : { id: form.id })
                            if (res.ok) { setForm(null); router.refresh() }
                            return res.ok ? null : res.error
                        }}
                        onDelete={form === 'new' ? undefined : async () => {
                            const res = await deleteGarment(form.id)
                            if (res.ok) { setForm(null); router.refresh() }
                            return res.ok ? null : res.error
                        }} />
                </Modal>
            )}
        </div>
    )
}

/** Revisa las fotos de a una. Mientras corregís una, la siguiente ya se está leyendo. */
function PhotoQueue({ files, userId, onClose }: { files: File[]; userId: string; onClose: () => void }) {
    const [i, setI] = useState(0)
    const [item, setItem] = useState<Read | null>(null)
    const [error, setError] = useState('')
    const jobs = useRef(new Map<number, Promise<Read>>())

    const job = (n: number) => {
        if (!jobs.current.has(n)) {
            const p = readPhoto(files[n])
            p.catch(() => {})
            jobs.current.set(n, p)
        }
        return jobs.current.get(n)!
    }

    useEffect(() => {
        let live = true
        setItem(null); setError('')
        job(i).then(r => {
            if (!live) return
            setItem(r)
            if (i + 1 < files.length) job(i + 1)
        }).catch(e => { if (live) setError(e?.message || 'No pude leer esa foto.') })
        return () => { live = false }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [i])

    const next = () => { jobs.current.delete(i); i + 1 < files.length ? setI(i + 1) : onClose() }

    async function save(d: GarmentDraft) {
        const path = `${userId}/${crypto.randomUUID()}.jpg`
        const storage = createClient().storage.from('ropero')
        const { error: upErr } = await storage.upload(path, item!.blob, { contentType: 'image/jpeg', cacheControl: '31536000' })
        if (upErr) return `No se pudo subir la foto: ${upErr.message}`
        const res = await saveGarment(d, { photoPath: path }).catch(() => ({ ok: false as const, error: 'No se guardó. Revisá la conexión.' }))
        if (!res.ok) { await storage.remove([path]); return res.error }
        next()
        return null
    }

    return (
        <Modal title={files.length > 1 ? `Prenda ${i + 1} de ${files.length}` : 'Nueva prenda'} hint="Fijate sobre todo cómo te queda: eso no lo puedo ver en la foto." onClose={onClose}>
            {error ? (
                <div className="space-y-4"><p role="alert" className="text-sm text-red-300">{error}</p><button onClick={next} className="btn-secondary text-sm">Seguir</button></div>
            ) : !item ? (
                <p role="status" className="text-sm text-muted-foreground flex items-center gap-2 py-10 justify-center"><Loader2 className="w-4 h-4 animate-spin" /> Mirando la prenda…</p>
            ) : (
                <GarmentForm key={i} initial={item.draft} photo={item.url} warning={item.warning} onSave={save} onSkip={next} />
            )}
        </Modal>
    )
}

function Choice<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: { id: T; label: string }[] }) {
    return (
        <div>
            <p className="label-caps mb-1.5">{label}</p>
            <div role="radiogroup" aria-label={label} className="grid grid-cols-3 gap-2">
                {options.map(o => (
                    <button key={o.id} type="button" role="radio" aria-checked={value === o.id} onClick={() => onChange(o.id)}
                        className={cn('min-h-[44px] px-2 rounded-xl border text-sm', value === o.id ? 'bg-raised border-[hsl(var(--hairline-strong))]' : 'border-hairline text-muted-foreground hover:text-foreground')}>{o.label}</button>
                ))}
            </div>
        </div>
    )
}

function GarmentForm({ initial, photo, warning, onSave, onDelete, onSkip }: {
    initial: GarmentDraft; photo?: string | null; warning?: string
    onSave: (d: GarmentDraft) => Promise<string | null>; onDelete?: () => Promise<string | null>; onSkip?: () => void
}) {
    const [d, setD] = useState<GarmentDraft>({ name: initial.name, category: initial.category, color: initial.color, use_for: initial.use_for, condition: initial.condition, fit: initial.fit, notes: initial.notes })
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState(warning || '')
    const [confirm, setConfirm] = useState(false)
    const set = (p: Partial<GarmentDraft>) => setD(x => ({ ...x, ...p }))

    async function run(fn: () => Promise<string | null>) {
        setBusy(true); setError('')
        const err = await fn().catch(() => 'No se guardó. Revisá la conexión.')
        if (err) { setError(err); setBusy(false) }
    }

    return (
        <form onSubmit={e => { e.preventDefault(); run(() => onSave(d)) }} className="space-y-4">
            <div className="flex gap-4">
                {photo && <div className="w-28 shrink-0"><GarmentPhoto g={{ name: d.name, photo_url: photo }} /></div>}
                <div className="flex-1 min-w-0 space-y-3">
                    <Field label="Prenda"><input required maxLength={80} value={d.name} onChange={e => set({ name: e.target.value })} className="field" placeholder="Ej: Remera negra lisa" /></Field>
                    <div className="grid grid-cols-2 gap-2">
                        <Field label="Tipo"><select value={d.category} onChange={e => set({ category: e.target.value })} className="field">{CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Field>
                        <Field label="Color"><input maxLength={40} value={d.color || ''} onChange={e => set({ color: e.target.value })} className="field" /></Field>
                    </div>
                </div>
            </div>
            <Choice<Fit> label="Cómo te queda" value={d.fit} onChange={fit => set({ fit })} options={[{ id: 'chica', label: 'Chica' }, { id: 'bien', label: 'Bien' }, { id: 'grande', label: 'Grande' }]} />
            <Choice<Condition> label="Estado" value={d.condition} onChange={condition => set({ condition })} options={[{ id: 'nueva', label: 'Nueva' }, { id: 'buena', label: 'Buena' }, { id: 'gastada', label: 'Gastada' }]} />
            <Choice<UseFor> label="Para qué" value={d.use_for} onChange={use_for => set({ use_for })} options={[{ id: 'salir', label: 'Salir' }, { id: 'casa', label: 'Entrecasa' }, { id: 'baja', label: 'Donar o tirar' }]} />
            <Field label="Nota"><input maxLength={300} value={d.notes || ''} onChange={e => set({ notes: e.target.value })} className="field" /></Field>
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
            <div className="flex items-center gap-2 pt-1">
                <button disabled={busy} className="btn-primary text-sm">{busy && <Loader2 className="w-4 h-4 animate-spin" />} Guardar</button>
                {onSkip && <button type="button" disabled={busy} onClick={onSkip} className="btn-secondary text-sm">Saltear</button>}
                {onDelete && <button type="button" disabled={busy} onClick={() => confirm ? run(onDelete) : setConfirm(true)} className="btn-secondary text-sm ml-auto">{confirm ? 'Sí, borrar' : 'Borrar'}</button>}
            </div>
        </form>
    )
}
