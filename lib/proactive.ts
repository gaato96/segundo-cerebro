import { generateText } from '@/lib/ai'
import { buildSystemPrompt, type PersonaId } from '@/lib/assistantPersonas'
import { addDaysToDateStr, getLocalDateStr } from '@/lib/utils'

/**
 * Cuando el Copiloto te escribe primero.
 *
 * Qué merece un aviso lo deciden reglas fijas sobre tus datos (acá), no la IA:
 * así no inventa motivos. La IA solo redacta. Como mucho uno por día, y el mismo
 * motivo no se repite hasta pasada una semana.
 */

export interface Signal { key: string; persona: PersonaId; title: string; fact: string; fallback: string; /** Días sin repetir el mismo motivo (7 si no dice). */ every?: number }

const pesos = (n: number) => `$${Math.round(n).toLocaleString('es-AR')}`
const localDay = (iso: string) => getLocalDateStr(new Date(iso))

export async function findSignals(supabase: any, userId: string, today: string): Promise<Signal[]> {
    const q = (table: string, cols: string) => supabase.from(table).select(cols).eq('user_id', userId)
    const ago = (n: number) => addDaysToDateStr(today, -n)

    const [expenses, debts, habits, logs, journal, plan, training, park, tasks] = await Promise.all([
        q('finances', 'description, amount, occurred_on').eq('type', 'Variable').gte('occurred_on', ago(60)),
        q('debts', 'creditor, remaining_amount, due_day, plan_active, plan_due_day, plan_installment_amount').gt('remaining_amount', 0),
        q('habits', 'id, title').eq('is_active', true),
        q('habit_logs', 'habit_id, completed_at').gte('completed_at', `${ago(12)}T00:00:00-03:00`),
        q('journal_entries', 'date, mood').not('mood', 'is', null).gte('date', ago(10)).order('date', { ascending: false }).limit(4),
        q('training_plans', 'id, start_date').eq('status', 'active').limit(1).maybeSingle(),
        q('training_logs', 'date').eq('completed', true).order('date', { ascending: false }).limit(1).maybeSingle(),
        q('park_logs', 'date').eq('completed', true).order('date', { ascending: false }).limit(1).maybeSingle(),
        q('tasks', 'title, due_date').in('status', ['Todo', 'InProgress']).lt('due_date', today)
    ])
    const out: Signal[] = []

    // 1. Una deuda que vence en los próximos 3 días.
    for (const d of debts.data || []) {
        const day = d.plan_active ? d.plan_due_day || d.due_day : d.due_day
        if (!day) continue
        const inDays = [0, 1, 2, 3].find(n => Number(addDaysToDateStr(today, n).slice(8)) === Number(day))
        if (inDays === undefined) continue
        const amount = d.plan_active && d.plan_installment_amount ? `cuota de ${pesos(Number(d.plan_installment_amount))}` : `debe ${pesos(Number(d.remaining_amount))}`
        const text = `${d.creditor} vence ${inDays === 0 ? 'hoy' : inDays === 1 ? 'mañana' : `en ${inDays} días`}`
        out.push({ key: `deuda:${d.creditor}`.slice(0, 80), persona: 'socio', title: 'Se viene un vencimiento', fact: `${text} (${amount}).`, fallback: `${text}. ¿Lo dejamos agendado?` })
    }

    // 2. Ánimo bajo sostenido.
    const moods = (journal.data || []).map((j: any) => Number(j.mood))
    if (moods.length >= 3 && moods.slice(0, 3).every((m: number) => m <= 2)) {
        out.push({ key: 'animo', persona: 'amigo', title: '¿Cómo venís?', fact: 'Las últimas tres veces que anotó su ánimo fue bajo (1 o 2 sobre 5).', fallback: 'Te vengo leyendo medio bajón estos días. Si querés contarme, acá estoy.' })
    }

    // 3. Un gasto muy fuera de lo común, de hoy o ayer.
    const rows = (expenses.data || []) as { description: string; amount: number; occurred_on: string }[]
    const before = rows.filter(r => r.occurred_on < ago(1)).map(r => Number(r.amount)).sort((a, b) => a - b)
    if (before.length >= 12) {
        const p90 = before[Math.floor(before.length * 0.9)]
        const median = before[Math.floor(before.length / 2)]
        const odd = rows.filter(r => r.occurred_on >= ago(1) && Number(r.amount) > p90 * 1.5 && Number(r.amount) > median * 4).sort((a, b) => Number(b.amount) - Number(a.amount))[0]
        if (odd) out.push({ key: 'gasto', persona: 'socio', title: 'Un gasto fuera de lo común', fact: `Anotó "${odd.description}" por ${pesos(Number(odd.amount))}. Su gasto típico es de ${pesos(median)}.`, fallback: `"${odd.description}" salió ${pesos(Number(odd.amount))}, bastante más que lo habitual. ¿Estaba previsto?` })
    }

    // 4. Entrenamiento parado.
    if (plan.data && plan.data.start_date <= ago(6)) {
        const last = [training.data?.date, park.data?.date].filter(Boolean).sort().pop() || plan.data.start_date
        const days = Math.round((Date.parse(today) - Date.parse(last)) / 86_400_000)
        // Con más de tres semanas ya no es un tropiezo: se pregunta qué hacer con el plan, una vez por mes.
        if (days > 21) out.push({ key: 'entreno-largo', every: 30, persona: 'coach', title: '¿Qué hacemos con el plan?', fact: `Tiene un plan de entrenamiento activo que quedó quieto hace ${days} días. No hace falta contarle los días: preguntale si quiere retomarlo más corto o cambiarlo por otro.`, fallback: 'Tu plan de entrenamiento quedó en pausa hace rato. ¿Lo retomamos más corto o armamos otro?' })
        else if (days >= 6) out.push({ key: 'entreno', persona: 'coach', title: 'El entrenamiento quedó parado', fact: `Tiene un plan activo y hace ${days} días que no registra una sesión.`, fallback: `Hace ${days} días que no entrenás. ¿Qué se trabó? Lo achicamos y arrancamos mañana.` })
    }

    // 5. Un hábito que venía firme y se cortó.
    const byHabit = new Map<string, Set<string>>()
    for (const l of logs.data || []) byHabit.set(l.habit_id, (byHabit.get(l.habit_id) || new Set<string>()).add(localDay(l.completed_at)))
    for (const h of habits.data || []) {
        const days = byHabit.get(h.id)
        if (!days) continue
        const recent = [1, 2, 3].filter(n => days.has(ago(n))).length + (days.has(today) ? 1 : 0)
        const earlier = [4, 5, 6, 7, 8, 9, 10].filter(n => days.has(ago(n))).length
        if (recent === 0 && earlier >= 5) {
            out.push({ key: `habito:${h.id}`, persona: 'coach', title: `Se cortó: ${h.title}`, fact: `Venía cumpliendo "${h.title}" casi todos los días (${earlier} de 7) y lleva 3 días sin hacerlo.`, fallback: `Venías firme con "${h.title}" y hace 3 días que no aparece. ¿Qué cambió?` })
            break
        }
    }

    // 6. Tareas vencidas acumuladas.
    const late = tasks.data || []
    if (late.length >= 6) out.push({ key: 'vencidas', persona: 'estratega', title: `${late.length} tareas vencidas`, fact: `Tiene ${late.length} tareas vencidas, entre ellas: ${late.slice(0, 5).map((t: any) => `"${t.title}"`).join(', ')}.`, fallback: `Se juntaron ${late.length} tareas vencidas. Decime y las reacomodo en dos minutos.` })

    return out
}

