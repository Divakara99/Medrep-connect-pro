-- Native admin console: block state, account deletion requests, and plan metadata.
-- Additive; auth.users, job_profiles, billing_plans, vacancies, and support_requests
-- remain the system of record. Requires the existing public.is_app_admin().
BEGIN;

ALTER TABLE public.user_accounts
  ADD COLUMN IF NOT EXISTS is_blocked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS blocked_reason text,
  ADD COLUMN IF NOT EXISTS blocked_at timestamptz;

ALTER TABLE public.billing_plans
  ADD COLUMN IF NOT EXISTS features text[] NOT NULL DEFAULT '{}';

-- Hold is a separate admin-visible state; list_visible_jobs only returns active rows.
DO $$
DECLARE constraint_row record;
BEGIN
  FOR constraint_row IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.vacancies'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.vacancies DROP CONSTRAINT %I', constraint_row.conname);
  END LOOP;
END
$$;
ALTER TABLE public.vacancies ADD CONSTRAINT vacancies_status_allowed
  CHECK (status = ANY (ARRAY['active','expired','draft','on_hold']));

CREATE OR REPLACE FUNCTION public.get_my_account_access()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE result jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in is required.' USING ERRCODE = '28000';
  END IF;
  SELECT jsonb_build_object(
    'isBlocked', coalesce(is_blocked, false),
    'blockedReason', blocked_reason,
    'blockedAt', blocked_at
  ) INTO result
  FROM public.user_accounts WHERE user_id = auth.uid();
  RETURN coalesce(result, jsonb_build_object('isBlocked', false, 'blockedReason', null, 'blockedAt', null));
