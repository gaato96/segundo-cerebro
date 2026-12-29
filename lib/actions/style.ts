'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { generateText, parseJSON, type AIImage } from '@/lib/ai'
import { runAction, type ActionResult } from '@/lib/actionResult'
import { getAppToday } from '@/lib/actions/day'
import {
    BASE_CAPSULE, CARE_DEFAULTS, CLIMATES, OCCASIONS, STYLE_GUIDE, categoryOf, describeGarment,
    type CareRoutine, type Garment, type Look, type StyleBuy, type StyleProfile
} from '@/lib/style'

/**
 * Módulo Estilo: qué ponerse, qué comprar y el cuidado personal.
 * La IA nunca inventa ropa: arma looks con ids del ropero y se validan acá.
 */

const BUCKET = 'ropero'

export interface StyleData {
    today: string
    userId: string
    profile: StyleProfile | null
    body: { height_cm: number | null; weight_kg: number | null; age: number | null } | null
    garments: Garment[]
    buys: StyleBuy[]
    care: CareRoutine[]
    worn: { id: string; date: string; occasion: string | null; garment_ids: string[] }[]
}

async function requireUser() {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Tu sesión venció. Volvé a entrar.')
    return { supabase, uid: user.id }
}

function done() {
    revalidatePath('/estilo')
    revalidatePath('/')
}

async function bundle(supabase: any) {
    const { data, error } = await supabase.rpc('style_bundle')
    if (error) throw new Error(error.message)
    return data as Omit<StyleData, 'today' | 'userId'>
}

export async function getStyleData(): Promise<StyleData> {
    const { supabase, uid } = await requireUser()
    const [first, today] = await Promise.all([bundle(supabase), getAppToday()])
    let data = first

    // Primera visita: deja armadas las tres rutinas. Si después las borra, no vuelven.
    if (!data.profile) {
        const { error } = await supabase.from('style_profiles').upsert({ user_id: uid }, { onConflict: 'user_id', ignoreDuplicates: true })
        if (error) throw new Error(error.message)
        await supabase.from('care_routines').upsert(
            CARE_DEFAULTS.map((c, position) => ({ ...c, position, user_id: uid })),
            { onConflict: 'user_id,title', ignoreDuplicates: true }
        )
        data = await bundle(supabase)
    }

    const paths = data.garments.map(g => g.photo_path).filter(Boolean) as string[]
    if (paths.length) {
        const { data: urls } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 60 * 60 * 24)
        const byPath = new Map((urls || []).map(u => [u.path, u.signedUrl]))
        data.garments = data.garments.map(g => ({ ...g, photo_url: g.photo_path ? byPath.get(g.photo_path) || null : null }))
    }
    return { ...data, today, userId: uid }
}

// ------------------------------------------------------------
// Perfil
// ------------------------------------------------------------

const text = (v: unknown, max = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const num = (v: unknown) => { const n = Number(v); return v !== null && v !== '' && Number.isFinite(n) && n > 0 ? n : null }

export async function saveStyleProfile(p: Partial<StyleProfile>): Promise<ActionResult<true>> {
    return runAction('saveStyleProfile', async () => {
        const { supabase, uid } = await requireUser()
        const height = num(p.height_cm)
        const { error } = await supabase.from('style_profiles').upsert({
            user_id: uid,
            height_cm: height ? Math.round(height) : null, budget: num(p.budget),
            build: text(p.build), size_top: text(p.size_top, 20), size_bottom: text(p.size_bottom, 20), size_shoe: text(p.size_shoe, 20),
            hair: text(p.hair), beard: text(p.beard), skin_tone: text(p.skin_tone),
            colors_yes: text(p.colors_yes), colors_no: text(p.colors_no), goal: text(p.goal, 600),
            updated_at: new Date().toISOString()
        })
        if (error) throw new Error(error.message)
        done()
        return true as const
    })
}

// ------------------------------------------------------------
// Ropero
// ------------------------------------------------------------

export type GarmentDraft = Pick<Garment, 'name' | 'category' | 'color' | 'use_for' | 'condition' | 'fit' | 'notes'>

function cleanDraft(d: Partial<GarmentDraft>): GarmentDraft {
    const pick = <T extends string>(v: unknown, all: readonly T[], def: T) => (all.includes(v as T) ? v as T : def)
    return {
        name: text(d.name, 80) || 'Prenda sin nombre',
        category: categoryOf(d.category),
        color: text(d.color, 40),
        use_for: pick(d.use_for, ['salir', 'casa', 'baja'] as const, 'salir'),
        condition: pick(d.condition, ['nueva', 'buena', 'gastada'] as const, 'buena'),
        fit: pick(d.fit, ['bien', 'chica', 'grande'] as const, 'bien'),
        notes: text(d.notes)
    }
}

function toImage(dataUrl: string): AIImage {
    const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl)
    if (!m) throw new Error('La foto no llegó bien. Probá de nuevo.')
    return { mimeType: m[1], data: m[2] }
}

