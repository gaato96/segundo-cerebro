'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'

const STALE_MS = 20_000

/**
 * Al abrir la app, el service worker muestra al instante la última copia de
 * "Hoy" (public/push-sw.js). Este componente se da cuenta de que es una copia,
 * por la hora en que se generó, y pide los datos nuevos sin tapar la pantalla.
 */
export function FreshGuard({ renderedAt }: { renderedAt: number }) {
    const router = useRouter()
    const [updating, setUpdating] = useState(false)

    useEffect(() => {
        if (Date.now() - renderedAt < STALE_MS) {
            setUpdating(false)
            return
        }
        setUpdating(true)
        router.refresh()
        // Sin señal: se deja la copia a la vista y se saca el cartel.
        const id = setTimeout(() => setUpdating(false), 15_000)
        return () => clearTimeout(id)
    }, [renderedAt, router])

    if (!updating) return null
    return (
        <div role="status" className="fixed z-40 top-16 left-1/2 -translate-x-1/2 flex items-center gap-2 h-8 px-3 rounded-full bg-card border border-hairline shadow-xl text-xs text-muted-foreground">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Actualizando
        </div>
    )
}