END;
$$;
REVOKE ALL ON FUNCTION public.get_my_account_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_account_access() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_user_blocked(
  p_user_id uuid,
  p_blocked boolean,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE target public.user_accounts%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_app_admin() THEN
    RAISE EXCEPTION 'Administrator access is required.' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL OR p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'The active administrator cannot block their own account.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO target FROM public.user_accounts WHERE user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'User account not found.' USING ERRCODE = 'P0002'; END IF;
  IF target.is_admin THEN RAISE EXCEPTION 'Administrator accounts are protected.' USING ERRCODE = '42501'; END IF;
  IF coalesce(p_blocked, false) AND char_length(btrim(coalesce(p_reason, ''))) > 500 THEN
    RAISE EXCEPTION 'Blocking reason must be 500 characters or fewer.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.user_accounts SET
    is_blocked = coalesce(p_blocked, false),
    blocked_reason = CASE WHEN coalesce(p_blocked, false) THEN nullif(btrim(coalesce(p_reason, '')), '') ELSE NULL END,
    blocked_at = CASE WHEN coalesce(p_blocked, false) THEN now() ELSE NULL END
  WHERE user_id = p_user_id;
  RETURN jsonb_build_object('userId', p_user_id, 'isBlocked', coalesce(p_blocked, false));
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_user_blocked(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_user_blocked(uuid, boolean, text) TO authenticated;

CREATE TABLE IF NOT EXISTS public.account_delete_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  user_name text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 5 AND 1000),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  admin_note text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS account_delete_requests_status_date_idx
  ON public.account_delete_requests(status, requested_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS account_delete_requests_one_pending_per_user
  ON public.account_delete_requests(user_id) WHERE status = 'pending' AND user_id IS NOT NULL;
ALTER TABLE public.account_delete_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS account_delete_requests_owner_read ON public.account_delete_requests;
CREATE POLICY account_delete_requests_owner_read ON public.account_delete_requests
  FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS account_delete_requests_admin_read ON public.account_delete_requests;
CREATE POLICY account_delete_requests_admin_read ON public.account_delete_requests
  FOR SELECT TO authenticated USING (public.is_app_admin());
DROP POLICY IF EXISTS account_delete_requests_owner_insert ON public.account_delete_requests;
CREATE POLICY account_delete_requests_owner_insert ON public.account_delete_requests
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND status = 'pending');
REVOKE ALL ON public.account_delete_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.account_delete_requests TO authenticated;
GRANT ALL ON public.account_delete_requests TO service_role;

CREATE OR REPLACE FUNCTION public.request_account_deletion(p_reason text)
RETURNS public.account_delete_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE output_row public.account_delete_requests%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in to request account deletion.' USING ERRCODE = '28000'; END IF;
  IF char_length(btrim(coalesce(p_reason, ''))) NOT BETWEEN 5 AND 1000 THEN
    RAISE EXCEPTION 'Please provide a reason between 5 and 1000 characters.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.account_delete_requests(user_id, user_name, email, phone, reason)
  SELECT auth.uid(), ua.name, ua.email, coalesce(ua.phone, ''), btrim(p_reason)
  FROM public.user_accounts ua WHERE ua.user_id = auth.uid()
  RETURNING * INTO output_row;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account profile not found.' USING ERRCODE = 'P0002'; END IF;
  RETURN output_row;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'A deletion request is already pending for this account.' USING ERRCODE = '23505';
END;
$$;
REVOKE ALL ON FUNCTION public.request_account_deletion(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_account_deletion(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_reject_account_delete_request(p_request_id uuid, p_note text DEFAULT '')
RETURNS public.account_delete_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE output_row public.account_delete_requests%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_app_admin() THEN RAISE EXCEPTION 'Administrator access is required.' USING ERRCODE = '42501'; END IF;
  UPDATE public.account_delete_requests SET status='rejected', reviewed_at=now(), reviewed_by=auth.uid(), admin_note=left(btrim(coalesce(p_note,'')),1000)
  WHERE id=p_request_id AND status='pending' RETURNING * INTO output_row;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pending account deletion request not found.' USING ERRCODE = 'P0002'; END IF;
  RETURN output_row;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_reject_account_delete_request(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reject_account_delete_request(uuid, text) TO authenticated;

-- Admin-only plan writer. Keep the legacy save_billing_plan function unchanged for the website.
CREATE OR REPLACE FUNCTION public.admin_save_billing_plan(
  p_id text, p_title text, p_days integer, p_amount_paise bigint,
  p_tagline text DEFAULT '', p_popular boolean DEFAULT false, p_active boolean DEFAULT true,
  p_play_product_id text DEFAULT NULL, p_features text[] DEFAULT '{}'
)
RETURNS public.billing_plans
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE saved public.billing_plans%ROWTYPE; plan_id text := btrim(coalesce(p_id,''));
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_app_admin() THEN RAISE EXCEPTION 'Administrator access is required.' USING ERRCODE = '42501'; END IF;
  IF plan_id = '' OR length(plan_id)>32 OR plan_id ~ '[^a-z0-9_-]' THEN RAISE EXCEPTION 'Enter a valid plan ID.' USING ERRCODE = '22023'; END IF;
  IF char_length(btrim(coalesce(p_title,''))) NOT BETWEEN 1 AND 80 THEN RAISE EXCEPTION 'Plan name must be 1 to 80 characters.' USING ERRCODE = '22023'; END IF;
  IF p_days NOT BETWEEN 1 AND 3650 OR p_amount_paise NOT BETWEEN 100 AND 100000000 THEN RAISE EXCEPTION 'Plan duration or price is outside supported limits.' USING ERRCODE = '22023'; END IF;
  IF NOT coalesce(p_active,true) AND NOT EXISTS(SELECT 1 FROM public.billing_plans WHERE active AND id<>plan_id) THEN
    RAISE EXCEPTION 'At least one plan must remain active.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.billing_plans(id,title,days,amount_paise,tagline,popular,active,play_product_id,features,updated_at,updated_by)
  VALUES(plan_id,btrim(p_title),p_days,p_amount_paise,left(coalesce(p_tagline,''),160),coalesce(p_popular,false),coalesce(p_active,true),nullif(btrim(coalesce(p_play_product_id,'')),''),coalesce(p_features,'{}'),now(),auth.uid())
  ON CONFLICT(id) DO UPDATE SET title=excluded.title,days=excluded.days,amount_paise=excluded.amount_paise,tagline=excluded.tagline,popular=excluded.popular,active=excluded.active,play_product_id=excluded.play_product_id,features=excluded.features,updated_at=now(),updated_by=auth.uid()
  RETURNING * INTO saved;
  RETURN saved;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_save_billing_plan(text,text,integer,bigint,text,boolean,boolean,text,text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_save_billing_plan(text,text,integer,bigint,text,boolean,boolean,text,text[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_delete_billing_plan(p_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_app_admin() THEN RAISE EXCEPTION 'Administrator access is required.' USING ERRCODE = '42501'; END IF;
  IF EXISTS(SELECT 1 FROM public.subscription_payments WHERE plan_id=p_id) THEN
    RAISE EXCEPTION 'This plan has payment history. Disable it instead of deleting it.' USING ERRCODE = '23503';
  END IF;
  DELETE FROM public.billing_plans WHERE id=p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Plan not found.' USING ERRCODE = 'P0002'; END IF;
  RETURN jsonb_build_object('deleted',true,'id',p_id);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_delete_billing_plan(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_billing_plan(text) TO authenticated;

-- Preserve the deployed feed's full contact/unlock JSON contract while adding a server-side block guard.
DO $$
DECLARE function_definition text;
BEGIN
  SELECT pg_get_functiondef('public.list_visible_jobs()'::regprocedure) INTO function_definition;
  IF position(E'BEGIN\n' IN function_definition) = 0 THEN
    RAISE EXCEPTION 'Could not safely add the blocked-account guard to list_visible_jobs().';
  END IF;
  function_definition := replace(function_definition, E'BEGIN\n', E'BEGIN\n  IF EXISTS (SELECT 1 FROM public.user_accounts WHERE user_id = auth.uid() AND is_blocked) THEN\n    RAISE EXCEPTION ''This account is blocked. Contact support for assistance.'' USING ERRCODE = ''42501'';\n  END IF;\n');
  EXECUTE function_definition;
END
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