/** Mira la foto de una prenda y propone la ficha. No guarda nada. */
export async function readGarmentPhoto(dataUrl: string): Promise<ActionResult<GarmentDraft>> {
    return runAction('readGarmentPhoto', async () => {
        await requireUser()
        const out = await generateText(`
Esta es la foto de UNA prenda del ropero de un hombre. Si hay varias, describí la principal.
Devolvé SOLO este JSON:
{"name":"nombre corto en español de Argentina, ej: Chomba azul marino","category":"remera|chomba|camisa|abrigo|pantalon|bermuda|calzado|accesorio|deporte","color":"color principal","condition":"nueva|buena|gastada","use_for":"salir|casa|baja","notes":"lo que importa para combinarla o lo que se ve gastado, máximo 15 palabras"}

"gastada" solo si ves cuello estirado, bolitas, decoloración, manchas o roturas. "use_for": casa si está gastada pero sirve, baja si está rota o manchada, salir si está prolija. Buzos y sweaters van en "abrigo". Las camisetas de fútbol y la ropa de entrenar van en "deporte".
`.trim(), { area: 'estilo', images: [toImage(dataUrl)], json: true, temperature: 0.2, maxOutputTokens: 500 })
        return cleanDraft(parseJSON(out))
    })
}

export async function saveGarment(draft: GarmentDraft, opts: { id?: string; photoPath?: string | null } = {}): Promise<ActionResult<true>> {
    return runAction('saveGarment', async () => {
        const { supabase, uid } = await requireUser()
        const clean = cleanDraft(draft)
        const path = opts.photoPath && opts.photoPath.startsWith(`${uid}/`) ? opts.photoPath : null
        const { error } = opts.id
            ? await supabase.from('garments').update(clean).eq('id', opts.id).eq('user_id', uid)
            : await supabase.from('garments').insert({ ...clean, user_id: uid, photo_path: path })
        if (error) throw new Error(error.message)
        done()
        return true as const
    })
}

export async function deleteGarment(id: string): Promise<ActionResult<true>> {
    return runAction('deleteGarment', async () => {
        const { supabase, uid } = await requireUser()
        const { data, error } = await supabase.from('garments').delete().eq('id', id).eq('user_id', uid).select('photo_path').maybeSingle()
        if (error) throw new Error(error.message)
        if (data?.photo_path) await supabase.storage.from(BUCKET).remove([data.photo_path])
        done()
        return true as const
    })
}

// ------------------------------------------------------------
// Qué me pongo
// ------------------------------------------------------------

function profileText(d: Omit<StyleData, 'today' | 'userId'>): string {
    const p = d.profile
    const rows: [string, unknown][] = [
        ['Altura (cm)', p?.height_cm || d.body?.height_cm], ['Peso (kg)', d.body?.weight_kg], ['Edad', d.body?.age],
        ['Contextura', p?.build], ['Talle arriba', p?.size_top], ['Talle abajo', p?.size_bottom], ['Calzado', p?.size_shoe],
        ['Pelo', p?.hair], ['Barba', p?.beard], ['Tono de piel', p?.skin_tone],
        ['Le gustan', p?.colors_yes], ['No le gustan', p?.colors_no],
        ['Presupuesto mensual para ropa (ARS)', p?.budget], ['Qué busca', p?.goal]
    ]
    return rows.filter(([, v]) => v).map(([k, v]) => `- ${k}: ${v}`).join('\n') || '- (todavía no completó sus datos)'
}

