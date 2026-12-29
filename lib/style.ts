import { daysSince } from '@/lib/quarter'

/** Datos y reglas del módulo Estilo, compartidos entre servidor y pantalla. */

export type UseFor = 'salir' | 'casa' | 'baja'
export type Condition = 'nueva' | 'buena' | 'gastada'
export type Fit = 'bien' | 'chica' | 'grande'

export interface Garment {
    id: string; name: string; category: string; color: string | null
    use_for: UseFor; condition: Condition; fit: Fit; notes: string | null
    photo_path: string | null; photo_url?: string | null
    wear_count: number; last_worn: string | null
}
export interface StyleBuy {
    id: string; name: string; category: string; color: string | null
    why: string | null; look_for: string | null; phase: number; price: number | null; bought_at: string | null
}
export interface CareRoutine {
    id: string; title: string; every_days: number; reminder_time: string | null; note: string | null
    last_done: string | null; days: string[]
}
export interface StyleProfile {
    height_cm: number | null; build: string | null; size_top: string | null; size_bottom: string | null; size_shoe: string | null
    hair: string | null; beard: string | null; skin_tone: string | null
    colors_yes: string | null; colors_no: string | null; budget: number | null; goal: string | null
}
export interface Look {
    title: string
    garment_ids: string[]
    why: string
    details: string
    missing: string | null
}

export const CATEGORIES = [
    { id: 'remera', label: 'Remera', plural: 'Remeras' },
    { id: 'chomba', label: 'Chomba', plural: 'Chombas' },
    { id: 'camisa', label: 'Camisa', plural: 'Camisas' },
    { id: 'abrigo', label: 'Abrigo', plural: 'Abrigos' },
    { id: 'pantalon', label: 'Pantalón', plural: 'Pantalones' },
    { id: 'bermuda', label: 'Bermuda', plural: 'Bermudas' },
    { id: 'calzado', label: 'Calzado', plural: 'Calzado' },
    { id: 'accesorio', label: 'Accesorio', plural: 'Accesorios' },
    { id: 'deporte', label: 'Deporte', plural: 'Deporte' }
] as const
export const categoryOf = (id: unknown) => CATEGORIES.some(c => c.id === id) ? String(id) : 'remera'

export const OCCASIONS = [
    { id: 'pareja', label: 'Salida en pareja' },
    { id: 'amigos', label: 'Juntada o cumpleaños' },
    { id: 'asado', label: 'Asado en familia' },
    { id: 'trabajo', label: 'Reunión o cliente' },
    { id: 'diario', label: 'Todos los días' },
    { id: 'evento', label: 'Evento elegante' }
] as const

export const CLIMATES = [
    { id: 'calor', label: 'Calor' },
    { id: 'templado', label: 'Templado' },
    { id: 'frio', label: 'Frío' }
] as const

/** Clima probable según el mes en Argentina; en la pantalla se cambia con un toque. */
export function climateForMonth(month: number): 'calor' | 'templado' | 'frio' {
    if (month >= 11 || month <= 3) return 'calor'
    return month >= 6 && month <= 8 ? 'frio' : 'templado'
}

export const CARE_DEFAULTS = [
    { title: 'Ducha', every_days: 1 },
    { title: 'Barba', every_days: 3 },
    { title: 'Corte de pelo', every_days: 25 }
]
export const CARE_IDEAS = [
    { title: 'Cortarse las uñas', every_days: 10 },
    { title: 'Limpieza de cara', every_days: 1 },
    { title: 'Perfilar cejas y nuca', every_days: 14 },
    { title: 'Limpiar las zapatillas', every_days: 14 },
    { title: 'Lavar y planchar la ropa de salir', every_days: 7 }
]

export interface CareState { due: boolean; daysAgo: number | null; label: string }

export function careStatus(lastDone: string | null, everyDays: number, today: string): CareState {
    const daysAgo = daysSince(lastDone, today)
    if (daysAgo === null) return { due: true, daysAgo: null, label: 'sin registrar' }
    const left = everyDays - daysAgo
    if (left < 0) return { due: true, daysAgo, label: `${-left} ${left === -1 ? 'día' : 'días'} de atraso` }
    if (left === 0) return { due: true, daysAgo, label: 'toca hoy' }
    return { due: false, daysAgo, label: left === 1 ? 'toca mañana' : `en ${left} días` }
}

