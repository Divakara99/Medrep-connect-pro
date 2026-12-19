-- Require the hiring contact name and email before accepting a public suggestion.
CREATE OR REPLACE FUNCTION public.submit_vacancy_for_review(p_fields jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_title text := btrim(coalesce(p_fields ->> 'title',''));
  v_company text := btrim(coalesce(p_fields ->> 'company',''));
  v_location text := btrim(coalesce(p_fields ->> 'location',''));
  v_category text := btrim(coalesce(p_fields ->> 'category',''));
  v_role text := btrim(coalesce(nullif(p_fields ->> 'rolePosition',''),p_fields ->> 'category',''));
  v_manager text := btrim(coalesce(p_fields ->> 'manager',''));
  v_email text := lower(btrim(coalesce(p_fields ->> 'managerEmail','')));
  v_phone text := public.normalize_vacancy_phone_list(coalesce(p_fields ->> 'contact',''));
  v_id uuid;
  v_data jsonb;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in to suggest a vacancy.' USING ERRCODE='28000'; END IF;
  IF p_fields IS NULL OR jsonb_typeof(p_fields) <> 'object' THEN RAISE EXCEPTION 'Vacancy details are required.' USING ERRCODE='22023'; END IF;
  IF length(v_title) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Title must be 2 to 120 characters.' USING ERRCODE='22023'; END IF;
  IF length(v_company) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Company must be 2 to 120 characters.' USING ERRCODE='22023'; END IF;
  IF length(v_manager) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Hiring name must be 2 to 120 characters.' USING ERRCODE='22023'; END IF;
  IF v_email <> '' AND v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' THEN RAISE EXCEPTION 'Enter a valid hiring contact email address, or leave it blank.' USING ERRCODE='22023'; END IF;
  IF length(v_location) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'City must be 2 to 120 characters.' USING ERRCODE='22023'; END IF;
  IF v_category NOT IN ('MR','ABM','Part-time','E-commerce','Finance','Banking','IT','Healthcare','Insurance','FMCG','Field') THEN RAISE EXCEPTION 'Choose a valid Role/Position.' USING ERRCODE='22023'; END IF;
  IF length(v_role) NOT BETWEEN 2 AND 80 THEN RAISE EXCEPTION 'Role/Position must be 2 to 80 characters.' USING ERRCODE='22023'; END IF;
  IF v_role ~ '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+[.][A-Za-z]{2,}' OR length(regexp_replace(v_role,'[^0-9]','','g')) >= 10 THEN RAISE EXCEPTION 'Role/Position cannot contain contact details.' USING ERRCODE='22023'; END IF;
  IF v_phone IS NULL THEN RAISE EXCEPTION 'Enter a valid Indian mobile number.' USING ERRCODE='22023'; END IF;
  IF (SELECT count(*) FROM public.vacancy_submissions WHERE submitted_by=v_user AND status='pending') >= 5 THEN RAISE EXCEPTION 'You already have five vacancies waiting for review.' USING ERRCODE='22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.vacancy_submissions WHERE submitted_by=v_user AND submitted_at > now()-interval '1 minute') THEN RAISE EXCEPTION 'Please wait a minute before sending another vacancy.' USING ERRCODE='22023'; END IF;
  v_data := jsonb_build_object(
    'title',v_title,'company',v_company,'location',v_location,'category',v_category,
    'rolePosition',nullif(btrim(coalesce(p_fields->>'rolePosition','')),''),'contact',split_part(v_phone,',',1),
    'manager',v_manager,'managerEmail',nullif(v_email,''),
    'managerDesignation',left(btrim(coalesce(p_fields->>'managerDesignation','')),120),
    'hq',left(btrim(coalesce(p_fields->>'hq','')),120),
    'salary',left(btrim(coalesce(p_fields->>'salary','')),120),
    'experience',left(btrim(coalesce(p_fields->>'experience','')),120),
    'qualification',left(btrim(coalesce(p_fields->>'qualification','')),200),
    'vacancyCount',left(btrim(coalesce(p_fields->>'vacancyCount','')),80),
    'description',left(btrim(coalesce(p_fields->>'description','')),2000)
  );
  INSERT INTO public.vacancy_submissions (submitted_by,submitted_email,data)
  VALUES (v_user,coalesce(auth.jwt()->>'email',''),v_data) RETURNING id INTO v_id;
  RETURN jsonb_build_object('id',v_id,'status','pending','submittedAt',now());
END;
$function$;
