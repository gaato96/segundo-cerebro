'use client'

import { useEffect } from 'react'

/** Registra el service worker en todos los dispositivos (antes, solo si activabas avisos). */
export function RegisterSW() {
    useEffect(() => {
        if (!('serviceWorker' in navigator) || process.env.NODE_ENV !== 'production') return
        const id = setTimeout(() => { navigator.serviceWorker.register('/push-sw.js', { scope: '/' }).catch(() => {}) }, 2000)
        return () => clearTimeout(id)
    }, [])
    return null
}
