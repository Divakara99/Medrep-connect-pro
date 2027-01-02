-- Foreground-only, explicit opt-in location sharing for signed-in job seekers.
-- One row per user is overwritten on each update; there is no location history.
-- Admins read this data only through the MFA-protected admin-mobile-console.
BEGIN;

CREATE TABLE IF NOT EXISTS public.user_live_locations (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  sharing_enabled boolean NOT NULL DEFAULT false,
  latitude double precision,
  longitude double precision,
  accuracy_m double precision,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  location_updated_at timestamptz,
  CONSTRAINT user_live_locations_latitude_range CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  CONSTRAINT user_live_locations_longitude_range CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  CONSTRAINT user_live_locations_accuracy_nonnegative CHECK (accuracy_m IS NULL OR accuracy_m >= 0)
);

ALTER TABLE public.user_live_locations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_live_locations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.user_live_locations TO authenticated;
GRANT ALL ON public.user_live_locations TO service_role;

DROP POLICY IF EXISTS user_live_locations_read_own ON public.user_live_locations;
CREATE POLICY user_live_locations_read_own ON public.user_live_locations
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS user_live_locations_insert_own ON public.user_live_locations;
CREATE POLICY user_live_locations_insert_own ON public.user_live_locations
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS user_live_locations_update_own ON public.user_live_locations;
CREATE POLICY user_live_locations_update_own ON public.user_live_locations
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE INDEX IF NOT EXISTS user_live_locations_last_seen_idx
  ON public.user_live_locations(last_seen_at DESC)
  WHERE sharing_enabled = true;

COMMENT ON TABLE public.user_live_locations IS
  'Current foreground location only, with explicit user opt-in. Rows are overwritten rather than historized and are visible to admins only through the MFA-gated admin edge function.';

-- Remove abandoned shares shortly after an app is backgrounded or closed.
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
DO $$
DECLARE
  existing_job bigint;
BEGIN
  SELECT jobid INTO existing_job FROM cron.job WHERE jobname = 'purge-stale-user-live-locations';
  IF existing_job IS NOT NULL THEN
    PERFORM cron.unschedule(existing_job);
  END IF;
  PERFORM cron.schedule(
    'purge-stale-user-live-locations',
    '* * * * *',
    'DELETE FROM public.user_live_locations WHERE last_seen_at < now() - interval ''90 seconds'';'
  );
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
