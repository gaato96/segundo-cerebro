import { EXPENSE_CATEGORIES } from '@/lib/expenseCategories'

/**
 * Lo que el Copiloto puede hacer por vos. La IA solo PROPONE: acá se valida lo
 * que mandó, se guarda en el mensaje y nada se ejecuta hasta que confirmás.
 * A propósito no hay ninguna acción que borre datos.
 */

export type ActionStatus = 'pending' | 'running' | 'done' | 'dismissed'

const LABELS = {
    create_task: 'Crear tarea',
    complete_task: 'Marcar hecha',
    move_task: 'Mover tarea',
    create_event: 'Agendar',
    move_event: 'Mover evento',
    add_expense: 'Anotar gasto',
    add_income: 'Anotar ingreso',
    log_habit: 'Marcar hábito',
    create_habit: 'Crear hábito',
    log_care: 'Marcar cuidado',
    add_journal: 'Escribir en el diario',
    add_note: 'Guardar en el Inbox',
    add_wish: 'Sumar a la wishlist',
    add_clothes: 'Sumar a compras de ropa'
} as const
export type ActionType = keyof typeof LABELS

export interface AssistantAction {
    id: string
    type: ActionType
    /** Qué hace, en dos o tres palabras. */
    label: string
    title: string
    /** Fecha, hora, monto: lo que hay que mirar antes de confirmar. */
    detail: string
    params: Record<string, any>
    status: ActionStatus
    note?: string | null
}

/** Cosas que ya existen y se pueden tocar. La IA las nombra T1, H2… y nunca ve el id real. */
export type BrainRefs = Record<string, { id: string; title: string }>

export const ACTIONS_GUIDE = `
ACCIONES QUE PODÉS PROPONER (campo "actions"):
- {"type":"create_task","title":"","date":"YYYY-MM-DD o null","time":"HH:MM o null","deadline":"YYYY-MM-DD o null","priority":1|2|3}  date = qué día la hace; deadline = vencimiento real, solo si lo dijo
- {"type":"complete_task","ref":"T1"}
- {"type":"move_task","ref":"T1","date":"YYYY-MM-DD","time":"HH:MM o null"}
- {"type":"create_event","title":"","date":"YYYY-MM-DD","time":"HH:MM o null","end_time":"HH:MM o null","location":"o null"}
- {"type":"move_event","ref":"E1","date":"YYYY-MM-DD","time":"HH:MM o null"}
- {"type":"add_expense","title":"en qué","amount":8500,"category":"${EXPENSE_CATEGORIES.map(c => c.id).join('|')}","date":"YYYY-MM-DD"}
- {"type":"add_income","title":"de qué","amount":8500,"date":"YYYY-MM-DD"}
- {"type":"log_habit","ref":"H1"}   lo hizo hoy
- {"type":"create_habit","title":"","minutes":15,"moment":"morning|afternoon|evening|anytime"}
- {"type":"log_care","ref":"C1"}   lo hizo hoy
- {"type":"add_journal","text":"en primera persona, con sus palabras"}
- {"type":"add_note","text":""}
- {"type":"add_wish","title":"","amount":0}
- {"type":"add_clothes","title":"","category":"remera|chomba|camisa|abrigo|pantalon|bermuda|calzado|accesorio"}

CUÁNDO:
- Si te pide hacer, anotar, agendar, mover o marcar algo, o te cuenta que ya lo hizo o que gastó plata: proponé la acción. No le digas que vaya a otra pantalla.
- Si está charlando o descargándose, "actions" va vacío. No conviertas una charla en tareas.
- "ref" sale solo de la lista de elementos que podés tocar. Si no está ahí, preguntá.
- Si falta un dato que no podés deducir (el monto, el día), preguntalo en vez de inventarlo.
- Nada se hace hasta que él confirme: hablá en consecuencia ("te lo dejo listo para confirmar"), nunca digas que ya está hecho. No repitas en el texto la lista de acciones: ya las ve abajo.
- No podés borrar nada. Si te lo pide, decile en qué sección se borra.
- Máximo 12 acciones.
`.trim()

