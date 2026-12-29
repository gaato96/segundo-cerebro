-- ===============================================
-- MIGRACION 031: COPILOTO QUE ACTÚA
-- Acciones con confirmación, memoria de largo plazo, avisos por iniciativa
-- propia y control de cuánto se gasta en IA.
-- ===============================================

-- 1. Acciones propuestas: viven en el mensaje que las propuso.
ALTER TABLE assistant_messages ADD COLUMN IF NOT EXISTS actions JSONB;

-- Cambia el estado de UNA acción solo si está en el estado esperado. Así dos
-- toques seguidos (o dos dispositivos) no ejecutan la misma acción dos veces.
CREATE OR REPLACE FUNCTION move_assistant_action(p_message UUID, p_action TEXT, p_from TEXT, p_to TEXT, p_note TEXT DEFAULT NULL)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE cur JSONB; idx INT;
BEGIN
    SELECT actions INTO cur FROM assistant_messages WHERE id = p_message AND user_id = auth.uid() FOR UPDATE;
    IF cur IS NULL THEN RETURN false; END IF;
    SELECT (o - 1)::int INTO idx FROM jsonb_array_elements(cur) WITH ORDINALITY e(v, o) WHERE v->>'id' = p_action AND v->>'status' = p_from LIMIT 1;
    IF idx IS NULL THEN RETURN false; END IF;
    UPDATE assistant_messages
       SET actions = jsonb_set(cur, ARRAY[idx::text], (cur->idx) || jsonb_build_object('status', p_to, 'note', p_note))
     WHERE id = p_message AND user_id = auth.uid();
    RETURN true;
END $$;
REVOKE ALL ON FUNCTION move_assistant_action(UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION move_assistant_action(UUID, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- 2. Memoria de largo plazo
CREATE TABLE IF NOT EXISTS assistant_memories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    content TEXT NOT NULL CHECK (char_length(content) BETWEEN 3 AND 400),
    origin TEXT NOT NULL DEFAULT 'charla' CHECK (origin IN ('charla','manual','repaso')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_assistant_memories_unica ON assistant_memories(user_id, lower(content));
ALTER TABLE assistant_memories ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS assistant_memories_own ON assistant_memories;
CREATE POLICY assistant_memories_own ON assistant_memories FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Busca en todo lo escrito (diario, notas, capturas y charlas viejas) lo que
-- tenga que ver con el mensaje, sin importar de cuándo sea.
CREATE OR REPLACE FUNCTION recall_memory(p_query TEXT, p_session UUID DEFAULT NULL)
RETURNS TABLE(source TEXT, day DATE, snippet TEXT) LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
    WITH q AS (SELECT NULLIF(replace(plainto_tsquery('spanish', left(p_query, 1500))::text, ' & ', ' | '), '')::tsquery AS t),
    src AS (
        SELECT 'diario' AS source, date AS day, content FROM journal_entries WHERE user_id = auth.uid() AND content <> ''
        UNION ALL
        SELECT 'nota', updated_at::date, coalesce(title, '') || ': ' || regexp_replace(coalesce(content, ''), '<[^>]+>', ' ', 'g') FROM notes WHERE user_id = auth.uid()
        UNION ALL
        SELECT 'captura', created_at::date, content FROM mental_notes WHERE user_id = auth.uid() AND is_processed
        UNION ALL
        SELECT 'charla', created_at::date, content FROM assistant_messages
         WHERE user_id = auth.uid() AND role = 'user' AND (p_session IS NULL OR session_id <> p_session)
    )
    SELECT s.source, s.day, ts_headline('spanish', left(s.content, 8000), q.t, 'MaxWords=60, MinWords=30, StartSel="", StopSel=""')
      FROM src s, q WHERE q.t IS NOT NULL AND to_tsvector('spanish', left(s.content, 8000)) @@ q.t
     ORDER BY ts_rank_cd(to_tsvector('spanish', left(s.content, 8000)), q.t) DESC, s.day DESC LIMIT 6
$$;
REVOKE ALL ON FUNCTION recall_memory(TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION recall_memory(TEXT, UUID) TO authenticated;

-- 3. Avisos por iniciativa propia
ALTER TABLE notification_prefs ADD COLUMN IF NOT EXISTS proactive BOOLEAN DEFAULT true;

-- 4. Gasto en IA: un renglón por día, modelo y parte de la app
CREATE TABLE IF NOT EXISTS ai_usage (
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    day DATE NOT NULL,
    model TEXT NOT NULL,
    area TEXT NOT NULL,
    calls INT NOT NULL DEFAULT 0,
    input_tokens BIGINT NOT NULL DEFAULT 0,
    output_tokens BIGINT NOT NULL DEFAULT 0,
    cost_usd NUMERIC(12, 6) NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, day, model, area)
);
ALTER TABLE ai_usage ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ai_usage_own ON ai_usage;
CREATE POLICY ai_usage_own ON ai_usage FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS ai_budget_usd NUMERIC(8, 2) NOT NULL DEFAULT 10 CHECK (ai_budget_usd >= 0);

-- p_user solo cuenta para el cron (service role, sin sesión); con sesión manda auth.uid().
CREATE OR REPLACE FUNCTION log_ai_usage(p_model TEXT, p_area TEXT, p_in BIGINT, p_out BIGINT, p_cost NUMERIC, p_user UUID DEFAULT NULL)
RETURNS VOID LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
    INSERT INTO ai_usage AS u (user_id, day, model, area, calls, input_tokens, output_tokens, cost_usd)
    VALUES (COALESCE(auth.uid(), p_user), (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date, p_model, p_area, 1, p_in, p_out, p_cost)
    ON CONFLICT (user_id, day, model, area) DO UPDATE SET
        calls = u.calls + 1, input_tokens = u.input_tokens + EXCLUDED.input_tokens,
        output_tokens = u.output_tokens + EXCLUDED.output_tokens, cost_usd = u.cost_usd + EXCLUDED.cost_usd
$$;
CREATE OR REPLACE FUNCTION ai_month(p_user UUID DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
    SELECT jsonb_build_object(
        'spent', (SELECT COALESCE(sum(cost_usd), 0) FROM ai_usage WHERE user_id = COALESCE(auth.uid(), p_user)
            AND day >= date_trunc('month', now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date),
        'calls', (SELECT COALESCE(sum(calls), 0) FROM ai_usage WHERE user_id = COALESCE(auth.uid(), p_user)
            AND day >= date_trunc('month', now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date),
        'limit', (SELECT ai_budget_usd FROM profiles WHERE id = COALESCE(auth.uid(), p_user))
    )
$$;
REVOKE ALL ON FUNCTION log_ai_usage(TEXT, TEXT, BIGINT, BIGINT, NUMERIC, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION ai_month(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION log_ai_usage(TEXT, TEXT, BIGINT, BIGINT, NUMERIC, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION ai_month(UUID) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
