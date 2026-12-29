import { GoogleGenerativeAI } from '@google/generative-ai'
import Groq from 'groq-sdk'
import { createClient } from '@/lib/supabase/server'

/**
 * Capa única de IA para el Segundo Cerebro.
 *
 * Todo el sistema usa Gemini 4 Hydrogen. Las tareas mecánicas (clasificar el
 * inbox, buscar, recomendar series) van con `light`, a un modelo más barato.
 * Groq queda de respaldo: entra si Gemini falla, si tarda demasiado o si se
 * llegó al tope de gasto del mes (profiles.ai_budget_usd, se cambia en Ajustes).
 */

// gemini-2.0-flash y gemini-1.5-flash fueron dados de baja por Google (404
// "no longer available"): no dejarlos en la cadena, porque cada intento
// muerto es una llamada perdida antes de llegar al modelo que sí responde.
const LIGHT_GEMINI_MODELS = [
    process.env.GEMINI_MODEL,
    'gemini-3.8-flash',
    'gemini-3.7-flash'
].filter(Boolean) as string[]

// llama-3.3-70b-versatile pasó a ser solo para cuentas enterprise de Groq;
// en developer tier devuelve 404. openai/gpt-oss-120b es el reemplazo que
// recomienda Groq para esa migración.
const GROQ_MODELS = [
    process.env.GROQ_MODEL,
    'openai/gpt-oss-120b',
    'openai/gpt-oss-20b'
].filter(Boolean) as string[]

/**
 * Modelo principal. Medido el 29/12/2026 con un pedido de dos acciones: Hydrogen
 * razonando poco 3,1 s y razonando normal 5,6 s, con el mismo resultado.
 */
const SMART_GEMINI_MODELS = [
    process.env.GEMINI_SMART_MODEL,
    'gemini-4-hydrogen',
    'gemini-3.8-flash'
].filter(Boolean) as string[]
const GROQ_VISION_MODELS = ['qwen/qwen3.8-27b']

/**
 * Dólares por millón de tokens [entrada, salida]; lo que "piensa" se cobra como
 * salida. Groq está en el plan gratis. gemini-3.8-flash cuesta la mitad hasta el
 * 31/12/2026: se anota el precio de 2027 para no quedarse corto.
 */
const PRICES: Record<string, [number, number]> = {
    'gemini-4-hydrogen': [1.5, 7.5],
    'gemini-3.8-flash': [1.5, 7.5],
    'gemini-3.7-flash': [1.5, 7.5]
}
export function costUsd(model: string, input: number, output: number): number {
    const [i, o] = PRICES[model] || (model.startsWith('gemini') ? [1.5, 7.5] : [0, 0])
    return (input * i + output * o) / 1_000_000
}

export interface AIImage { mimeType: string; /** base64 sin el prefijo data: */ data: string }

export interface GenerateOptions {
    /** Tarea mecánica: alcanza el modelo barato. */
    light?: boolean
    /** Cuánto razona antes de contestar. 'low' para lo conversado: más rápido y barato. */
    think?: 'low' | 'normal'
    /** Parte de la app que lo pide, para el detalle de gasto. */
    area?: string
    /** Solo para el cron, que no tiene sesión: cliente de servicio y usuario. */
    as?: { supabase: any; userId: string }
    /** Fotos que acompañan al pedido. */
    images?: AIImage[]
    /** Instrucción de sistema (personalidad / rol). */
    system?: string
    /** 0 = determinista, 1 = creativo. */
    temperature?: number
    maxOutputTokens?: number
    /** Pedirle al modelo que devuelva JSON puro. */
    json?: boolean
    /**
     * Tiempo máximo que se le da a cada modelo de Gemini antes de pasar al
     * siguiente. Algunos modelos tardan minutos en responder (gemini-3.8-flash
     * llegó a 150 s para un JSON chico) y la función de Vercel se corta antes.
     */
    perModelTimeoutMs?: number
    /** Tiempo total para todos los intentos de Gemini; después se va a Groq. */
    geminiBudgetMs?: number
}

/** Rechaza si la promesa no termina a tiempo. */
function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
    let timer: ReturnType<typeof setTimeout>
    return Promise.race([
        promise,
        new Promise<T>((_, reject) => {
            timer = setTimeout(() => reject(new Error(`${label}: tardó más de ${Math.round(ms / 1000)} s`)), ms)
        })
    ]).finally(() => clearTimeout(timer))
}

