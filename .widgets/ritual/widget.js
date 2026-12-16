// Ritual del día: el momento del día y el ritual que toca, con un botón que lo abre en el segundo cerebro.
const BASE = "https://segundo-cerebro-beta.vercel.app";
const M = Modifier, P = ColorProvider;
// Colores de la app: grafito con un solo ámbar ("lamp"); de día el tema claro Paper.
const K = { ground: P("#F6F4EE", "#111113"), ink: P("#1B1A18", "#ECECEE"), soft: P("#6E6A63", "#8A8A93"), box: P("#E4DFD4", "#26262B"), accent: P("#B77A1F", "#E1A54C"), onAccent: P("#1B1A18", "#111113"), track: P("#DDD8CD", "#2A2A2D") };
const PHASES = [
  { name: "Mañana", ritual: "Plan del día", from: 5, path: "/ritual", icon: "coffeeCup", sym: "cup" },
  { name: "Tarde", ritual: "Modo foco", from: 12, path: "/foco", icon: "timer", sym: "sun" },
  { name: "Noche", ritual: "Cerrar el día", from: 19, path: "/cierre", icon: "moon", sym: "moon" },
];
const SYMBOLS = {
  cup: [[1, "M33 19h3a7.5 7.5 0 0 1 0 15h-3v-4h3a3.5 3.5 0 0 0 0-7h-3zM4 43h34a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z"], [0, "M7 16h28v14a10 10 0 0 1-10 10h-8A10 10 0 0 1 7 30z"], [1, "M19 3c4 3.5-2 6 1 10h-3c-3-4 3-6.5-1-10z"]],
  sun: [[1, "M24 2L29 12L39.5 8.5L36 19L46 24L36 29L39.5 39.5L29 36L24 46L19 36L8.5 39.5L12 29L2 24L12 19L8.5 8.5L19 12z"], [0, "M13 24a11 11 0 1 0 22 0a11 11 0 1 0-22 0"]],
  moon: [[0, "M28 6.5A18 18 0 1 0 41.5 29A15 15 0 0 1 28 6.5Z"], [1, "M38 8l1.2 2.8 2.8 1.2-2.8 1.2L38 16l-1.2-2.8-2.8-1.2 2.8-1.2z"]],
};
const symbol = (name, m, tones, says) => Canvas(m.semantics({ contentDescription: says }), { viewport: [48, 48] }, d => SYMBOLS[name].forEach(([t, p]) => d.drawPath({ path: Path(p), color: tones[t] })));
const FORMATS = new Map(), formatOf = (locale, options) => { const key = locale + JSON.stringify(options); if (!FORMATS.has(key)) FORMATS.set(key, new Intl.DateTimeFormat(locale, options)); return FORMATS.get(key); };
const hourOf = (now, zone) => +formatOf("en-US", { timeZone: zone, hour: "numeric", hourCycle: "h23" }).format(new Date(now)) % 24;
const phaseAt = (now, zone) => { const h = hourOf(now, zone); return h >= 19 || h < 5 ? 2 : h >= 12 ? 1 : 0; };
// SYSTEM
const edge = ctx => (ctx.width < 150 || ctx.height < 130 ? 16 : 20);
const say = (text, size, weight, color, m = M, more) => Text(String(text), m, { fontSize: size, fontWeight: weight, color, letterSpacing: 0, maxLines: 1, overflow: TextOverflow.Ellipsis, ...(more?.maxLines > 1 && size < 20 ? { lineHeight: size * 1.3 } : {}), ...more });
const heroSize = (value, room, most = 34) => [48, 34, 28].find(s => s <= most && [...String(value)].reduce((w, c) => w + (/[a-z .,:]/.test(c) ? 0.52 : c > '⹿' ? 1 : 0.6), 0) * s <= room * 0.92) ?? 20;
const pill = (text, onClick, fill, ink, m = M, high = 40, icon) => Button(m.height(high), { onClick, shape: CircleShape, colors: ButtonDefaults.buttonColors({ containerColor: fill, contentColor: ink }), contentPadding: PaddingValues({ start: icon ? 12 : 14, end: icon ? 16 : 14 }) }, icon ? [Icon(icon, M.size(20), { bold: true }), Spacer(M.width(6))] : null, say(text, 15, FontWeight.SemiBold));
const disc = (onClick, says) => FilledIconButton(M.size(44), { onClick, colors: IconButtonDefaults.filledIconButtonColors({ containerColor: K.accent, contentColor: K.onAccent }) }, Icon("arrowRight", M.size(20), { bold: true, contentDescription: "Empezar " + says }));
const tile = icon => Box(M.size(36).background(K.box, RoundedCornerShape(12)), { contentAlignment: Alignment.Center }, Icon(icon, M.size(20), { tint: K.ink }));
const { Normal, SemiBold, Bold } = FontWeight;
const middle = { verticalAlignment: Alignment.CenterVertically };

