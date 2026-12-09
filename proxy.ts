import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

export async function proxy(request: NextRequest) {
    let supabaseResponse = NextResponse.next({
        request,
    })

    const supabase = createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
            cookies: {
                getAll() {
                    return request.cookies.getAll()
                },
                setAll(cookiesToSet: { name: string; value: string; options?: any }[]) {
                    cookiesToSet.forEach(({ name, value }) =>
                        request.cookies.set(name, value)
                    )
                    supabaseResponse = NextResponse.next({ request })
                    cookiesToSet.forEach(({ name, value, options }) =>
                        supabaseResponse.cookies.set(name, value, options)
                    )
                },
            },
        }
    )

    // getClaims verifica el JWT localmente cuando el proyecto usa claves
    // asimétricas (sin viaje al servidor de Auth en cada navegación) y, si no,
    // cae solo a getUser. También refresca la sesión vencida.
    const { data } = await supabase.auth.getClaims()
    const user = data?.claims?.sub ? data.claims : null

    // Protect all app routes
    if (
        !user &&
        !request.nextUrl.pathname.startsWith('/login') &&
        !request.nextUrl.pathname.startsWith('/auth')
    ) {
        const url = request.nextUrl.clone()
        url.pathname = '/login'
        return NextResponse.redirect(url)
    }

    // Redirect logged-in users away from login
    if (user && request.nextUrl.pathname === '/login') {
        const url = request.nextUrl.clone()
        url.pathname = '/'
        return NextResponse.redirect(url)
    }

    return supabaseResponse
}

export const config = {
    matcher: [
        // Se excluyen, además de los estáticos:
        // - push-sw.js: el service worker tiene que poder descargarse sin sesión,
        //   si no el navegador recibe el HTML del login y falla el register().
        // - api/notifications/cron: se autentica con CRON_SECRET, no con cookie de sesión.
        // - pdfjs: worker y recursos estáticos del lector de libros.
        // - api/ping: el despertador que llama pg_cron, sin sesión.
        '/((?!_next/static|_next/image|favicon.ico|icons|manifest.json|sw.js|push-sw.js|workbox-.*|pdfjs/|api/notifications/cron|api/ping|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
    ],
}
