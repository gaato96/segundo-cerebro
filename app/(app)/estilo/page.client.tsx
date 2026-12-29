'use client'

import { useState } from 'react'
import { PageShell, PageHeader } from '@/components/ui/kit'
import { Segmented } from '@/components/ui/controls'
import { LooksTab } from '@/components/style/LooksTab'
import { CareTab } from '@/components/style/CareTab'
import { WardrobeTab } from '@/components/style/WardrobeTab'
import { BuysTab } from '@/components/style/BuysTab'
import { ProfileTab } from '@/components/style/ProfileTab'
import { careStatus } from '@/lib/style'
import type { StyleData } from '@/lib/actions/style'

export type StyleTab = 'looks' | 'cuidado' | 'ropero' | 'comprar' | 'perfil'

const SUBTITLE: Record<StyleTab, string> = {
    looks: 'Elegí a dónde vas y te armo el look con la ropa que ya tenés.',
    cuidado: 'Cada cuánto te toca cada cosa y cuándo fue la última vez.',
    ropero: 'Sacale una foto a cada prenda. La ficha se completa sola y vos la corregís.',
    comprar: 'Pocas prendas que combinan entre sí, en el orden en que conviene comprarlas.',
    perfil: 'Talles y gustos, para que los consejos sean para vos.'
}

export function EstiloClient({ data, initialTab }: { data: StyleData; initialTab: StyleTab }) {
    const [tab, setTab] = useState<StyleTab>(initialTab)
    const due = data.care.filter(c => careStatus(c.last_done, c.every_days, data.today).due).length
    const pending = data.buys.filter(b => !b.bought_at).length

    function go(t: StyleTab) {
        setTab(t)
        window.history.replaceState(null, '', `/estilo?tab=${t}`)
    }

    return (
        <PageShell>
            <PageHeader label="Cuerpo" title="Estilo" subtitle={SUBTITLE[tab]} />
            <Segmented value={tab} onChange={go} className="mb-6" options={[
                { id: 'looks', label: 'Qué me pongo' },
                { id: 'cuidado', label: 'Cuidado', count: due || undefined },
                { id: 'ropero', label: 'Ropero', count: data.garments.length || undefined },
                { id: 'comprar', label: 'Comprar', count: pending || undefined },
                { id: 'perfil', label: 'Mis datos' }
            ]} />
            {tab === 'looks' && <LooksTab data={data} onGo={go} />}
            {tab === 'cuidado' && <CareTab care={data.care} today={data.today} />}
            {tab === 'ropero' && <WardrobeTab garments={data.garments} userId={data.userId} />}
            {tab === 'comprar' && <BuysTab buys={data.buys} hasGarments={data.garments.length > 0} budget={data.profile?.budget ?? null} today={data.today} />}
            {tab === 'perfil' && <ProfileTab profile={data.profile} body={data.body} />}
        </PageShell>
    )
}
