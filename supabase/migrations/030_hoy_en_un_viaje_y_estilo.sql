-- ===============================================
-- MIGRACION 030
--
-- 1. today_bundle(): todo lo que necesita "Hoy" en UNA consulta. Antes se
--    abrían más de 20 conexiones a la vez y, con la base en reposo, el servidor
--    chico de Supabase tardaba 2 a 5 segundos en atenderlas.
--    Medido el 29/12/2026 en frío: 1 consulta sola 0,25 s; 14 juntas 1,7 s.
-- 2. Módulo Estilo: ropero, compras, cuidado personal y looks usados.
--
-- Es segura de repetir.
-- ===============================================

-- ------------------------------------------------------------
-- MODULO ESTILO
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS style_profiles (
    user_id     UUID PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
    height_cm   INT,
    build       TEXT,
    size_top    TEXT,
    size_bottom TEXT,
    size_shoe   TEXT,
    hair        TEXT,
    beard       TEXT,
    skin_tone   TEXT,
    colors_yes  TEXT,
    colors_no   TEXT,
    budget      NUMERIC(12,2),
    goal        TEXT,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS garments (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    category    TEXT NOT NULL DEFAULT 'remera',
    color       TEXT,
    -- salir: apta para salir · casa: entrecasa · baja: donar o tirar
    use_for     TEXT NOT NULL DEFAULT 'salir' CHECK (use_for IN ('salir','casa','baja')),
    condition   TEXT NOT NULL DEFAULT 'buena' CHECK (condition IN ('nueva','buena','gastada')),
    fit         TEXT NOT NULL DEFAULT 'bien'  CHECK (fit IN ('bien','chica','grande')),
    notes       TEXT,
    photo_path  TEXT,
    wear_count  INT NOT NULL DEFAULT 0,
    last_worn   DATE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_garments_user ON garments(user_id, category);

CREATE TABLE IF NOT EXISTS style_buys (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    category    TEXT NOT NULL DEFAULT 'remera',
    color       TEXT,
    why         TEXT,
    look_for    TEXT,
    phase       INT NOT NULL DEFAULT 1 CHECK (phase BETWEEN 1 AND 3),
    position    INT NOT NULL DEFAULT 0,
    price       NUMERIC(12,2),
    bought_at   DATE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_style_buys_user ON style_buys(user_id, phase, position);

CREATE TABLE IF NOT EXISTS care_routines (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    title         TEXT NOT NULL,
    every_days    INT NOT NULL DEFAULT 1 CHECK (every_days BETWEEN 1 AND 365),
    reminder_time TIME,
    note          TEXT,
    position      INT NOT NULL DEFAULT 0,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, title)
);

CREATE TABLE IF NOT EXISTS care_logs (
    routine_id  UUID NOT NULL REFERENCES care_routines(id) ON DELETE CASCADE,
    user_id     UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    date        DATE NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (routine_id, date)
);
CREATE INDEX IF NOT EXISTS idx_care_logs_user ON care_logs(user_id, date DESC);

CREATE TABLE IF NOT EXISTS outfit_logs (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    date        DATE NOT NULL,
    occasion    TEXT,
    garment_ids UUID[] NOT NULL DEFAULT '{}',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_outfit_logs_user ON outfit_logs(user_id, date DESC);

DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['style_profiles','garments','style_buys','care_routines','care_logs','outfit_logs'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_own', t);
        EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id)', t || '_own', t);
    END LOOP;
END $$;

-- Fotos del ropero: bucket privado, cada usuario solo ve su carpeta.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('ropero', 'ropero', false, 3145728, ARRAY['image/jpeg','image/webp'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "ropero_own" ON storage.objects;
CREATE POLICY "ropero_own" ON storage.objects FOR ALL TO authenticated
    USING (bucket_id = 'ropero' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text)
    WITH CHECK (bucket_id = 'ropero' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

-- Marcar un look como usado: guarda el registro y suma el uso en una transacción.
CREATE OR REPLACE FUNCTION wear_outfit(p_date DATE, p_occasion TEXT, p_ids UUID[])
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
    INSERT INTO outfit_logs (user_id, date, occasion, garment_ids) VALUES (auth.uid(), p_date, p_occasion, p_ids);
    UPDATE garments SET wear_count = wear_count + 1, last_worn = p_date WHERE user_id = auth.uid() AND id = ANY(p_ids);
$$;

-- ------------------------------------------------------------
-- HOY EN UN SOLO VIAJE
-- SECURITY INVOKER: siguen valiendo las reglas RLS de cada tabla.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION today_bundle(p_year INT, p_quarter INT)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $$
DECLARE
    uid     UUID := auth.uid();
    local_t TIMESTAMP := now() AT TIME ZONE 'America/Argentina/Buenos_Aires';
    cal     DATE := local_t::date;
    prof    profiles%ROWTYPE;
    cutoff  INT;
    d       DATE;
    week    DATE;
    ritual  jsonb;
BEGIN
    IF uid IS NULL THEN RETURN NULL; END IF;
    SELECT * INTO prof FROM profiles WHERE id = uid;
    cutoff := LEAST(GREATEST(COALESCE(prof.day_cutoff_hour, 4), 0), 12);
    d := CASE WHEN extract(hour FROM local_t) < cutoff THEN cal - 1 ELSE cal END;
    week := cal - (extract(isodow FROM cal)::int - 1);
    SELECT to_jsonb(m) INTO ritual FROM morning_ritual_logs m WHERE m.user_id = uid AND m.date = d LIMIT 1;

    RETURN jsonb_build_object(
        'date', d, 'calendar_date', cal, 'cutoff', cutoff,
        'last_sync', prof.last_recurring_sync,
        'minimal', COALESCE(prof.minimal_mode, false),
        'routine', prof.ideal_routine_json,
        'ritual', ritual,
        'tasks', (SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.priority), '[]') FROM (
            SELECT * FROM tasks t WHERE t.user_id = uid AND t.status IN ('Todo','InProgress','Done')
              AND (t.planned_date = d OR (t.planned_date IS NULL AND t.due_date <= d))
            ORDER BY t.priority LIMIT 40) x),
        'focus', (SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]') FROM tasks t
            WHERE t.user_id = uid AND t.id::text IN (
                SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(ritual->'mit_task_ids') = 'array' THEN ritual->'mit_task_ids' ELSE '[]' END))),
        'events', (SELECT COALESCE(jsonb_agg(to_jsonb(e) ORDER BY e.start_time NULLS FIRST), '[]') FROM events e WHERE e.user_id = uid AND e.event_date = d),
        'habits', (SELECT COALESCE(jsonb_agg(to_jsonb(h) ORDER BY h.time_of_day), '[]') FROM habits h WHERE h.user_id = uid AND h.is_active),
        'habit_logs', (SELECT COALESCE(jsonb_agg(jsonb_build_object('habit_id', l.habit_id, 'completed_at', l.completed_at)), '[]')
            FROM habit_logs l WHERE l.user_id = uid AND l.completed_at >= ((d - 6)::timestamp AT TIME ZONE 'America/Argentina/Buenos_Aires')),
        'inbox', (SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC), '[]') FROM (
            SELECT id, content, created_at FROM mental_notes WHERE user_id = uid AND is_processed = false ORDER BY created_at DESC LIMIT 2) x),
        'inbox_count', (SELECT count(*) FROM mental_notes WHERE user_id = uid AND is_processed = false),
        'month', (SELECT COALESCE(jsonb_agg(jsonb_build_object('type', f.type, 'amount', f.amount)), '[]') FROM finances f WHERE f.user_id = uid AND f.month_year = to_char(cal, 'YYYY-MM')),
        'spent_today', (SELECT COALESCE(sum(f.amount), 0) FROM finances f WHERE f.user_id = uid AND f.type = 'Variable' AND f.occurred_on = d),
        'book', (SELECT to_jsonb(x) FROM (SELECT id, title, author, cover, current_page, page_count, progress_updated_at FROM books
            WHERE user_id = uid AND status = 'reading' ORDER BY progress_updated_at DESC LIMIT 1) x),
        'closed', EXISTS (SELECT 1 FROM evening_ritual_logs WHERE user_id = uid AND date = d),
        'objectives', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', o.id, 'title', o.title)), '[]') FROM objectives o WHERE o.user_id = uid),
        'sticky', (SELECT COALESCE(jsonb_agg(to_jsonb(s) ORDER BY s.position_index, s.created_at), '[]') FROM sticky_notes s WHERE s.user_id = uid),
        'weekly', (SELECT COALESCE(jsonb_agg(jsonb_build_object('week_start_date', w.week_start_date, 'weekly_goals', w.weekly_goals, 'reflection', w.reflection)), '[]')
            FROM weekly_plans w WHERE w.user_id = uid AND w.week_start_date IN (week, week - 7)),
        'review', (SELECT jsonb_build_object('status', r.status, 'completed_at', r.completed_at) FROM quarterly_reviews r WHERE r.user_id = uid AND r.year = p_year AND r.quarter = p_quarter LIMIT 1),
        'last_activity', (SELECT max(v) FROM (
            SELECT max((completed_at AT TIME ZONE 'America/Argentina/Buenos_Aires')::date) v FROM habit_logs WHERE user_id = uid
            UNION ALL SELECT max(date) FROM morning_ritual_logs WHERE user_id = uid
            UNION ALL SELECT max(date) FROM evening_ritual_logs WHERE user_id = uid
            UNION ALL SELECT max(date) FROM journal_entries WHERE user_id = uid
            UNION ALL SELECT max((created_at AT TIME ZONE 'America/Argentina/Buenos_Aires')::date) FROM finances WHERE user_id = uid
            UNION ALL SELECT max((updated_at AT TIME ZONE 'America/Argentina/Buenos_Aires')::date) FROM tasks WHERE user_id = uid AND status = 'Done'
            UNION ALL SELECT max((created_at AT TIME ZONE 'America/Argentina/Buenos_Aires')::date) FROM mental_notes WHERE user_id = uid
            UNION ALL SELECT max(date) FROM daily_commitments WHERE user_id = uid) z),
        'care', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'every_days', c.every_days, 'last_done', l.last_done) ORDER BY c.position), '[]')
            FROM care_routines c LEFT JOIN LATERAL (SELECT max(date) last_done FROM care_logs WHERE routine_id = c.id) l ON true
            WHERE c.user_id = uid)
    );
