-- One-hour contact unlocks granted only by the verified AdMob SSV callback.
-- The existing company_unlocks table is reused for compatibility with the
-- already-deployed callback; its rows now represent contact access.
-- Company names are public. Only contact_name, phone, and email are gated.
-- Apply to the same project as the Expo app.

BEGIN;

ALTER TABLE public.company_unlocks
  ALTER COLUMN expires_at SET DEFAULT (now() + interval '1 hour');

-- Keep all unlock writes server-only. Users can inspect only their own expiry.
ALTER TABLE public.company_unlocks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS company_unlocks_read_own ON public.company_unlocks;
CREATE POLICY company_unlocks_read_own ON public.company_unlocks
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
REVOKE ALL ON public.company_unlocks FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.company_unlocks TO authenticated;
GRANT ALL ON public.company_unlocks TO service_role;

-- list_visible_jobs is the only mobile read path for job data. Always return
-- the company name; never return contact fields without a current server-side
-- paid entitlement or a non-expired SSV unlock.
CREATE OR REPLACE FUNCTION public.list_visible_jobs()
RETURNS SETOF jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  can_view_private boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to see jobs.' USING ERRCODE = '28000';
  END IF;

  SELECT coalesce(subscribed_until > now(), false)
    INTO can_view_private
    FROM public.user_accounts WHERE user_id = auth.uid();

  RETURN QUERY
  SELECT jsonb_build_object(
    'id', v.id,
    'title', coalesce(v.job_title, v.data ->> 'title'),
    'location', coalesce(v.data ->> 'location', v.meta ->> 'city', v.meta ->> 'base_location', v.meta ->> 'location', ''),
    'category', coalesce(v.category, v.data ->> 'category'),
    'experience', v.experience,
    'qualification', v.qualification,
    'meta', (SELECT coalesce(jsonb_object_agg(m.key, m.value), '{}'::jsonb)
      FROM jsonb_each(coalesce(v.meta, '{}'::jsonb)) AS m(key, value)
      WHERE lower(m.key) !~ '(contact|phone|email|manager|hiring|recruiter)'),
    'salary', coalesce(v.meta ->> 'salary', v.data ->> 'salary'),
    'description', coalesce(v.meta ->> 'job_description', v.data ->> 'description'),
    'hq', coalesce(v.meta ->> 'hq', v.meta ->> 'regional_hq', v.data ->> 'hq'),
    'division', coalesce(v.meta ->> 'division', v.data ->> 'division'),
    'pinned', coalesce((v.data ->> 'pinned')::boolean, false),
    'postedAt', CASE WHEN v.data ->> 'postedAt' ~ '^[0-9]{1,13}$' THEN (v.data ->> 'postedAt')::bigint ELSE 0 END,
    'company', coalesce(v.meta ->> 'company_name', v.data ->> 'company', ''),
    'companyUnlocked', EXISTS (
      SELECT 1 FROM public.company_unlocks cu
      WHERE cu.user_id = auth.uid() AND cu.job_id = v.id AND cu.expires_at > now()
    ),
    'contactUnlocked', (can_view_private OR EXISTS (
      SELECT 1 FROM public.company_unlocks cu
      WHERE cu.user_id = auth.uid() AND cu.job_id = v.id AND cu.expires_at > now()
    ) OR EXISTS (
      SELECT 1 FROM public.job_unlocks ju
      WHERE ju.user_id = auth.uid() AND ju.job_id = v.id AND ju.payment_status = 'paid'
        AND (ju.expires_at IS NULL OR ju.expires_at > now())
    )),
    'contactUnlockExpiresAt', (
      SELECT max(cu.expires_at)::text FROM public.company_unlocks cu
      WHERE cu.user_id = auth.uid() AND cu.job_id = v.id AND cu.expires_at > now()
    ),
    'jobUnlocked', EXISTS (
      SELECT 1 FROM public.job_unlocks ju
      WHERE ju.user_id = auth.uid() AND ju.job_id = v.id AND ju.payment_status = 'paid'
        AND (ju.expires_at IS NULL OR ju.expires_at > now())
    ),
    'jobUnlockExpiresAt', (
      SELECT max(ju.expires_at)::text FROM public.job_unlocks ju
      WHERE ju.user_id = auth.uid() AND ju.job_id = v.id AND ju.payment_status = 'paid'
        AND (ju.expires_at IS NULL OR ju.expires_at > now())
    )
  ) || CASE WHEN can_view_private OR EXISTS (
    SELECT 1 FROM public.company_unlocks cu
    WHERE cu.user_id = auth.uid() AND cu.job_id = v.id AND cu.expires_at > now()
  ) OR EXISTS (
    SELECT 1 FROM public.job_unlocks ju
    WHERE ju.user_id = auth.uid() AND ju.job_id = v.id AND ju.payment_status = 'paid'
      AND (ju.expires_at IS NULL OR ju.expires_at > now())
  ) THEN jsonb_build_object(
    'manager', v.contact_name,
    'contact', v.phone,
    'cleanedPhone', v.cleaned_phone,
    'managerEmail', coalesce(v.email, v.meta ->> 'email'),
    'contact_name', v.contact_name,
    'phone', v.phone,
    'email', coalesce(v.email, v.meta ->> 'email'),
    'posterPath', v.data ->> 'posterPath'
  ) ELSE '{}'::jsonb END
  FROM public.vacancies v
  WHERE coalesce(v.data ->> 'deleted', 'false') <> 'true'
    AND v.status = 'active' AND v.expires_at > now()
  ORDER BY coalesce((v.data ->> 'pinned')::boolean, false) DESC,
    CASE WHEN v.data ->> 'postedAt' ~ '^[0-9]{1,13}$' THEN (v.data ->> 'postedAt')::bigint ELSE 0 END DESC
  LIMIT 500;
