-- ===============================================
-- MIGRACION 029: VELOCIDAD DE CARGA
--
-- 1. profiles.last_recurring_sync: el día en que ya se generaron las tareas
--    recurrentes. Antes cada servidor nuevo de Vercel lo recalculaba antes de
--    mostrar "Hoy"; ahora alcanza con mirar esta fecha.
--
-- 2. Despertador cada 5 minutos: Vercel apaga el servidor cuando nadie lo usa
--    y la primera pantalla tarda varios segundos en arrancarlo. Supabase lo
--    llama seguido para que siga despierto. No necesita secreto: /api/ping no
--    toca datos.
--
-- Se puede pegar entera en el SQL Editor de Supabase. Es segura de repetir.
-- ===============================================

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS last_recurring_sync DATE;

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

SELECT cron.unschedule('segundo-cerebro-despertador')
 WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'segundo-cerebro-despertador');

SELECT cron.schedule(
    'segundo-cerebro-despertador',
    '*/5 * * * *',
    $$
    SELECT net.http_get(
        url := 'https://segundo-cerebro-beta.vercel.app/api/ping',
        timeout_milliseconds := 10000
    );
    $$
);

-- Para ver si está corriendo:
--   SELECT * FROM cron.job_run_details ORDER BY start_time DESC LIMIT 10;
-- Para apagarlo:
--   SELECT cron.unschedule('segundo-cerebro-despertador');
