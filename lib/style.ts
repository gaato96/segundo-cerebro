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
 * El estilo al que apunta, sacado de las referencias que eligió en diciembre de
 * 2026 (@alaanklein y @glammerhombres en Instagram).
 */
export const STYLE_GUIDE = `
ESTILO AL QUE APUNTA: casual prolijo ("smart casual") para el día a día argentino. Nada de traje ni de marcas a la vista: buen calce, telas lisas, pocos colores que combinan entre sí.
- Colores base: azul marino, blanco, crema, beige, verde oliva, marrón, negro, gris, celeste.
- Looks de sus referencias:
  · Asado: chomba azul marino + bermuda chino beige + mocasines de gamuza marrones.
  · Pileta o quinta: camisa blanca de lino arremangada + short azul marino + sandalias de cuero marrones.
  · Tarde o sobremesa: sweater crema + chino verde oliva + zapatillas blancas lisas.
  · Trabajo informal: sobrecamisa negra abierta + remera blanca + jean oscuro recto + zapatillas blancas.
  · Trabajo más formal: camisa celeste arremangada + pantalón oscuro + cinturón y zapatos de cuero.
  · Salida: camisa verde oliva o chomba negra tejida + chino beige o azul marino + zapatillas lisas.
- Evita: camisetas de fútbol y ropa deportiva para salir, buzos canguro deformados, estampas grandes, zapatillas de correr de colores fuertes, ojotas con medias, pantalones cargo, jeans gastados que se amontonan abajo.
- Reglas: la costura del hombro cae en el hombro; el pantalón apenas toca el calzado; máximo tres colores por look; cinturón y calzado de cuero del mismo tono; si arriba va suelto, abajo recto (y al revés).
`.trim()

/** Lista base: 18 prendas que combinan entre sí. La IA la ajusta a lo que ya tiene. */
export const BASE_CAPSULE: Omit<StyleBuy, 'id' | 'price' | 'bought_at'>[] = [
    { phase: 1, name: 'Zapatillas blancas lisas', category: 'calzado', color: 'blanco', why: 'Van con todo el resto de la lista. Es la compra que más cambia el conjunto.', look_for: 'Cuero o símil cuero, sin logos grandes ni suela de correr.' },
    { phase: 1, name: 'Jean recto oscuro', category: 'pantalon', color: 'azul oscuro', why: 'Sirve para trabajar y para salir de noche.', look_for: 'Sin roturas ni lavados. Que apenas toque la zapatilla.' },
    { phase: 1, name: 'Chomba azul marino', category: 'chomba', color: 'azul marino', why: 'La del look del asado. Más arreglada que una remera, igual de cómoda.', look_for: 'Cuello firme, manga hasta la mitad del bíceps, sin escudo grande.' },
    { phase: 1, name: 'Bermuda chino beige', category: 'bermuda', color: 'beige', why: 'Reemplaza al short deportivo todo el verano.', look_for: 'Largo justo arriba de la rodilla, sin bolsillos cargo.' },
    { phase: 1, name: 'Remera blanca lisa', category: 'remera', color: 'blanco', why: 'Sola o abajo de una camisa abierta.', look_for: 'Algodón grueso que no transparente, cuello redondo firme.' },
    { phase: 1, name: 'Remera negra lisa', category: 'remera', color: 'negro', why: 'Con jean y zapatillas blancas ya es un look.', look_for: 'Mismo modelo que la blanca si te calza bien.' },
    { phase: 2, name: 'Camisa celeste', category: 'camisa', color: 'celeste', why: 'Reuniones, clientes y cenas.', look_for: 'Tela Oxford, para usar arremangada. El hombro es lo único que no se arregla.' },
    { phase: 2, name: 'Camisa blanca de lino', category: 'camisa', color: 'blanco', why: 'Verano, quinta y salidas con calor.', look_for: 'Lino o mezcla con algodón, calce suelto pero no grande.' },
    { phase: 2, name: 'Chino verde oliva', category: 'pantalon', color: 'verde oliva', why: 'Saca del jean y va con blanco, crema, negro y azul.', look_for: 'Corte recto o apenas ajustado abajo.' },
    { phase: 2, name: 'Bermuda azul marino', category: 'bermuda', color: 'azul marino', why: 'Segunda bermuda para alternar.', look_for: 'Mismo modelo que la beige.' },
    { phase: 2, name: 'Mocasines de gamuza marrones', category: 'calzado', color: 'marrón', why: 'Suben de nivel la bermuda y el chino.', look_for: 'Con medias invisibles.' },
    { phase: 2, name: 'Cinturón de cuero marrón', category: 'accesorio', color: 'marrón', why: 'Cierra el look cuando la camisa va adentro.', look_for: 'Hebilla chica, tono parecido a los mocasines.' },
    { phase: 3, name: 'Sobrecamisa negra', category: 'abrigo', color: 'negro', why: 'Abierta sobre remera blanca: el look del programador.', look_for: 'Tela firme, largo hasta la cadera.' },
    { phase: 3, name: 'Sweater crema', category: 'abrigo', color: 'crema', why: 'Otoño, con el chino oliva.', look_for: 'Cuello redondo, tejido liso.' },
    { phase: 3, name: 'Sweater gris o azul marino', category: 'abrigo', color: 'gris', why: 'Va arriba de la camisa celeste.', look_for: 'Tejido fino, para poner debajo de una campera.' },
    { phase: 3, name: 'Chino azul marino', category: 'pantalon', color: 'azul marino', why: 'El pantalón más formal sin llegar al traje.', look_for: 'Mismo corte que el oliva.' },
    { phase: 3, name: 'Botas cortas marrones', category: 'calzado', color: 'marrón', why: 'El calzado del invierno.', look_for: 'Caña al tobillo, puntera redonda.' },
    { phase: 3, name: 'Campera lisa oscura', category: 'abrigo', color: 'azul marino', why: 'El abrigo que se ve todos los días de frío.', look_for: 'Sin logos, largo a la cadera.' }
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