/**
 * Saca de los mensajes de error cualquier cosa que parezca una API key.
 * Los errores de los SDK a veces incluyen la URL con `?key=...`, y esos
 * mensajes terminan mostrandose en pantalla.
 */
function sanitize(message: string): string {
    return message
        .replace(/([?&]key=)[^&\s"']+/gi, '$1[oculta]')
        .replace(/AIza[0-9A-Za-z_\-]{10,}/g, '[api-key]')
        .replace(/gsk_[0-9A-Za-z]{10,}/g, '[api-key]')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 300)
}

/** Texto de una respuesta de Gemini sin que `.text()` explote si vino vacia. */
function readGeminiText(response: any): { text: string; reason: string } {
    const blocked = response?.promptFeedback?.blockReason
    if (blocked) return { text: '', reason: `bloqueado por seguridad (${blocked})` }

    const candidate = response?.candidates?.[0]
    const parts = candidate?.content?.parts || []
    const text = parts.map((part: any) => part?.text || '').join('').trim()

    // Los modelos "thinking" (gemini-3.x) gastan parte de maxOutputTokens
    // pensando antes de escribir la respuesta. Si se corta por MAX_TOKENS,
    // lo que haya en `text` puede ser un JSON a medio escribir: no sirve,
    // aunque no esté vacío.
    const finish = candidate?.finishReason
    if (finish === 'MAX_TOKENS') {
        return { text: '', reason: 'se quedo sin tokens antes de terminar la respuesta (subi maxOutputTokens)' }
    }

    if (text) return { text, reason: '' }
    return { text: '', reason: `respuesta vacia${finish ? ` (finishReason: ${finish})` : ''}` }
}

/** Orden de proveedores: Gemini y, si no responde, Groq. Se cambia con AI_PROVIDER_ORDER. */
function providerOrder(): ('groq' | 'gemini')[] {
    const raw = (process.env.AI_PROVIDER_ORDER || 'gemini,groq').toLowerCase().split(',').map(s => s.trim())
    const order = raw.filter((p): p is 'groq' | 'gemini' => p === 'groq' || p === 'gemini')
    for (const p of ['gemini', 'groq'] as const) if (!order.includes(p)) order.push(p)
    return order
}

/** ¿Queda presupuesto este mes? Si no se puede leer, se sigue: un control caído no frena la app. */
async function withinBudget(db: any, userId?: string): Promise<boolean> {
    try {
        const { data } = await db.rpc('ai_month', userId ? { p_user: userId } : {})
        return !data || data.limit == null || Number(data.spent) < Number(data.limit)
    } catch { return true }
}

type LogUsage = (model: string, input: number, output: number) => Promise<void>

async function tryGemini(prompt: string, options: GenerateOptions, errors: string[], log: LogUsage): Promise<string | null> {
    const {
        system, temperature = 0.7, maxOutputTokens = 2048, json = false,
        images = [], light = false, think = 'normal'
    } = options
    // Un JSON largo (un plan de comidas) tarda más que una respuesta corta.
    const perModelTimeoutMs = options.perModelTimeoutMs ?? Math.min(Math.max(20_000, maxOutputTokens * 9), 75_000)
    const geminiBudgetMs = options.geminiBudgetMs ?? perModelTimeoutMs + 12_000
    const geminiKey = process.env.GEMINI_API_KEY
    if (!geminiKey) {
        errors.push('Gemini: falta GEMINI_API_KEY')
        return null
    }

    const start = Date.now()
    const genAI = new GoogleGenerativeAI(geminiKey)
    const cheap = light && !images.length
    for (const modelName of cheap ? LIGHT_GEMINI_MODELS : SMART_GEMINI_MODELS) {
        const left = geminiBudgetMs - (Date.now() - start)
        if (left < 3_000) {
            errors.push(`${modelName}: salteado, se acabó el tiempo para Gemini`)
            continue
        }
        try {
            const model = genAI.getGenerativeModel({
                model: modelName,
                ...(system ? { systemInstruction: system } : {}),
                generationConfig: {
                    temperature,
                    maxOutputTokens: cheap ? maxOutputTokens : maxOutputTokens + 3000,
                    // Lo que el modelo piensa sale de maxOutputTokens: por eso el
                    // principal pide 3000 de más y el liviano no piensa.
                    ...(cheap ? { thinkingConfig: { thinkingBudget: 0 } } : think === 'low' ? { thinkingConfig: { thinkingLevel: 'low' } } : {}),
                    ...(json ? { responseMimeType: 'application/json' } : {})
                } as any
            })
            const result = await withTimeout(model.generateContent([...images.map(i => ({ inlineData: i })), { text: prompt }]), Math.min(perModelTimeoutMs, left), modelName)
            const u: any = result.response.usageMetadata || {}
            await log(modelName, u.promptTokenCount || 0, (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0))
            const { text, reason } = readGeminiText(result.response)
            if (text) return text
            errors.push(`${modelName}: ${reason}`)
        } catch (e: any) {
            errors.push(`${modelName}: ${sanitize(String(e?.message || e))}`)
        }
    }
    return null
}

async function tryGroq(prompt: string, options: GenerateOptions, errors: string[], log: LogUsage): Promise<string | null> {
    const { system, temperature = 0.7, maxOutputTokens = 2048, json = false, perModelTimeoutMs = 20_000, images = [] } = options
    const groqKey = process.env.GROQ_API_KEY
    if (!groqKey) {
        errors.push('Groq: falta GROQ_API_KEY')
        return null
    }

    const groq = new Groq({ apiKey: groqKey })
    for (const modelName of images.length ? GROQ_VISION_MODELS : GROQ_MODELS) {
        try {
            const completion = await withTimeout(groq.chat.completions.create({
                model: modelName,
                temperature,
                max_tokens: maxOutputTokens,
                ...(json ? { response_format: { type: 'json_object' as const } } : {}),
                messages: [
                    ...(system ? [{ role: 'system' as const, content: system }] : []),
                    {
                        role: 'user' as const,
                        content: images.length
                            ? [{ type: 'text' as const, text: prompt }, ...images.map(i => ({ type: 'image_url' as const, image_url: { url: `data:${i.mimeType};base64,${i.data}` } }))]
                            : prompt
                    }
                ]
            }), perModelTimeoutMs * 2, modelName)
            await log(modelName, completion.usage?.prompt_tokens || 0, completion.usage?.completion_tokens || 0)
            const text = completion.choices[0]?.message?.content?.trim()
            if (text) return text
            errors.push(`${modelName}: respuesta vacia`)
        } catch (e: any) {
            errors.push(`${modelName}: ${sanitize(String(e?.message || e))}`)
        }
    }
    return null
}

/**
 * Genera texto con el primer proveedor que responda.
 * Lanza error solo si fallan TODOS los proveedores configurados.
 *
 * El error incluye el motivo de cada proveedor: sin eso, en produccion
 * Next.js reemplaza el mensaje por uno generico y no hay forma de saber
 * si falto una API key, si el modelo no existe o si se acabo la cuota.
 */
export async function generateText(prompt: string, options: GenerateOptions = {}): Promise<string> {
    const errors: string[] = []
    const db = options.as?.supabase ?? await createClient()
    const userId = options.as?.userId
    const log: LogUsage = async (model, input, output) => {
        const { error } = await db.rpc('log_ai_usage', { p_model: model, p_area: options.area || 'otros', p_in: input, p_out: output, p_cost: costUsd(model, input, output), ...(userId ? { p_user: userId } : {}) })
        if (error) console.error('[ai] no se anotó el gasto:', error.message)
    }

    const paid = await withinBudget(db, userId)
    if (!paid) errors.push('Gemini: llegaste al tope de gasto en IA de este mes (se cambia en Ajustes)')
    for (const provider of providerOrder()) {
        if (provider === 'gemini' && !paid) continue
        const text = provider === 'groq'
            ? await tryGroq(prompt, options, errors, log)
            : await tryGemini(prompt, options, errors, log)
        if (text) return text
    }

    console.error('[ai] Todos los proveedores fallaron:', errors)
    throw new Error(`Ningun proveedor de IA respondio. Motivo de cada uno: ${errors.join(' | ')}`)
}

/** Extrae y parsea el primer objeto JSON válido de una respuesta de IA. */
export function parseJSON<T = any>(text: string): T {
    let str = text.trim()

    if (str.startsWith('```')) {
        str = str.replace(/^```(?:json)?/i, '').replace(/```\s*$/, '').trim()
    }

    const start = str.indexOf('{')
    const end = str.lastIndexOf('}')
    if (start !== -1 && end > start) {
        str = str.slice(start, end + 1)
    }

    try {
        return JSON.parse(str) as T
    } catch {
        console.error('[ai] JSON inválido recibido:', text.slice(0, 500))
        throw new Error('La IA no devolvió un JSON válido. Reintentá en unos segundos.')
    }
}
