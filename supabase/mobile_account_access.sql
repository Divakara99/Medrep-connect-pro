-- Native app account access check. Keeps blocked-account enforcement server-backed
-- while treating accounts without a user_accounts mirror row as unblocked.
BEGIN;

ALTER TABLE public.user_accounts
  ADD COLUMN IF NOT EXISTS is_blocked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS blocked_reason text,
  ADD COLUMN IF NOT EXISTS blocked_at timestamptz;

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

NOTIFY pgrst, 'reload schema';
COMMIT;