/**
 * El estilo al que apunta. Sale de su tablero de Pinterest (85 fotos, diciembre
 * de 2026) y de los canales que sigue (@alaanklein_ y @JoseZunigaEspanol). El
 * tablero manda: donde un canal pide mocasines o sastrería, él usa zapatillas.
 */
export const STYLE_GUIDE = `
ESTILO AL QUE APUNTA: elegante con zapatillas ("smart casual"). Quiere verse atractivo y arreglado sin dejar las zapatillas. NO quiere streetwear ni look urbano.
- CALZADO: usa zapatillas todos los días. Por defecto, zapatillas bajas y lisas de cuero o símil: blancas primero, después negras, beige o grises, con suela del mismo tono y sin logos grandes. No le propongas zapatos ni mocasines salvo que la ocasión sea "Evento elegante" o que él los pida; ahí, como opción y no como condición.
- LO QUE MÁS SE REPITE EN SU TABLERO:
  · Camisa lisa (blanca, azul marino, celeste, verde oliva) arremangada y con uno o dos botones abiertos + chino beige o arena + zapatillas blancas.
  · Chomba o remera ajustada al cuerpo sin apretar, en negro, azul marino, blanco u oliva + chino gris, beige o negro + zapatillas blancas.
  · Verano: camisa manga corta o chomba oscura + bermuda beige, gris o azul marino arriba de la rodilla + zapatillas blancas y medias que no se ven.
  · Media estación: sweater fino liso (negro, azul marino, crema) + jean azul o chino beige u oliva + zapatillas blancas.
  · Frío: sobrecamisa, campera de jean o campera lisa abierta sobre remera blanca + pantalón oscuro + zapatillas lisas.
  · Detalles: reloj clásico, lentes de sol, a lo sumo una pulsera o cadenita fina.
- Colores base: blanco, negro, azul marino, beige o arena, gris, verde oliva, celeste. Máximo tres por look. Los claros abajo levantan todo el conjunto.
- PANTALÓN CARGO O CON PUÑO: le gusta (hay varios en el tablero). Sirve solo si es liso, entallado, en beige, oliva, gris o negro, y arriba va algo prolijo (chomba, remera lisa). Para el día a día; no para una cena ni una reunión.
- EVITA (es lo que lo lleva a urbano): buzos con capucha para salir, estampas y letras grandes, jeans con roturas, ropa oversize, joggers con tiras o logos, zapatillas de correr o de colores fuertes, gorra para salir, camisetas de fútbol.
- REGLAS DE CALCE: la costura del hombro cae justo en el hueso (es lo único que no se arregla); pantalón recto o apenas entallado, ni chupín ni ancho; el largo apenas toca la zapatilla. Ropa barata que calza bien se ve mejor que ropa cara que no.
- ANTES DE SALIR: ropa planchada, zapatillas limpias, camisa arremangada pareja, perfume. Cinturón liso del tono del calzado o del reloj cuando la camisa va adentro.
- PARA COMPRAR: solo si combina con al menos tres prendas que ya tiene. Ante la duda, chomba antes que remera y tela natural (algodón, lino) antes que sintética.
`.trim()