/** Elige el primer motivo que no se haya usado en la última semana. */
export async function pickSignal(supabase: any, userId: string, today: string): Promise<Signal | null> {
    const [signals, sent] = await Promise.all([
        findSignals(supabase, userId, today),
        supabase.from('notification_log').select('ref_id, ref_date').eq('user_id', userId).eq('kind', 'proactive').gte('ref_date', addDaysToDateStr(today, -31))
    ])
    const recent = (s: Signal) => (sent.data || []).some((r: any) => r.ref_id === s.key && r.ref_date > addDaysToDateStr(today, -(s.every ?? 7)))
    return signals.find(s => !recent(s)) || null
}

export async function writeOpening(supabase: any, userId: string, s: Signal): Promise<string> {
    try {
        const [ctx, mem] = await Promise.all([
            supabase.from('assistant_context').select('about_me, struggles, boundaries, tone_preference').eq('user_id', userId).maybeSingle(),
            supabase.from('assistant_memories').select('content').eq('user_id', userId).order('created_at', { ascending: false }).limit(40)
        ])
        const c = ctx.data
        const text = await generateText(`
Le vas a escribir primero, sin que él te haya hablado. Le llega como notificación al celular.

LO QUE VISTE EN SUS DATOS: ${s.fact}
${c?.about_me ? `QUIÉN ES: ${String(c.about_me).slice(0, 500)}\n` : ''}${c?.struggles ? `LO QUE LE CUESTA: ${String(c.struggles).slice(0, 300)}\n` : ''}${c?.boundaries ? `NO TOQUES ESTOS TEMAS: ${String(c.boundaries).slice(0, 300)}\n` : ''}LO QUE RECORDÁS DE ÉL:
${(mem.data || []).map((m: any) => `- ${m.content}`).join('\n') || '- (nada todavía)'}

Escribí 1 o 2 frases, 35 palabras como máximo: qué viste y UNA pregunta fácil de contestar o UNA oferta concreta de ayuda. Sin saludo, sin retar, sin emojis, sin listas. No agregues datos que no estén acá.
`.trim(), { area: 'avisos', as: { supabase, userId }, think: 'low', system: buildSystemPrompt(s.persona, c?.tone_preference), temperature: 0.7, maxOutputTokens: 300, perModelTimeoutMs: 12_000, geminiBudgetMs: 14_000 })
        return text.replace(/\*\*/g, '').trim().slice(0, 400)
    } catch (e) {
        console.error('[proactivo] redacción por defecto:', e)
        return s.fallback
    }
}

/** Abre la charla con el mensaje ya escrito, para que al tocar el aviso puedas contestar. */
export async function openChat(supabase: any, userId: string, s: Signal, text: string): Promise<string | null> {
    const { data, error } = await supabase.from('assistant_sessions').insert({ user_id: userId, persona: s.persona, title: s.title.slice(0, 80) }).select('id').single()
    if (error || !data) { console.error('[proactivo] charla:', error?.message); return null }
    await supabase.from('assistant_messages').insert({ session_id: data.id, user_id: userId, role: 'assistant', content: text, persona: s.persona })
    return data.id
}