END $$;

REVOKE ALL ON FUNCTION today_bundle(INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION today_bundle(INT, INT) TO authenticated;
REVOKE ALL ON FUNCTION wear_outfit(DATE, TEXT, UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION wear_outfit(DATE, TEXT, UUID[]) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- Lo mismo para la pantalla Estilo: un solo viaje.
CREATE OR REPLACE FUNCTION style_bundle()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
    SELECT jsonb_build_object(
        'profile', (SELECT to_jsonb(p) FROM style_profiles p WHERE p.user_id = auth.uid()),
        'body', (SELECT jsonb_build_object('height_cm', n.height_cm, 'weight_kg', n.weight_kg, 'age', n.age) FROM nutrition_profiles n WHERE n.user_id = auth.uid() LIMIT 1),
        'garments', (SELECT COALESCE(jsonb_agg(to_jsonb(g) ORDER BY g.category, g.created_at DESC), '[]') FROM garments g WHERE g.user_id = auth.uid()),
        'buys', (SELECT COALESCE(jsonb_agg(to_jsonb(b) ORDER BY b.phase, b.position, b.created_at), '[]') FROM style_buys b WHERE b.user_id = auth.uid()),
        'care', (SELECT COALESCE(jsonb_agg(to_jsonb(c) || jsonb_build_object(
                'last_done', (SELECT max(date) FROM care_logs l WHERE l.routine_id = c.id),
                'days', (SELECT COALESCE(jsonb_agg(l.date ORDER BY l.date DESC), '[]') FROM care_logs l WHERE l.routine_id = c.id AND l.date > current_date - 90)
            ) ORDER BY c.position, c.created_at), '[]') FROM care_routines c WHERE c.user_id = auth.uid()),
        'worn', (SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.date DESC), '[]') FROM (SELECT * FROM outfit_logs WHERE user_id = auth.uid() ORDER BY date DESC, created_at DESC LIMIT 12) x)
    )
$$;
REVOKE ALL ON FUNCTION style_bundle() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION style_bundle() TO authenticated;
NOTIFY pgrst, 'reload schema';

-- El Copiloto suma la personalidad "estilista".
ALTER TABLE assistant_sessions DROP CONSTRAINT IF EXISTS assistant_sessions_persona_check;
ALTER TABLE assistant_sessions ADD CONSTRAINT assistant_sessions_persona_check
    CHECK (persona IN ('terapeuta','coach','amigo','socio','estratega','nutricionista','estilista'));