/** Lista base: 18 prendas que combinan entre sí. La IA la ajusta a lo que ya tiene. */
export const BASE_CAPSULE: Omit<StyleBuy, 'id' | 'price' | 'bought_at'>[] = [
    { phase: 1, name: 'Zapatillas blancas lisas', category: 'calzado', color: 'blanco', why: 'Están en casi todas las fotos de tu tablero. Van con el resto de la lista entera.', look_for: 'Bajas, de cuero o símil, suela blanca, sin logo grande ni forma de correr.' },
    { phase: 1, name: 'Chino beige', category: 'pantalon', color: 'beige', why: 'El pantalón que más se repite en tus fotos: levanta cualquier camisa o chomba.', look_for: 'Tono arena, corte recto o apenas entallado. Que apenas toque la zapatilla.' },
    { phase: 1, name: 'Chomba negra', category: 'chomba', color: 'negro', why: 'Más arreglada que una remera e igual de cómoda. Con el chino beige ya salís.', look_for: 'Cuello firme, manga a mitad del bíceps, sin escudo grande.' },
    { phase: 1, name: 'Camisa blanca de lino', category: 'camisa', color: 'blanco', why: 'La primera foto de tu tablero: blanca, arremangada, con chino beige y zapatillas.', look_for: 'Lino o mezcla con algodón. El hombro tiene que calzar justo.' },
    { phase: 1, name: 'Bermuda chino beige', category: 'bermuda', color: 'beige', why: 'Reemplaza al short deportivo todo el verano.', look_for: 'Largo justo arriba de la rodilla, sin bolsillos a los costados.' },
    { phase: 1, name: 'Remera blanca lisa', category: 'remera', color: 'blanco', why: 'Sola con bermuda, o abajo de una camisa abierta.', look_for: 'Algodón grueso que no transparente, cuello redondo firme, al cuerpo sin apretar.' },
    { phase: 2, name: 'Camisa azul marino', category: 'camisa', color: 'azul marino', why: 'Con chino beige y zapatillas blancas es otra de tus fotos. Sirve para una cena.', look_for: 'Lisa, para usar arremangada y con un botón abierto.' },
    { phase: 2, name: 'Jean recto azul oscuro', category: 'pantalon', color: 'azul oscuro', why: 'Para trabajar y para salir de noche.', look_for: 'Sin roturas ni lavados claros.' },
    { phase: 2, name: 'Chomba azul marino', category: 'chomba', color: 'azul marino', why: 'Va con el chino gris, el beige y la bermuda.', look_for: 'Mismo modelo que la negra si te calza bien.' },
    { phase: 2, name: 'Chino gris', category: 'pantalon', color: 'gris', why: 'Combina con negro, blanco, azul marino y celeste.', look_for: 'Gris medio, corte recto o apenas entallado.' },
    { phase: 2, name: 'Remera verde oliva', category: 'remera', color: 'verde oliva', why: 'Con bermuda azul marino, igual que en tu tablero.', look_for: 'Lisa, mismo calce que la blanca.' },
    { phase: 2, name: 'Bermuda azul marino', category: 'bermuda', color: 'azul marino', why: 'La segunda bermuda, para alternar con la beige.', look_for: 'Mismo modelo que la beige.' },
    { phase: 2, name: 'Camisa celeste', category: 'camisa', color: 'celeste', why: 'Reuniones, clientes y salidas con bermuda clara.', look_for: 'Tela Oxford, sin bolsillos llamativos.' },
    { phase: 2, name: 'Reloj clásico', category: 'accesorio', color: 'plateado', why: 'Aparece en la mayoría de tus fotos y termina el look.', look_for: 'Cuadrante simple, malla de metal o de cuero. Que no sea deportivo.' },
    { phase: 3, name: 'Sweater negro fino', category: 'abrigo', color: 'negro', why: 'Con chino beige y zapatillas blancas: está entre tus primeras fotos.', look_for: 'Cuello redondo, tejido liso, al cuerpo.' },
    { phase: 3, name: 'Chino verde oliva', category: 'pantalon', color: 'verde oliva', why: 'Para usar con sweater crema, blanco o negro.', look_for: 'Mismo corte que el beige.' },
    { phase: 3, name: 'Sobrecamisa oliva o gris', category: 'abrigo', color: 'verde oliva', why: 'Abierta sobre la remera blanca, con jean.', look_for: 'Tela firme, largo hasta la cadera.' },
    { phase: 3, name: 'Campera lisa oscura', category: 'abrigo', color: 'negro', why: 'El abrigo que se ve todos los días de frío.', look_for: 'Sin logos, largo a la cadera, sin capucha.' }
]

export const PHASES: Record<number, { label: string; hint: string }> = {
    1: { label: 'Primero', hint: 'Con esto ya tenés para salir varias veces sin repetir' },
    2: { label: 'Después', hint: 'Multiplica las combinaciones' },
    3: { label: 'Para el frío', hint: 'Comprar hacia marzo o abril' }
}

export function describeGarment(g: Garment): string {
    const bits = [g.name, g.color, `uso: ${g.use_for === 'salir' ? 'para salir' : g.use_for === 'casa' ? 'entrecasa' : 'dar de baja'}`, g.condition === 'gastada' && 'gastada', g.fit !== 'bien' && `le queda ${g.fit}`, g.notes, g.last_worn && `usada por última vez ${g.last_worn}`]
    return `${categoryOf(g.category)}: ${bits.filter(Boolean).join(', ')}`
}