END;
$$;
REVOKE ALL ON FUNCTION public.list_visible_jobs() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_visible_jobs() TO authenticated;

-- Record applications only when the server currently grants contact access.
CREATE OR REPLACE FUNCTION public.record_application(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  caller_email text;
  channel text;
  record_id text;
  job_key text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in before sending an application.' USING ERRCODE = '28000';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'An application payload is required.' USING ERRCODE = '22023';
  END IF;
  job_key := btrim(coalesce(p_payload ->> 'jobId', ''));
  IF job_key = '' OR btrim(coalesce(p_payload ->> 'jobTitle', '')) = '' THEN
    RAISE EXCEPTION 'A job reference is required.' USING ERRCODE = '22023';
  END IF;
  IF NOT (
    EXISTS (SELECT 1 FROM public.user_accounts ua WHERE ua.user_id = auth.uid() AND ua.subscribed_until > now())
    OR EXISTS (SELECT 1 FROM public.company_unlocks cu WHERE cu.user_id = auth.uid() AND cu.job_id = job_key AND cu.expires_at > now())
    OR EXISTS (SELECT 1 FROM public.job_unlocks ju WHERE ju.user_id = auth.uid() AND ju.job_id = job_key AND ju.payment_status = 'paid' AND (ju.expires_at IS NULL OR ju.expires_at > now()))
  ) THEN
    RAISE EXCEPTION 'Unlock this job’s contact details before applying.' USING ERRCODE = '42501';
  END IF;
  channel := lower(coalesce(p_payload ->> 'channel', 'email'));
  IF channel NOT IN ('email', 'whatsapp', 'call') THEN
    RAISE EXCEPTION 'Unsupported application channel.' USING ERRCODE = '22023';
  END IF;
  caller_email := coalesce(nullif(btrim(auth.jwt() ->> 'email'), ''), '');
  record_id := 'ap_' || replace(gen_random_uuid()::text, '-', '');
  INSERT INTO public.applications (id, data, synced_at)
  VALUES (record_id, jsonb_strip_nulls(p_payload || jsonb_build_object(
    'id', record_id, 'applicantUserId', auth.uid(), 'applicantEmail', caller_email,
    'applicantName', left(coalesce(btrim(p_payload ->> 'applicantName'), 'Job Seeker'), 120),
    'channel', channel,
    'sentAt', coalesce((p_payload ->> 'sentAt')::bigint, floor(extract(epoch FROM now()) * 1000)::bigint)
  )), now());
  RETURN jsonb_build_object('ok', true, 'id', record_id);
END;
$$;
REVOKE ALL ON FUNCTION public.record_application(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_application(jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
