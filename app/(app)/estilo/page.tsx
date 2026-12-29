import { getStyleData } from '@/lib/actions/style'
import { EstiloClient, type StyleTab } from './page.client'

export const dynamic = 'force-dynamic'
// Las acciones que miran fotos o arman la lista pueden tardar.
export const maxDuration = 60

const TABS: StyleTab[] = ['looks', 'cuidado', 'ropero', 'comprar', 'perfil']

export default async function EstiloPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
    const [data, { tab }] = await Promise.all([getStyleData(), searchParams])
    return <EstiloClient data={data} initialTab={TABS.includes(tab as StyleTab) ? tab as StyleTab : 'looks'} />
}
