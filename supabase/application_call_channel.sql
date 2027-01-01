-- Permit call-dialer applications in addition to WhatsApp and email. Access is
-- still validated server-side against the caller's current unlock/pass.
BEGIN;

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