const VOICE = `Sos su asesor de imagen: español rioplatense con voseo, directo y con buena onda, frases cortas. Hablás de la ropa (calce, color, estado, combinación), nunca juzgás su cuerpo ni su valor como persona. No uses emojis ni frases motivacionales. No inventes precios, marcas ni locales.`

export async function suggestLooks(input: { occasion: string; climate: string; note?: string }): Promise<ActionResult<{ looks: Look[]; tip: string | null }>> {
    return runAction('suggestLooks', async () => {
        const { supabase } = await requireUser()
        const d = await bundle(supabase)
        const occasion = OCCASIONS.find(o => o.id === input.occasion)?.label || 'Todos los días'
        const climate = CLIMATES.find(c => c.id === input.climate)?.label || 'Templado'
        const usable = d.garments.filter(g => g.use_for === 'salir' && g.fit !== 'chica')
        if (usable.length < 2) throw new Error('Necesito al menos dos prendas marcadas "para salir" y que no te queden chicas. Cargalas en Ropero.')

        const recent = d.worn.slice(0, 5).map(w => w.garment_ids.map(id => d.garments.find(g => g.id === id)?.name).filter(Boolean).join(' + ')).filter(Boolean)
        const out = await generateText(`
${STYLE_GUIDE}

SUS DATOS:
${profileText(d)}

SU ROPA DISPONIBLE (usá solo estos números):
${usable.map((g, i) => `[${i}] ${describeGarment(g)}`).join('\n')}

ÚLTIMOS LOOKS USADOS (no los repitas igual): ${recent.join(' | ') || 'ninguno'}

OCASIÓN: ${occasion}. CLIMA: ${climate}.${input.note ? ` ACLARACIÓN: ${input.note.slice(0, 300)}` : ''}

Armá 1 a 3 looks distintos con lo que tiene. Cada look lleva una parte de arriba, una de abajo y un calzado; si le falta alguna, armalo igual con lo que hay y decilo en "missing". No fuerces combinaciones malas para llegar a tres.
Devolvé SOLO este JSON:
{"looks":[{"title":"3 a 5 palabras","items":[0,3],"why":"por qué funciona, una frase","details":"cómo llevarlo: arremangar, adentro o afuera, medias, cinturón. Una o dos frases","missing":"qué prenda lo mejoraría, o null"}],"tip":"un consejo de pelo, barba o cuidado de la ropa para esta ocasión, o null"}
`.trim(), { area: 'estilo', system: VOICE, json: true, temperature: 0.7, maxOutputTokens: 1500 })

        const raw = parseJSON<{ looks?: any[]; tip?: string }>(out)
        const looks: Look[] = (raw.looks || []).slice(0, 3).map(l => ({
            title: text(l.title, 60) || 'Look',
            garment_ids: Array.from(new Set((Array.isArray(l.items) ? l.items : []).map((i: any) => usable[Number(i)]?.id).filter(Boolean))) as string[],
            why: text(l.why, 400) || '',
            details: text(l.details, 500) || '',
            missing: text(l.missing, 200)
        })).filter(l => l.garment_ids.length >= 2)
        if (!looks.length) throw new Error('No salió ningún look con lo que tenés cargado. Sumá alguna prenda o cambiá la ocasión.')
        return { looks, tip: text(raw.tip, 300) }
    })
}

export async function wearLook(garmentIds: string[], occasion: string): Promise<ActionResult<true>> {
    return runAction('wearLook', async () => {
        const { supabase } = await requireUser()
        const { error } = await supabase.rpc('wear_outfit', { p_date: await getAppToday(), p_occasion: text(occasion, 60), p_ids: garmentIds.slice(0, 12) })
        if (error) throw new Error(error.message)
        done()
        return true as const
    })
}

