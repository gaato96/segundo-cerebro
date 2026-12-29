import { Shirt } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Garment } from '@/lib/style'

/** Foto de la prenda, o un cuadro neutro si no tiene. */
export function GarmentPhoto({ g, className }: { g: Pick<Garment, 'photo_url' | 'name'>; className?: string }) {
    return g.photo_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={g.photo_url} alt={g.name} loading="lazy" className={cn('w-full aspect-[4/5] object-cover rounded-xl bg-raised border border-hairline', className)} />
    ) : (
        <div className={cn('w-full aspect-[4/5] rounded-xl bg-raised border border-hairline flex items-center justify-center', className)}>
            <Shirt className="w-6 h-6 text-ink-faint" />
        </div>
    )
}