function parseDate(v: unknown): string | null {
    const s = String(v ?? '').slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null
    const d = new Date(`${s}T12:00:00Z`)
    return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : s
}
function parseTime(v: unknown): string | null {
    const m = /^([01]?\d|2[0-3]):([0-5]\d)/.exec(String(v ?? ''))
    return m ? `${m[1].padStart(2, '0')}:${m[2]}` : null
}
function str(v: unknown, max: number): string {
    return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : ''
}
function when(d: string | null, t: string | null, today: string): string {
    if (!d) return t ? `a las ${t}` : 'sin fecha'
    const label = d === today ? 'hoy' : new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`))
    return t ? `${label}, ${t}` : label
}
const pesos = (n: number) => `$${n.toLocaleString('es-AR', { maximumFractionDigits: 2 })}`

const REF_PREFIX: Partial<Record<ActionType, string>> = { complete_task: 'T', move_task: 'T', move_event: 'E', log_habit: 'H', log_care: 'C' }
const MOMENTS: Record<string, string> = { morning: 'a la mañana', afternoon: 'a la tarde', evening: 'a la noche', anytime: 'en cualquier momento' }

/** Pasa lo que devolvió la IA a acciones seguras. Lo que no se entiende se descarta. */
export function prepareActions(raw: unknown, refs: BrainRefs, today: string): AssistantAction[] {
    if (!Array.isArray(raw)) return []
    const out: AssistantAction[] = []
    for (const a of raw.slice(0, 12)) {
        if (!a || !Object.prototype.hasOwnProperty.call(LABELS, a.type)) continue
        const type = a.type as ActionType
        let title = str(a.title, 200)
        let detail = ''
        let params: Record<string, any> = {}
        const d = parseDate(a.date), t = parseTime(a.time)
        const amount = Math.round(Number(a.amount) * 100) / 100

        const prefix = REF_PREFIX[type]
        if (prefix) {
            const key = String(a.ref || '').trim().toUpperCase()
            const ref = key.startsWith(prefix) ? refs[key] : undefined
            if (!ref) continue
            title = ref.title
            params = { id: ref.id }
        }

        switch (type) {
            case 'create_task': {
                if (!title) continue
                const deadline = parseDate(a.deadline)
                const priority = [1, 2, 3].includes(Number(a.priority)) ? Number(a.priority) : 2
                params = { date: d, time: t, deadline, priority }
                detail = [when(d, t, today), deadline && deadline !== d && `vence ${when(deadline, null, today)}`, priority === 1 && 'prioridad alta'].filter(Boolean).join(' · ')
                break
            }
            case 'create_event': {
                if (!title || !d) continue
                const end = parseTime(a.end_time)
                const location = str(a.location, 120) || null
                params = { date: d, time: t, end_time: t && end && end > t ? end : null, location }
                detail = [when(d, t, today) + (params.end_time ? ` a ${params.end_time}` : ''), location].filter(Boolean).join(' · ')
                break
            }
            case 'move_task':
            case 'move_event':
                if (!d) continue
                params = { ...params, date: d, time: t }
                detail = `para ${when(d, t, today)}`
                break
            case 'complete_task':
                break
            case 'log_habit':
            case 'log_care':
                detail = 'hoy'
                break
            case 'add_expense':
            case 'add_income': {
                if (!(amount > 0)) continue
                const day = d && d <= today ? d : today
                const category = type === 'add_expense' ? EXPENSE_CATEGORIES.find(c => c.id === a.category)?.id || 'Otros' : 'Ingreso'
                title = title || category
                params = { amount, category, date: day }
                detail = [pesos(amount), type === 'add_expense' && category, when(day, null, today)].filter(Boolean).join(' · ')
                break
            }
            case 'create_habit': {
                if (!title) continue
                const minutes = Math.min(Math.max(Math.round(Number(a.minutes)) || 15, 1), 240)
                const moment = MOMENTS[a.moment] ? a.moment : 'anytime'
                params = { minutes, moment }
                detail = `todos los días · ${minutes} min · ${MOMENTS[moment]}`
                break
            }
            case 'add_journal':
            case 'add_note': {
                const text = typeof a.text === 'string' ? a.text.trim().slice(0, 4000) : ''
                if (!text) continue
                title = text
                params = { text }
                break
            }
            case 'add_wish':
                if (!title) continue
                params = { price: amount > 0 ? amount : 0 }
                detail = amount > 0 ? pesos(amount) : ''
                break
            case 'add_clothes':
                if (!title) continue
                params = { category: str(a.category, 20) }
                break
        }
        out.push({ id: `a${out.length + 1}`, type, label: LABELS[type], title, detail, params, status: 'pending' })
    }
    return out
}

/** Cómo quedó cada propuesta, para que la IA no la repita en el mensaje siguiente. */
export function actionsAsText(actions: AssistantAction[] | null | undefined): string {
    if (!actions?.length) return ''
    const st: Record<ActionStatus, string> = { pending: 'sin confirmar', running: 'sin confirmar', done: 'HECHA', dismissed: 'descartada por él' }
    return `\n[Acciones que propusiste: ${actions.map(a => `${a.label} "${a.title.slice(0, 80)}"${a.detail ? ` (${a.detail})` : ''} → ${st[a.status]}`).join('; ')}]`
}
