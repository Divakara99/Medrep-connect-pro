-- Owners can privately list, edit, and remove the vacancies they submitted.
-- Raw vacancies remain protected; every operation checks created_by server-side.
BEGIN;

CREATE OR REPLACE FUNCTION public.list_my_posted_vacancies()
RETURNS SETOF jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to view your posted vacancies.' USING ERRCODE = '28000';
  END IF;

  RETURN QUERY
  SELECT jsonb_build_object(
    'id', v.id,
    'data', v.data,
    'status', v.status,
    'expiresAt', v.expires_at,
    'updatedAt', v.synced_at
  )
  FROM public.vacancies AS v
  WHERE v.created_by = auth.uid()
    AND coalesce(v.data ->> 'deleted', 'false') <> 'true'
  ORDER BY v.synced_at DESC
  LIMIT 200;
END;
$$;

CREATE OR REPLACE FUNCTION public.edit_my_posted_vacancy(p_id text, p_fields jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_user uuid := auth.uid();
  current_row public.vacancies%ROWTYPE;
  v_category text := btrim(coalesce(p_fields ->> 'category', ''));
  v_title text := btrim(coalesce(p_fields ->> 'job_title', ''));
  v_experience text := btrim(coalesce(p_fields ->> 'experience', ''));
  v_qualification text := btrim(coalesce(p_fields ->> 'qualification', ''));
  v_contact_name text := btrim(coalesce(p_fields ->> 'contact_name', ''));
  v_phone text := btrim(coalesce(p_fields ->> 'phone', ''));
  v_cleaned_phone text := public.normalize_indian_phone(p_fields ->> 'phone');
  v_required text[];
  v_key text;
  v_missing text[] := ARRAY[]::text[];
  v_meta jsonb;
  v_data jsonb;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in to edit a vacancy.' USING ERRCODE = '28000'; END IF;
  IF coalesce(btrim(p_id), '') = '' THEN RAISE EXCEPTION 'Choose the vacancy to edit.' USING ERRCODE = '22023'; END IF;
  IF p_fields IS NULL OR jsonb_typeof(p_fields) <> 'object' THEN RAISE EXCEPTION 'Vacancy details are required.' USING ERRCODE = '22023'; END IF;

  SELECT * INTO current_row FROM public.vacancies WHERE id = p_id AND created_by = v_user FOR UPDATE;
  IF NOT FOUND OR coalesce(current_row.data ->> 'deleted', 'false') = 'true' THEN
    RAISE EXCEPTION 'That vacancy is not available in your posted-vacancy list.' USING ERRCODE = '42501';
  END IF;

  IF v_category NOT IN ('MR / Business Executive','ASM / ABM','RSM / RM','ZSM / NSM','E-Commerce / Quick Commerce','FMCG Sales (SO / TSI / DSR)','Part-Time / Freelance','Work From Home (WFH)','Hospital / Institutional (KAM)','Delivery / Logistics','Others / General') THEN
    RAISE EXCEPTION 'Choose a valid vacancy category.' USING ERRCODE = '22023';
  END IF;
  IF length(v_title) NOT BETWEEN 2 AND 120 THEN v_missing := array_append(v_missing, 'job title'); END IF;
  IF v_experience = '' THEN v_missing := array_append(v_missing, 'experience'); END IF;
  IF v_qualification = '' THEN v_missing := array_append(v_missing, 'qualification'); END IF;
  IF length(v_contact_name) NOT BETWEEN 2 AND 120 THEN v_missing := array_append(v_missing, 'contact name'); END IF;
  IF v_cleaned_phone IS NULL THEN v_missing := array_append(v_missing, 'valid phone'); END IF;
  IF coalesce(p_fields ->> 'email','') <> '' AND (p_fields ->> 'email') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' THEN v_missing := array_append(v_missing, 'valid email'); END IF;

  v_required := CASE v_category
    WHEN 'MR / Business Executive' THEN ARRAY['company_name','division','hq','city','state']
    WHEN 'ASM / ABM' THEN ARRAY['company_name','division','hq','city','state','team_size_handled']
    WHEN 'RSM / RM' THEN ARRAY['company_name','division','regional_hq','city','states_zones_covered','prior_managerial_exp','team_size_handled']
    WHEN 'ZSM / NSM' THEN ARRAY['company_name','division','base_location','zone_region','experience_10_plus','team_size_handled']
    WHEN 'E-Commerce / Quick Commerce' THEN ARRAY['platforms_handled','role_focus','city','state']
    WHEN 'FMCG Sales (SO / TSI / DSR)' THEN ARRAY['company_name','hq','city','state','channel_type','role_type']
    WHEN 'Part-Time / Freelance' THEN ARRAY['working_hours_shift','payout_structure','location']
    WHEN 'Work From Home (WFH)' THEN ARRAY['work_mode','languages_required','shift_timing','equipment_required']
    WHEN 'Hospital / Institutional (KAM)' THEN ARRAY['company_name','division','hospital_type','hq','city','state']
    WHEN 'Delivery / Logistics' THEN ARRAY['company_name','hub_station_name','pincode_zone','shift_window','vehicle_type','driving_license_required','pay_type']
    ELSE ARRAY['department_unit','work_mode','city','state']
  END;
  FOREACH v_key IN ARRAY v_required LOOP
    IF nullif(btrim(coalesce(p_fields ->> v_key, '')), '') IS NULL THEN
      v_missing := array_append(v_missing, replace(v_key, '_', ' '));
    END IF;
  END LOOP;
  IF cardinality(v_missing) > 0 THEN
    RAISE EXCEPTION 'Complete required vacancy fields: %.', array_to_string(v_missing, ', ') USING ERRCODE = '22023';
  END IF;

  v_meta := coalesce((SELECT jsonb_object_agg(key, value) FROM jsonb_each(p_fields)
    WHERE key NOT IN ('category','job_title','experience','qualification','contact_name','phone','email')
      AND value <> 'null'::jsonb), '{}'::jsonb);
  v_data := current_row.data || jsonb_build_object(
    'title', v_title,
    'job_title', v_title,
    'category', v_category,
    'experience', v_experience,
    'qualification', v_qualification,
    'contact_name', v_contact_name,
    'manager', v_contact_name,
    'phone', v_phone,
    'contact', v_phone,
    'email', nullif(lower(btrim(coalesce(p_fields ->> 'email',''))), ''),
    'company', v_meta ->> 'company_name',
    'location', coalesce(v_meta ->> 'city', v_meta ->> 'base_location', v_meta ->> 'location', ''),
    'hq', coalesce(v_meta ->> 'hq', v_meta ->> 'regional_hq', ''),
    'division', coalesce(v_meta ->> 'division', ''),
    'salary', v_meta ->> 'salary',
    'description', v_meta ->> 'job_description',
    'vacancyCount', v_meta ->> 'no_of_vacancies',
    'meta', v_meta
  );
  UPDATE public.vacancies
  SET data = v_data, synced_at = now()
  WHERE id = p_id AND created_by = v_user;

  RETURN jsonb_build_object('id', p_id, 'title', v_title, 'status', 'updated');
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_my_posted_vacancy(p_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_user uuid := auth.uid();
  current_row public.vacancies%ROWTYPE;
  now_ms bigint := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in to remove a vacancy.' USING ERRCODE = '28000'; END IF;
  SELECT * INTO current_row FROM public.vacancies WHERE id = p_id AND created_by = v_user FOR UPDATE;
  IF NOT FOUND OR coalesce(current_row.data ->> 'deleted', 'false') = 'true' THEN
    RAISE EXCEPTION 'That vacancy is not available in your posted-vacancy list.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.vacancies
  SET data = current_row.data || jsonb_build_object(
    'deleted', true, 'deletedAt', now_ms, 'deleteReason', 'Removed by the vacancy poster'
  ), synced_at = now()
  WHERE id = p_id AND created_by = v_user;
  RETURN jsonb_build_object('id', p_id, 'status', 'deleted');
END;
$$;

REVOKE ALL ON FUNCTION public.list_my_posted_vacancies() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.edit_my_posted_vacancy(text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_my_posted_vacancy(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_my_posted_vacancies() TO authenticated;
GRANT EXECUTE ON FUNCTION public.edit_my_posted_vacancy(text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_my_posted_vacancy(text) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