/** Pregunta libre, con foto opcional: "¿me lo compro?", "¿cómo me queda esto?". */
export async function askStylist(question: string, dataUrl?: string | null): Promise<ActionResult<string>> {
    return runAction('askStylist', async () => {
        const { supabase } = await requireUser()
        const q = text(question, 1000)
        if (!q) throw new Error('Escribí la pregunta.')
        const d = await bundle(supabase)
        const pending = d.buys.filter(b => !b.bought_at)
        return generateText(`
${STYLE_GUIDE}

SUS DATOS:
${profileText(d)}

SU ROPERO:
${d.garments.map(g => `- ${describeGarment(g)}`).join('\n') || '- (vacío)'}

LO QUE TIENE PENDIENTE COMPRAR: ${pending.map(b => b.name).join(', ') || 'nada anotado'}

${dataUrl ? 'Adjuntó una foto.\n' : ''}PREGUNTA: ${q}

Respondé en menos de 130 palabras. Arrancá por la respuesta. Si pregunta si comprar algo, decí sí o no, con qué prendas SUYAS combina y qué mirar del calce. Si muestra un look puesto, decí qué funciona y UN cambio concreto que haría la diferencia.
`.trim(), { area: 'estilo', system: VOICE, images: dataUrl ? [toImage(dataUrl)] : undefined, temperature: 0.6, maxOutputTokens: 700 })
    })
}

// ------------------------------------------------------------
// Qué comprar
// ------------------------------------------------------------

/** Arma la lista de compras según lo que ya tiene. Reemplaza lo pendiente, no lo comprado. */
export async function buildBuyList(): Promise<ActionResult<{ adjusted: boolean }>> {
    return runAction('buildBuyList', async () => {
        const { supabase, uid } = await requireUser()
        const d = await bundle(supabase)
        const base = BASE_CAPSULE.map(b => ({ ...b }))
        let list: Omit<StyleBuy, 'id' | 'price' | 'bought_at'>[] = base
        let adjusted = false

        if (d.garments.length) {
            try {
                const out = await generateText(`
${STYLE_GUIDE}

SUS DATOS:
${profileText(d)}

LO QUE YA TIENE:
${d.garments.map(g => `- ${describeGarment(g)}`).join('\n')}

LISTA BASE DE COMPRAS:
${JSON.stringify(base)}

Ajustá la lista base a este hombre: sacá lo que ya tiene en buen estado, para salir y que le queda bien; dejá lo que tiene gastado o chico; cambiá colores si choca con lo que no le gusta. No sumes más de 3 prendas nuevas y no pases de 18 en total. Fase 1 = lo que más cambia cómo se ve hoy (es verano en Argentina entre diciembre y marzo), máximo 6. En "why" nombrá con qué prenda suya combina cuando se pueda.
Devolvé SOLO {"list":[{"phase":1,"name":"","category":"remera|chomba|camisa|abrigo|pantalon|bermuda|calzado|accesorio","color":"","why":"","look_for":""}]}
`.trim(), { area: 'estilo', system: VOICE, json: true, temperature: 0.4, maxOutputTokens: 4000, perModelTimeoutMs: 35_000, geminiBudgetMs: 45_000 })
                const got = (parseJSON<{ list?: any[] }>(out).list || []).slice(0, 18).map(b => ({
                    phase: [1, 2, 3].includes(Number(b.phase)) ? Number(b.phase) : 2,
                    name: text(b.name, 80) || '', category: categoryOf(b.category), color: text(b.color, 40),
                    why: text(b.why), look_for: text(b.look_for)
                })).filter(b => b.name)
                if (got.length) { list = got; adjusted = true }
            } catch (e) {
                // Sin IA igual queda la lista base, y la pantalla lo avisa.
                console.error('[estilo] lista base sin ajustar:', e)
            }
        }

        // Primero entra la lista nueva y recién después se saca la vieja: si algo falla no queda vacía.
        const old = d.buys.filter(b => !b.bought_at).map(b => b.id)
        const { error } = await supabase.from('style_buys').insert(list.map((b, position) => ({ ...b, position, user_id: uid })))
        if (error) throw new Error(error.message)
        if (old.length) await supabase.from('style_buys').delete().eq('user_id', uid).in('id', old)
        done()
        return { adjusted }
    })
}

