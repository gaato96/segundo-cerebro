// Inbox: un toque para capturar una idea en el segundo cerebro, y accesos para procesar el inbox.
const BASE = "https://segundo-cerebro-beta.vercel.app";
const M = Modifier, P = ColorProvider;
// Colores de la app: grafito con un solo ámbar ("lamp"); de día el tema claro Paper.
const K = { ground: P("#F6F4EE", "#111113"), ink: P("#1B1A18", "#ECECEE"), soft: P("#6E6A63", "#8A8A93"), box: P("#E4DFD4", "#26262B"), line: P("#B5AFA3", "#4A4A50"), accent: P("#B77A1F", "#E1A54C"), onAccent: P("#1B1A18", "#111113") };
const CAPTURE = BASE + "/?capturar=1";
const PLACES = [{ name: "Inbox", path: "/inbox", icon: "archive" }, { name: "Ideas", path: "/ideas", icon: "lightbulb" }, { name: "Notas", path: "/notas", icon: "note" }];
const TRAY = [[1, "M21 3h6v8h8v6h-8v8h-6v-8h-8v-6h8z"], [0, "M4 27h11l3 6h12l3-6h11v12a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"]];
const tray = (m, tones) => Canvas(m.semantics({ contentDescription: "Capturar" }), { viewport: [48, 48] }, d => TRAY.forEach(([t, p]) => d.drawPath({ path: Path(p), color: tones[t] })));
// SYSTEM
const edge = ctx => (ctx.width < 150 || ctx.height < 130 ? 16 : 20);
const say = (text, size, weight, color, m = M, more) => Text(String(text), m, { fontSize: size, fontWeight: weight, color, letterSpacing: 0, maxLines: 1, overflow: TextOverflow.Ellipsis, ...(more?.maxLines > 1 && size < 20 ? { lineHeight: size * 1.3 } : {}), ...more });
const pill = (text, onClick, m = M, high = 40, icon) => Button(m.height(high), { onClick, shape: CircleShape, colors: ButtonDefaults.buttonColors({ containerColor: K.accent, contentColor: K.onAccent }), contentPadding: PaddingValues({ start: icon ? 12 : 14, end: icon ? 16 : 14 }) }, icon ? [Icon(icon, M.size(20), { bold: true }), Spacer(M.width(6))] : null, say(text, 15, FontWeight.SemiBold));
const quiet = (text, onClick, m = M, high = 40) => OutlinedButton(m.height(high), { onClick, shape: CircleShape, border: BorderStroke(1, K.line), colors: ButtonDefaults.outlinedButtonColors({ contentColor: K.ink }), contentPadding: PaddingValues({ horizontal: 12 }) }, say(text, 15, FontWeight.Medium));
const iconKey = (icon, says, onClick, m = M) => IconButton(m.size(40), { onClick }, Icon(icon, M.size(20), { tint: K.ink, contentDescription: says }));
const { Normal, SemiBold, Bold } = FontWeight;
const middle = { verticalAlignment: Alignment.CenterVertically };

widget = {
  initialState: {},
  render(ctx) {
    const W = ctx.width, H = ctx.height, f = ctx.size, E = edge(ctx), tones = [K.accent, K.soft];
    const capture = openUrl(CAPTURE), inbox = openUrl(BASE + "/inbox");
    const label = m => say("Inbox", 15, Normal, K.soft, m);
    const hero = (size, m = M) => say("Vaciá la cabeza", size, Bold, K.ink, m, { maxLines: 2 });
    const go = (m, room) => pill("Capturar", capture, m.fillMaxWidth(), f === "large" ? 44 : 40, room >= 140 ? "add" : null);
    const keys = Row(M.fillMaxWidth(), { horizontalArrangement: Arrangement.spacedBy(8) }, PLACES.map(p =>
      Column(M.weight(1).heightIn({ min: 64 }).clip(RoundedCornerShape(12)).background(K.box).clickable(openUrl(BASE + p.path)).padding({ vertical: 10 }), { horizontalAlignment: Alignment.CenterHorizontally, verticalArrangement: Arrangement.spacedBy(4, Alignment.CenterVertically) },
        Icon(p.icon, M.size(20), { tint: K.ink }), say(p.name, 13, SemiBold, K.ink))));
    const ground = child => Surface({ color: K.ground, contentColor: K.ink }, child), page = M.fillMaxSize().padding(E);

    if (f === "wide" && H < 160) return ground(Row(page, { ...middle, horizontalArrangement: Arrangement.spacedBy(12) },
      tray(M.size(44), tones), Column(M.weight(1), label(M), Text("Vaciá la cabeza", { fontWeight: Bold, letterSpacing: 0, maxLines: 2, lineHeight: 22, autoSize: TextAutoSize.StepBased({ minFontSize: 17, maxFontSize: 20 }) })),
      iconKey("archive", "Procesar inbox", inbox), FilledIconButton(M.size(44), { onClick: capture, colors: IconButtonDefaults.filledIconButtonColors({ containerColor: K.accent, contentColor: K.onAccent }) }, Icon("add", M.size(20), { bold: true, contentDescription: "Capturar" }))));
    if (f === "small") return ground(Column(page,
      Row(M.fillMaxWidth(), middle, label(M.weight(1)), iconKey("archive", "Procesar inbox", inbox, M.size(32))),
      Box(M.weight(1).fillMaxWidth().padding({ vertical: 8 }), { contentAlignment: Alignment.CenterStart }, tray(M.fillMaxHeight().aspectRatio(1), tones)),
      go(M, W - 2 * E)));
    if (f === "wide") { const s = Math.round(Math.min(96, H - 2 * E, (W - 2 * E) * 0.3)), col = W - 2 * E - s - 16, two = col >= 210;
      return ground(Row(page, { horizontalArrangement: Arrangement.spacedBy(16) },
        Column(M.weight(1).fillMaxHeight(), label(M), Spacer(M.height(4)), hero(col >= 230 ? 28 : 20), Spacer(M.weight(1)),
          two ? Row(M.fillMaxWidth(), { horizontalArrangement: Arrangement.spacedBy(8) }, go(M.weight(1), (col - 8) / 2), quiet("Procesar", inbox, M.weight(1))) : go(M, col)),
        Box(M.fillMaxHeight().clickable(capture), { contentAlignment: Alignment.Center }, tray(M.size(s), tones)))); }
    const big = f === "large";
    return ground(Column(page, label(M), Spacer(M.height(4)), hero(big ? 28 : 20),
      Box(M.weight(1).fillMaxWidth().clickable(capture).padding({ vertical: 12 }), { contentAlignment: Alignment.Center }, tray(M.fillMaxHeight().aspectRatio(1), tones)),
      big ? keys : null, big ? Spacer(M.height(12)) : null,
      go(M, W - 2 * E), big ? null : Spacer(M.height(8)), big ? null : quiet("Procesar", inbox, M.fillMaxWidth())));
  },
};
