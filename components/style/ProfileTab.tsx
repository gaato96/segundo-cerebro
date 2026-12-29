'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Panel, SectionLabel } from '@/components/ui/kit'
import { Field } from '@/components/ui/controls'
import { saveStyleProfile, type StyleData } from '@/lib/actions/style'

type Key = 'height_cm' | 'build' | 'size_top' | 'size_bottom' | 'size_shoe' | 'hair' | 'beard' | 'skin_tone' | 'colors_yes' | 'colors_no' | 'budget' | 'goal'

export function ProfileTab({ profile, body }: Pick<StyleData, 'profile' | 'body'>) {
    const router = useRouter()
    const [f, setF] = useState<Record<Key, string>>(() => {
        const v = (k: Key) => String(profile?.[k] ?? '')
        return {
            height_cm: v('height_cm') || String(body?.height_cm ?? ''), build: v('build'), size_top: v('size_top'), size_bottom: v('size_bottom'), size_shoe: v('size_shoe'),
            hair: v('hair'), beard: v('beard'), skin_tone: v('skin_tone'), colors_yes: v('colors_yes'), colors_no: v('colors_no'), budget: v('budget'), goal: v('goal')
        }
    })
    const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle')
    const [error, setError] = useState('')

    const input = (k: Key, label: string, placeholder = '', numeric = false) => (
        <Field label={label}>
            <input value={f[k]} onChange={e => { setF({ ...f, [k]: e.target.value }); setState('idle') }} placeholder={placeholder} className="field" {...(numeric ? { type: 'number', inputMode: 'numeric' as const, min: 0 } : { maxLength: 300 })} />
        </Field>
    )

    async function save(e: React.FormEvent) {
        e.preventDefault()
        setState('saving'); setError('')
        const res = await saveStyleProfile({ ...f, height_cm: Number(f.height_cm) || null, budget: Number(f.budget) || null }).catch(() => ({ ok: false as const, error: 'No se guardó. Revisá la conexión.' }))
        if (res.ok) { setState('saved'); router.refresh() } else { setState('idle'); setError(res.error) }
    }

    return (
        <form onSubmit={save} className="space-y-6">
            <Panel>
                <SectionLabel>Talles</SectionLabel>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                    {input('height_cm', 'Altura (cm)', '175', true)}
                    {input('size_top', 'Arriba', 'L')}
                    {input('size_bottom', 'Pantalón', '44')}
                    {input('size_shoe', 'Calzado', '42')}
                    <div className="col-span-2">{input('build', 'Contextura', 'Ej: hombros anchos, algo de panza')}</div>
                </div>
            </Panel>
            <Panel>
                <SectionLabel>Pelo, barba y colores</SectionLabel>
                <div className="grid md:grid-cols-2 gap-3">
                    {input('hair', 'Pelo', 'Ej: castaño, ondulado, corto a los costados')}
                    {input('beard', 'Barba', 'Ej: corta, crece despareja')}
                    {input('skin_tone', 'Tono de piel', 'Ej: trigueño')}
                    {input('colors_yes', 'Me gusta usar', 'Ej: azul, negro, verde')}
                    {input('colors_no', 'No me pondría', 'Ej: rosa, camisas estampadas')}
                    {input('budget', 'Presupuesto de ropa por mes ($)', '', true)}
                </div>
            </Panel>
            <Panel>
                <Field label="Qué querés lograr"><textarea value={f.goal} onChange={e => { setF({ ...f, goal: e.target.value }); setState('idle') }} rows={3} maxLength={600} className="field py-3 resize-none" placeholder="Ej: verme prolijo cuando salgo y sentirme cómodo" /></Field>
            </Panel>
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
            <button disabled={state === 'saving'} className="btn-primary text-sm">{state === 'saving' ? 'Guardando…' : state === 'saved' ? 'Guardado' : 'Guardar'}</button>
        </form>
    )
}
