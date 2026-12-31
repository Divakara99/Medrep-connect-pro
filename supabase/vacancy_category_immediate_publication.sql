-- Public category-based submissions publish immediately after server validation.
-- Existing valid pending_approval rows from migration 35 are released as well.
BEGIN;

CREATE OR REPLACE FUNCTION public.submit_public_vacancy(p_fields jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_category text := btrim(coalesce(p_fields ->> 'category', ''));
  v_job_title text := btrim(coalesce(p_fields ->> 'job_title', ''));
  v_experience text := btrim(coalesce(p_fields ->> 'experience', ''));
  v_qualification text := btrim(coalesce(p_fields ->> 'qualification', ''));
  v_contact_name text := btrim(coalesce(p_fields ->> 'contact_name', ''));
  v_phone text := btrim(coalesce(p_fields ->> 'phone', ''));
  v_cleaned_phone text := public.normalize_indian_phone(p_fields ->> 'phone');
  v_required text[];
  v_missing text[] := ARRAY[]::text[];
  v_meta jsonb;
  v_data jsonb;
  v_id text := gen_random_uuid()::text;
  v_now_ms bigint := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
  v_status text;
  v_duplicate_phone boolean := false;
  v_name text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in to submit a vacancy.' USING ERRCODE = '28000'; END IF;
  IF p_fields IS NULL OR jsonb_typeof(p_fields) <> 'object' THEN RAISE EXCEPTION 'Vacancy details are required.' USING ERRCODE = '22023'; END IF;
  IF v_category NOT IN ('MR / Business Executive','ASM / ABM','RSM / RM','ZSM / NSM','E-Commerce / Quick Commerce','FMCG Sales (SO / TSI / DSR)','Part-Time / Freelance','Work From Home (WFH)','Hospital / Institutional (KAM)','Delivery / Logistics','Others / General') THEN
    RAISE EXCEPTION 'Choose a valid vacancy category.' USING ERRCODE = '22023';
  END IF;
  IF length(v_job_title) < 2 OR length(v_job_title) > 120 THEN v_missing := array_append(v_missing, 'job title'); END IF;
  IF v_experience = '' THEN v_missing := array_append(v_missing, 'experience'); END IF;
  IF v_qualification = '' THEN v_missing := array_append(v_missing, 'qualification'); END IF;
  IF length(v_contact_name) < 2 OR length(v_contact_name) > 120 THEN v_missing := array_append(v_missing, 'contact name'); END IF;
  IF v_cleaned_phone IS NULL THEN v_missing := array_append(v_missing, 'phone'); END IF;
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
    ELSE ARRAY['department_unit','work_mode','city','state'] END;
  FOREACH v_name IN ARRAY v_required LOOP
    IF nullif(btrim(coalesce(p_fields ->> v_name, '')), '') IS NULL THEN
      v_missing := array_append(v_missing, replace(v_name, '_', ' '));
    END IF;
  END LOOP;
  IF cardinality(v_missing) > 0 THEN
    RAISE EXCEPTION 'Complete required vacancy fields: %.', array_to_string(v_missing, ', ') USING ERRCODE = '22023';
  END IF;

  IF EXISTS (SELECT 1 FROM public.vacancy_submissions WHERE submitted_by = v_user AND submitted_at > now() - interval '1 minute') THEN
    RAISE EXCEPTION 'Please wait a minute before submitting another vacancy.' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM public.vacancy_submissions WHERE submitted_by = v_user AND submitted_at > now() - interval '1 day') >= 20 THEN
    RAISE EXCEPTION 'Daily vacancy submission limit reached. Try again tomorrow.' USING ERRCODE = '22023';
  END IF;

  SELECT coalesce(nullif(btrim(name),''), nullif(split_part(email,'@',1),''), 'Verified user') INTO v_name
  FROM public.user_accounts WHERE user_id = v_user;
  v_name := coalesce(v_name, nullif(btrim(auth.jwt() -> 'user_metadata' ->> 'name'),''), 'Verified user');
  v_meta := coalesce((SELECT jsonb_object_agg(key, value) FROM jsonb_each(p_fields)
    WHERE key NOT IN ('category','job_title','experience','qualification','contact_name','phone','email') AND value <> 'null'::jsonb), '{}'::jsonb);
  SELECT EXISTS (SELECT 1 FROM public.vacancies
    WHERE cleaned_phone = v_cleaned_phone AND status = 'active'
      AND coalesce(data ->> 'deleted','false') <> 'true') INTO v_duplicate_phone;
  -- Valid public submissions publish immediately; admin moderation remains
  -- available for subsequent edits/deletions, not as a publication gate.
  v_status := 'active';
  v_data := jsonb_build_object(
    'title', v_job_title, 'job_title', v_job_title, 'category', v_category,
    'experience', v_experience, 'qualification', v_qualification,
    'contact_name', v_contact_name, 'manager', v_contact_name,
    'phone', v_phone, 'contact', v_phone, 'email', nullif(lower(btrim(coalesce(p_fields ->> 'email',''))),''),
    'company', v_meta ->> 'company_name', 'location', coalesce(v_meta ->> 'city', v_meta ->> 'base_location', v_meta ->> 'location', ''),
    'hq', coalesce(v_meta ->> 'hq', v_meta ->> 'regional_hq', ''), 'division', coalesce(v_meta ->> 'division',''),
    'salary', v_meta ->> 'salary', 'description', v_meta ->> 'job_description',
    'vacancyCount', v_meta ->> 'no_of_vacancies', 'meta', v_meta,
    'pinned', false, 'postedAt', v_now_ms, 'postedBy', v_name
  );
  INSERT INTO public.vacancies (id,data,synced_at,status,expires_at,source_type,cleaned_phone,created_by,category,job_title,experience,qualification,contact_name,phone,email,meta)
  VALUES (v_id,v_data,now(),v_status,now()+interval '21 days','manual',v_cleaned_phone,v_user,v_category,v_job_title,v_experience,v_qualification,v_contact_name,v_phone,nullif(lower(btrim(coalesce(p_fields ->> 'email',''))),''),v_meta);
  INSERT INTO public.vacancy_submissions (submitted_by,submitted_email,data,status,reviewed_at,published_vacancy_id)
  VALUES (v_user,coalesce(auth.jwt() ->> 'email',''),v_data,'approved',now(),v_id);
  INSERT INTO public.notifications (id,data,synced_at) VALUES (
    'n_' || replace(gen_random_uuid()::text, '-', ''),
    jsonb_build_object('title','New vacancy: ' || v_job_title,'body',v_job_title || ' · ' || v_category || E'\\n\\nOpen Priority Jobs to view the vacancy.','type','job','createdAt',v_now_ms,'from','MedRep Connect Pro','target','all','meta',jsonb_build_object('jobId',v_id)),now()
  );
  RETURN jsonb_build_object('id',v_id,'status','published','postedBy',v_name,'postedAt',v_now_ms,'phoneDuplicate',v_duplicate_phone);
END;
$$;
REVOKE ALL ON FUNCTION public.submit_public_vacancy(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_public_vacancy(jsonb) TO authenticated;

UPDATE public.vacancy_submissions s
SET status = 'approved', reviewed_at = coalesce(s.reviewed_at, now()),
    review_note = coalesce(nullif(s.review_note, ''), 'Published immediately under the public-submission policy.')
FROM public.vacancies v
WHERE s.published_vacancy_id = v.id
  AND s.status = 'pending'
  AND v.status = 'pending_approval'
  AND coalesce(v.data ->> 'deleted', 'false') <> 'true';

UPDATE public.vacancies
SET status = 'active', synced_at = now()
WHERE status = 'pending_approval'
  AND coalesce(data ->> 'deleted', 'false') <> 'true';

NOTIFY pgrst, 'reload schema';
COMMIT;