export async function addBuy(name: string, category: string): Promise<ActionResult<true>> {
    return runAction('addBuy', async () => {
        const { supabase, uid } = await requireUser()
        const clean = text(name, 80)
        if (!clean) throw new Error('Escribí qué querés comprar.')
        const { error } = await supabase.from('style_buys').insert({ user_id: uid, name: clean, category: categoryOf(category), phase: 1, position: 99 })
        if (error) throw new Error(error.message)
        done()
        return true as const
    })
}

export async function deleteBuy(id: string): Promise<ActionResult<true>> {
    return runAction('deleteBuy', async () => {
        const { supabase, uid } = await requireUser()
        const { error } = await supabase.from('style_buys').delete().eq('id', id).eq('user_id', uid)
        if (error) throw new Error(error.message)
        done()
        return true as const
    })
}

/** Comprada: sale de la lista y entra al ropero como prenda nueva para salir. */
export async function markBought(id: string, price: number | null): Promise<ActionResult<true>> {
    return runAction('markBought', async () => {
        const { supabase, uid } = await requireUser()
        const { data, error } = await supabase.from('style_buys')
            .update({ bought_at: await getAppToday(), price: num(price) })
            .eq('id', id).eq('user_id', uid).is('bought_at', null).select().maybeSingle()
        if (error) throw new Error(error.message)
        if (!data) return true as const
        const { error: gErr } = await supabase.from('garments').insert({ user_id: uid, name: data.name, category: data.category, color: data.color, condition: 'nueva' })
        if (gErr) throw new Error(gErr.message)
        done()
        return true as const
    })
}

// ------------------------------------------------------------
// Cuidado personal
// ------------------------------------------------------------

export async function saveCare(c: { id?: string; title: string; every_days: number; reminder_time?: string | null }): Promise<ActionResult<true>> {
    return runAction('saveCare', async () => {
        const { supabase, uid } = await requireUser()
        const title = text(c.title, 60)
        if (!title) throw new Error('Ponele un nombre.')
        const row = {
            title,
            every_days: Math.min(Math.max(Math.round(Number(c.every_days)) || 1, 1), 365),
            reminder_time: /^\d{2}:\d{2}/.test(c.reminder_time || '') ? c.reminder_time!.slice(0, 5) : null
        }
        const { error } = c.id
            ? await supabase.from('care_routines').update(row).eq('id', c.id).eq('user_id', uid)
            : await supabase.from('care_routines').insert({ ...row, user_id: uid, position: 50 })
        if (error) throw new Error(error.code === '23505' ? 'Ya tenés una rutina con ese nombre.' : error.message)
        done()
        return true as const
    })
}

export async function deleteCare(id: string): Promise<ActionResult<true>> {
    return runAction('deleteCare', async () => {
        const { supabase, uid } = await requireUser()
        const { error } = await supabase.from('care_routines').delete().eq('id', id).eq('user_id', uid)
        if (error) throw new Error(error.message)
        done()
        return true as const
    })
}

/** Marca (o desmarca) una rutina en una fecha; sin fecha, hoy. */
export async function logCare(id: string, on: boolean, date?: string): Promise<ActionResult<true>> {
    return runAction('logCare', async () => {
        const { supabase, uid } = await requireUser()
        const today = await getAppToday()
        const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today ? date : today
        const { error } = on
            ? await supabase.from('care_logs').upsert({ routine_id: id, user_id: uid, date: day }, { onConflict: 'routine_id,date', ignoreDuplicates: true })
            : await supabase.from('care_logs').delete().eq('routine_id', id).eq('user_id', uid).eq('date', day)
        if (error) throw new Error(error.message)
        done()
        return true as const
    })
}
