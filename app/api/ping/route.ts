import { NextResponse } from 'next/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Despertador: Supabase (pg_cron, migración 029) lo llama cada pocos minutos
 * para que Vercel no apague el servidor. Cuando lo apaga, la primera pantalla
 * que se abre tiene que esperar a que arranque de cero (varios segundos).
 * No toca datos ni necesita sesión.
 */
export function GET() {
    return NextResponse.json({ ok: true, at: new Date().toISOString() }, {
        headers: { 'Cache-Control': 'no-store' }
    })
}