widget = {
  initialState: {},
  refreshMinutes: 720,
  timeline(ctx) {
    const out = [], d = new Date(ctx.now);
    for (let i = 0; i < 3; i++) for (const p of PHASES) { const at = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i, p.from).getTime() + 1000; if (at > ctx.now) out.push({ at, state: {} }); }
    return out.slice(0, 7);
  },
  render(ctx) {
    const W = ctx.width, H = ctx.height, f = ctx.size, E = edge(ctx), k = phaseAt(ctx.now, ctx.timeZone), now = PHASES[k];
    const rest = [PHASES[(k + 1) % 3], PHASES[(k + 2) % 3]];
    const open = p => openUrl(BASE + p.path), tones = [K.accent, K.soft];
    const label = m => say(now.name, 15, Normal, K.soft, m);
    const heroText = (room, most) => say(now.ritual, f === "small" || f === "tall" ? 20 : heroSize(now.ritual, room, most), Bold, K.ink, M.fillMaxWidth(), { maxLines: 2 });
    const go = m => pill("Empezar", open(now), K.accent, K.onAccent, m.fillMaxWidth(), f === "large" ? 44 : 40, W - 2 * E >= 140 ? "arrowRight" : null);
    const other = (p, size, tiled = true) => Row(M.fillMaxWidth().heightIn({ min: 44 }).clickable(open(p)), { ...middle, horizontalArrangement: Arrangement.spacedBy(10) }, tiled ? tile(p.icon) : null,
      Column(M.weight(1), { verticalArrangement: Arrangement.spacedBy(2) }, say(p.ritual, size, SemiBold, K.ink, M, { maxLines: 2 }), say("Desde las " + p.from, size, Normal, K.soft)));
    const band = Column(M.fillMaxWidth(), { verticalArrangement: Arrangement.spacedBy(6) },
      Row(M.fillMaxWidth().height(10), { horizontalArrangement: Arrangement.spacedBy(6) }, PHASES.map((p, i) => Box(M.weight(1).fillMaxHeight().background(i === k ? K.accent : K.track, CircleShape)))),
      Row(M.fillMaxWidth(), { horizontalArrangement: Arrangement.spacedBy(6) }, PHASES.map((p, i) => say(p.name, 13, i === k ? Bold : Normal, i === k ? K.ink : K.soft, M.weight(1), { textAlign: TextAlign.Center }))));
    const page = M.fillMaxSize().padding(E), ground = child => Surface({ color: K.ground, contentColor: K.ink }, child);

    if (f === "wide" && H < 160) return ground(Row(page, { ...middle, horizontalArrangement: Arrangement.spacedBy(12) },
      Column(M.weight(1), label(M), Text(now.ritual, { fontWeight: Bold, letterSpacing: 0, maxLines: 1, autoSize: TextAutoSize.StepBased({ minFontSize: 20, maxFontSize: 28 }) })),
      disc(open(now), now.ritual)));
    if (f === "small") return ground(Column(page,
      Row(M.fillMaxWidth(), middle, label(M.weight(1)), symbol(now.sym, M.size(36), tones, now.name)), Spacer(M.height(4)), heroText(W - 2 * E), Spacer(M.weight(1)), go(M)));
    if (f === "wide") { const s = Math.round(Math.min(96, H - 2 * E, (W - 2 * E) * 0.3)), third = W >= 440, col = third ? (W - 2 * E - s - 32) / 2 : W - 2 * E - s - 16;
      return ground(Row(page, { horizontalArrangement: Arrangement.spacedBy(16) },
        Column(M.weight(1).fillMaxHeight(), label(M), Spacer(M.height(4)), heroText(col, 34),
          H >= 190 && !third ? say("Después: " + rest[0].ritual.toLowerCase(), 15, Normal, K.soft, M.padding({ top: 4 }), { maxLines: 2 }) : null,
          Spacer(M.weight(1)), pill("Empezar", open(now), K.accent, K.onAccent, M.fillMaxWidth(), 40, col >= 150 ? "arrowRight" : null)),
        third ? Column(M.weight(1).fillMaxHeight(), { verticalArrangement: Arrangement.spacedBy(8, Alignment.CenterVertically) }, rest.map(p => other(p, 15, W >= 560))) : null,
        Box(M.fillMaxHeight(), { contentAlignment: Alignment.Center }, symbol(now.sym, M.size(s), tones, now.name)))); }
    const big = f === "large", rows = H >= 400, narrow = W - 2 * E < 180;
    return ground(Column(page, label(M), Spacer(M.height(4)), heroText(W - 2 * E, 34),
      symbol(now.sym, M.weight(1).fillMaxWidth().padding({ vertical: 12 }), tones, now.name),
      big ? band : null, big ? Spacer(M.height(12)) : null,
      rows ? Column(M.fillMaxWidth(), { verticalArrangement: Arrangement.spacedBy(6) }, rest.map(p => other(p, big ? 15 : 13, !narrow))) : null, rows ? Spacer(M.height(12)) : null, go(M)));
  },
};
