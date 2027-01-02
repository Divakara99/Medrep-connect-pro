-- Foreground app presence, independent of the optional location-sharing feature.
-- One row per account; heartbeat updates overwrite the row, never form a history.
BEGIN;

CREATE TABLE IF NOT EXISTS public.user_app_presence (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  is_online boolean NOT NULL DEFAULT false,
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS user_app_presence_online_seen_idx
  ON public.user_app_presence (last_seen_at DESC) WHERE is_online = true;

ALTER TABLE public.user_app_presence ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_app_presence_read_own ON public.user_app_presence;
CREATE POLICY user_app_presence_read_own ON public.user_app_presence
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS user_app_presence_insert_own ON public.user_app_presence;
CREATE POLICY user_app_presence_insert_own ON public.user_app_presence
  FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS user_app_presence_update_own ON public.user_app_presence;
CREATE POLICY user_app_presence_update_own ON public.user_app_presence
  FOR UPDATE TO authenticated USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

REVOKE ALL ON public.user_app_presence FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.user_app_presence TO authenticated;

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
DO $$
DECLARE existing_job bigint;
BEGIN
  SELECT jobid INTO existing_job FROM cron.job WHERE jobname = 'purge-stale-user-app-presence';
  IF existing_job IS NOT NULL THEN PERFORM cron.unschedule(existing_job); END IF;
  PERFORM cron.schedule(
    'purge-stale-user-app-presence',
    '* * * * *',
    'DELETE FROM public.user_app_presence WHERE last_seen_at < now() - interval ''90 seconds'';'
  );
END;
$$;

COMMENT ON TABLE public.user_app_presence IS
  'Latest foreground app heartbeat only. Independent of location permission; one overwritten row per user, no history.';

NOTIFY pgrst, 'reload schema';
COMMIT;
