-- Permanently decommission vacancy-team accounts and their role-only APIs.
-- Apply after the existing vacancy migrations. Admin vacancy management and
-- public vacancy submissions remain available; submission approval still uses
-- admin_post_vacancy_from_source(), which stays administrator-gated.

BEGIN;

-- Remove team-only RPCs. The posting functions below are intentionally retained
-- only where public submission approval depends on them; the role predicate is
-- made permanently false and the remaining write path is admin-only.
DROP FUNCTION IF EXISTS public.employee_answer_fill_check(text, text);
DROP FUNCTION IF EXISTS public.employee_list_vacancies();
DROP FUNCTION IF EXISTS public.employee_delete_vacancy(text, text);
DROP FUNCTION IF EXISTS public.employee_bulk_post_vacancies(jsonb, text, integer);

-- Preserve the administrator-only publisher used when an admin approves a
-- public suggestion, but remove its former employee-oriented name/API.
DO $$
BEGIN
  IF to_regprocedure('public.admin_post_vacancy(jsonb)') IS NULL
     AND to_regprocedure('public.employee_post_vacancy(jsonb)') IS NOT NULL THEN
    ALTER FUNCTION public.employee_post_vacancy(jsonb) RENAME TO admin_post_vacancy;
  END IF;
  IF to_regprocedure('public.admin_post_vacancy_from_source(jsonb,text,integer)') IS NULL
     AND to_regprocedure('public.employee_post_vacancy_from_source(jsonb,text,integer)') IS NOT NULL THEN
    ALTER FUNCTION public.employee_post_vacancy_from_source(jsonb,text,integer) RENAME TO admin_post_vacancy_from_source;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_post_vacancy_from_source(
  p_fields jsonb, p_source_type text DEFAULT 'manual', p_expiry_days integer DEFAULT 21
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  posted jsonb;
  source_value text := CASE WHEN p_source_type IN ('manual','whatsapp_text','csv_bulk') THEN p_source_type ELSE 'manual' END;
  expiry_value integer := greatest(1, least(coalesce(p_expiry_days, 21), 90));
  vacancy_id text;
BEGIN
  posted := public.admin_post_vacancy(p_fields);
  vacancy_id := posted ->> 'id';
  UPDATE public.vacancies
  SET source_type = source_value,
      expires_at = now() + make_interval(days => expiry_value),
      status = 'active',
      synced_at = now()
  WHERE id = vacancy_id;
  RETURN posted;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_post_vacancy_from_source(jsonb,text,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_post_vacancy_from_source(jsonb,text,integer) TO authenticated;

-- Rebind the public-suggestion approval path when that optional queue exists.
DO $$
BEGIN
  IF to_regclass('public.vacancy_submissions') IS NOT NULL THEN
    EXECUTE $create$
CREATE OR REPLACE FUNCTION public.admin_review_vacancy_submission(
  p_id uuid, p_decision text, p_note text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $body$
DECLARE
  current_submission public.vacancy_submissions%ROWTYPE;
  posted jsonb;
  published_id text;
  note_text text := left(btrim(coalesce(p_note, '')), 500);
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_app_admin() THEN
    RAISE EXCEPTION 'Administrator access is required.' USING ERRCODE = '42501';
  END IF;
  IF p_decision NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Choose approve or reject.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO current_submission FROM public.vacancy_submissions WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This submission no longer exists.' USING ERRCODE = 'P0002'; END IF;
  IF current_submission.status <> 'pending' THEN
    RAISE EXCEPTION 'This submission has already been reviewed.' USING ERRCODE = '22023';
  END IF;

  IF p_decision = 'approve' THEN
    posted := public.admin_post_vacancy_from_source(current_submission.data, 'manual', 21);
    published_id := posted ->> 'id';
    UPDATE public.vacancy_submissions
    SET status = 'approved', reviewed_at = now(), reviewed_by = auth.uid(),
        review_note = note_text, published_vacancy_id = published_id
    WHERE id = p_id;
    RETURN jsonb_build_object('id', p_id, 'status', 'approved',
      'publishedVacancyId', published_id, 'posted', posted);
  END IF;

  UPDATE public.vacancy_submissions
  SET status = 'rejected', reviewed_at = now(), reviewed_by = auth.uid(), review_note = note_text
  WHERE id = p_id;
  RETURN jsonb_build_object('id', p_id, 'status', 'rejected');
END;
$body$;
$create$;
    EXECUTE 'REVOKE ALL ON FUNCTION public.admin_review_vacancy_submission(uuid,text,text) FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.admin_review_vacancy_submission(uuid,text,text) TO authenticated';
  END IF;
END;
$$;

DROP FUNCTION IF EXISTS public.employee_post_vacancy_from_source(jsonb, text, integer);
DROP FUNCTION IF EXISTS public.employee_post_vacancy(jsonb);
REVOKE ALL ON FUNCTION public.admin_post_vacancy(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_post_vacancy(jsonb) TO authenticated;
DROP FUNCTION IF EXISTS public.delete_unattached_vacancy_poster(text);

-- Make the role predicate permanently false for any legacy stored definition
-- that still calls it. It is no longer executable by clients and grants no access.
CREATE OR REPLACE FUNCTION public.is_vacancy_editor()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = pg_catalog
AS $$ SELECT false $$;
REVOKE ALL ON FUNCTION public.is_vacancy_editor() FROM PUBLIC, anon, authenticated;


DROP POLICY IF EXISTS vacancy_posters_editor_delete_own ON storage.objects;
DROP POLICY IF EXISTS vacancy_posters_admin_insert ON storage.objects;
CREATE POLICY vacancy_posters_admin_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'vacancy-posters'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND (
      coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false)
      OR coalesce((auth.jwt() -> 'app_metadata' ->> 'is_admin') = 'true', false)
    )
  );

-- Strip team-only metadata from accounts that were provisioned for this role.
-- Keep the auth identities and unrelated profile data intact; they no longer
-- receive any staff privileges and behave as ordinary accounts.
UPDATE auth.users
SET raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) - 'role' - 'is_admin'
WHERE raw_app_meta_data ->> 'role' = 'vacancy_editor';

-- Clear the private employee registry and remove its cap trigger/function.
DO $$
BEGIN
  IF to_regclass('public.vacancy_employees') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS vacancy_employees_enforce_limit ON public.vacancy_employees';
  END IF;
END;
$$;
DROP FUNCTION IF EXISTS public.enforce_vacancy_employee_limit();
DROP TABLE IF EXISTS public.vacancy_employees;

-- Remove the now-unused manager/team answer metadata from vacancy records.
UPDATE public.vacancies
SET data = data - 'fillCheck'
WHERE data ? 'fillCheck';

-- Keep the vacancy audit as an internal restore/retention ledger, but no longer
-- label future actions with a removed role.
ALTER TABLE public.vacancy_audit ADD COLUMN IF NOT EXISTS role_position text NOT NULL DEFAULT '';
CREATE OR REPLACE FUNCTION public.record_vacancy_audit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  actor_role_value text := CASE WHEN public.is_app_admin() THEN 'admin' ELSE 'system' END;
  actor_email_value text := coalesce(auth.jwt() ->> 'email', '');
  reason_value text;
  was_deleted boolean := coalesce(OLD.data ->> 'deleted', 'false') = 'true';
  is_deleted boolean := coalesce(NEW.data ->> 'deleted', 'false') = 'true';
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF coalesce(NEW.data ->> 'deleted', 'false') <> 'true' THEN
      INSERT INTO public.vacancy_audit
        (action, vacancy_id, title, company, category, role_position, location, actor_role, actor_email)
      VALUES ('added', NEW.id, coalesce(NEW.data ->> 'title', ''), coalesce(NEW.data ->> 'company', ''),
        coalesce(NEW.data ->> 'category', ''), coalesce(NEW.data ->> 'rolePosition', ''),
        coalesce(NEW.data ->> 'location', ''), actor_role_value, actor_email_value);
    END IF;
    RETURN NEW;
  END IF;

  IF NOT was_deleted AND is_deleted THEN
    reason_value := nullif(btrim(coalesce(NEW.data ->> 'deleteReason', '')), '');
    INSERT INTO public.vacancy_audit
      (action, vacancy_id, title, company, category, role_position, location, actor_role, actor_email, reason)
    VALUES ('deleted', NEW.id, coalesce(OLD.data ->> 'title', ''), coalesce(OLD.data ->> 'company', ''),
      coalesce(OLD.data ->> 'category', ''), coalesce(OLD.data ->> 'rolePosition', ''),
      coalesce(OLD.data ->> 'location', ''), actor_role_value, actor_email_value,
      coalesce(reason_value, 'No reason recorded'));
  ELSIF was_deleted AND NOT is_deleted THEN
    INSERT INTO public.vacancy_audit
      (action, vacancy_id, title, company, category, role_position, location, actor_role, actor_email)
    VALUES ('restored', NEW.id, coalesce(NEW.data ->> 'title', ''), coalesce(NEW.data ->> 'company', ''),
      coalesce(NEW.data ->> 'category', ''), coalesce(NEW.data ->> 'rolePosition', ''),
      coalesce(NEW.data ->> 'location', ''), actor_role_value, actor_email_value);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.record_vacancy_audit() FROM PUBLIC, anon, authenticated;

-- Retain the restore audit and tombstone window; access is administrator-only.
-- legacy restore paths are admin-only, and former team accounts have no posting API.

NOTIFY pgrst, 'reload schema';
COMMIT;
