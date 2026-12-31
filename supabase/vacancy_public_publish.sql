-- Public vacancy entry publishes immediately after strict server validation.
-- Admin vacancy management remains the only path that can edit or delete rows.
BEGIN;

CREATE OR REPLACE FUNCTION public.submit_public_vacancy(p_fields jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_title text := btrim(coalesce(p_fields ->> 'title', ''));
  v_company text := btrim(coalesce(p_fields ->> 'company', ''));
  v_location text := btrim(coalesce(p_fields ->> 'location', ''));
  v_category text := btrim(coalesce(p_fields ->> 'category', ''));
  v_role text := btrim(coalesce(p_fields ->> 'rolePosition', ''));
  v_manager text := btrim(coalesce(p_fields ->> 'manager', ''));
  v_designation text := btrim(coalesce(p_fields ->> 'managerDesignation', ''));
  v_phone text := public.normalize_vacancy_phone_list(coalesce(p_fields ->> 'contact', ''));
  v_hq text := btrim(coalesce(p_fields ->> 'hq', ''));
  v_division text := btrim(coalesce(p_fields ->> 'division', ''));
  v_salary text := btrim(coalesce(p_fields ->> 'salary', ''));
  v_experience text := btrim(coalesce(p_fields ->> 'experience', ''));
  v_qualification text := btrim(coalesce(p_fields ->> 'qualification', ''));
  v_age_limit text := btrim(coalesce(p_fields ->> 'ageLimit', ''));
  v_vacancy_count text := btrim(coalesce(p_fields ->> 'vacancyCount', ''));
  v_description text := btrim(coalesce(p_fields ->> 'description', ''));
  v_email text := lower(btrim(coalesce(p_fields ->> 'managerEmail', '')));
  v_id text := gen_random_uuid()::text;
  v_now_ms bigint := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
  v_name text;
  v_data jsonb;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in to post a vacancy.' USING ERRCODE = '28000'; END IF;
  IF p_fields IS NULL OR jsonb_typeof(p_fields) <> 'object' THEN RAISE EXCEPTION 'Vacancy details are required.' USING ERRCODE = '22023'; END IF;
  IF length(v_title) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Vacancy title is required (2 to 120 characters).' USING ERRCODE = '22023'; END IF;
  IF length(v_company) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Company is required (2 to 120 characters).' USING ERRCODE = '22023'; END IF;
  IF length(v_location) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'City is required (2 to 120 characters).' USING ERRCODE = '22023'; END IF;
  IF v_category NOT IN ('MR','ABM','Part-time','E-commerce','Finance','Banking','IT','Healthcare','Insurance','FMCG','Field') THEN RAISE EXCEPTION 'Choose a valid category.' USING ERRCODE = '22023'; END IF;
  IF v_category = 'Field' AND length(v_role) NOT BETWEEN 2 AND 80 THEN RAISE EXCEPTION 'Enter the Other category role (2 to 80 characters).' USING ERRCODE = '22023'; END IF;
  IF v_role ~ '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+[.][A-Za-z]{2,}' OR length(regexp_replace(v_role, '[^0-9]', '', 'g')) >= 10 THEN RAISE EXCEPTION 'Role/Position cannot contain contact details.' USING ERRCODE = '22023'; END IF;
  IF length(v_manager) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Hiring contact name is required.' USING ERRCODE = '22023'; END IF;
  IF v_designation NOT IN ('Manager','ASM','RSM','ZSM','HR','Other') THEN RAISE EXCEPTION 'Choose a valid hiring contact type.' USING ERRCODE = '22023'; END IF;
  IF v_phone IS NULL THEN RAISE EXCEPTION 'Enter a valid Indian hiring mobile number.' USING ERRCODE = '22023'; END IF;
  IF length(v_hq) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'At least one HQ is required (up to 120 characters total).' USING ERRCODE = '22023'; END IF;
  IF length(v_division) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Division is required.' USING ERRCODE = '22023'; END IF;
  IF length(v_salary) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'Salary is required.' USING ERRCODE = '22023'; END IF;
  IF length(v_experience) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'Experience is required.' USING ERRCODE = '22023'; END IF;
  IF length(v_qualification) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Qualification is required.' USING ERRCODE = '22023'; END IF;
  IF length(v_age_limit) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'Age limit is required.' USING ERRCODE = '22023'; END IF;
  IF length(v_vacancy_count) NOT BETWEEN 1 AND 80 THEN RAISE EXCEPTION 'Number of vacancies is required.' USING ERRCODE = '22023'; END IF;
  IF length(v_description) NOT BETWEEN 5 AND 2000 THEN RAISE EXCEPTION 'Job description is required (5 to 2000 characters).' USING ERRCODE = '22023'; END IF;
  IF v_description ~* '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+[.][A-Za-z]{2,}' OR length(regexp_replace(v_description, '[^0-9]', '', 'g')) >= 10 THEN RAISE EXCEPTION 'Keep phone numbers and email addresses out of the public description.' USING ERRCODE = '22023'; END IF;
  IF v_email <> '' AND v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' THEN RAISE EXCEPTION 'Enter a valid hiring email address.' USING ERRCODE = '22023'; END IF;

  -- Authenticated rate limit: at most one public post per minute and 20 per day.
  IF EXISTS (SELECT 1 FROM public.vacancy_submissions WHERE submitted_by = v_user AND submitted_at > now() - interval '1 minute') THEN
    RAISE EXCEPTION 'Please wait a minute before posting another vacancy.' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM public.vacancy_submissions WHERE submitted_by = v_user AND submitted_at > now() - interval '1 day') >= 20 THEN
    RAISE EXCEPTION 'Daily vacancy posting limit reached. Try again tomorrow.' USING ERRCODE = '22023';
  END IF;

  SELECT coalesce(nullif(btrim(name),''), nullif(split_part(email,'@',1),''), 'Verified user')
  INTO v_name FROM public.user_accounts WHERE user_id = v_user;
  v_name := coalesce(v_name, nullif(btrim(auth.jwt() -> 'user_metadata' ->> 'name'),''), nullif(split_part(coalesce(auth.jwt() ->> 'email',''),'@',1),''), 'Verified user');
  v_data := jsonb_build_object(
    'title', v_title, 'company', v_company, 'location', v_location,
    'category', v_category, 'rolePosition', nullif(v_role,''),
    'manager', v_manager, 'managerDesignation', v_designation,
    'contact', split_part(v_phone, ',', 1), 'managerEmail', nullif(v_email,''),
    'hq', v_hq, 'division', v_division, 'salary', v_salary,
    'experience', v_experience, 'qualification', v_qualification,
    'ageLimit', v_age_limit, 'vacancyCount', v_vacancy_count,
    'description', v_description, 'hiringContacts', public.normalize_hiring_contacts(p_fields -> 'hiringContacts'),
    'pinned', false, 'postedAt', v_now_ms, 'postedBy', v_name
  );
  INSERT INTO public.vacancies (id, data, synced_at) VALUES (v_id, v_data, now());
  INSERT INTO public.vacancy_submissions (submitted_by, submitted_email, data, status, reviewed_at, published_vacancy_id)
  VALUES (v_user, coalesce(auth.jwt() ->> 'email',''), v_data, 'approved', now(), v_id);
  INSERT INTO public.notifications (id, data, synced_at) VALUES (
    'n_' || replace(gen_random_uuid()::text, '-', ''),
    jsonb_build_object(
      'title', 'New vacancy: ' || v_title,
      'body', v_title || ' · ' || coalesce(nullif(v_role,''), v_category) || ' · ' || v_location || E'\n\nOpen Priority Jobs to view the vacancy.',
      'type', 'job', 'createdAt', v_now_ms, 'from', 'MedRep Connect Pro',
      'target', 'all', 'meta', jsonb_build_object('jobId', v_id)
    ), now()
  );
  RETURN jsonb_build_object('id', v_id, 'status', 'published', 'postedBy', v_name, 'postedAt', v_now_ms);
END;
$$;
REVOKE ALL ON FUNCTION public.submit_public_vacancy(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_public_vacancy(jsonb) TO authenticated;

-- Defense in depth for administrator/manual write paths: all new or changed
-- active vacancy payloads must satisfy the same required-field contract.
CREATE OR REPLACE FUNCTION public.enforce_vacancy_required_entry_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  d jsonb := NEW.data;
  missing text[] := ARRAY[]::text[];
  normalized_phone text;
  poster_name text;
BEGIN
  IF coalesce(d ->> 'deleted', 'false') = 'true' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.data IS NOT DISTINCT FROM OLD.data THEN RETURN NEW; END IF;
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT nullif(btrim(name), '') INTO poster_name FROM public.user_accounts WHERE user_id = auth.uid();
    poster_name := coalesce(poster_name, nullif(btrim(auth.jwt() -> 'user_metadata' ->> 'name'), ''), nullif(split_part(coalesce(auth.jwt() ->> 'email',''), '@', 1), ''), nullif(NEW.data ->> 'postedBy', ''), 'Administrator');
    NEW.data := jsonb_set(NEW.data, '{postedBy}', to_jsonb(poster_name), true);
    d := NEW.data;
  END IF;
  IF length(btrim(coalesce(d ->> 'title',''))) < 2 THEN missing := array_append(missing, 'title'); END IF;
  IF length(btrim(coalesce(d ->> 'company',''))) < 2 THEN missing := array_append(missing, 'company'); END IF;
  IF length(btrim(coalesce(d ->> 'location',''))) < 2 THEN missing := array_append(missing, 'city'); END IF;
  IF nullif(btrim(coalesce(d ->> 'category','')), '') IS NULL THEN missing := array_append(missing, 'category'); END IF;
  IF coalesce(d ->> 'category','') = 'Field' AND length(btrim(coalesce(d ->> 'rolePosition',''))) < 2 THEN missing := array_append(missing, 'Other category'); END IF;
  IF length(btrim(coalesce(d ->> 'manager',''))) < 2 THEN missing := array_append(missing, 'hiring contact name'); END IF;
  IF length(btrim(coalesce(d ->> 'managerDesignation',''))) < 2 THEN missing := array_append(missing, 'hiring person type'); END IF;
  normalized_phone := public.normalize_vacancy_phone_list(coalesce(d ->> 'contact',''));
  IF normalized_phone IS NULL THEN missing := array_append(missing, 'hiring mobile'); END IF;
  IF length(btrim(coalesce(d ->> 'hq',''))) < 2 THEN missing := array_append(missing, 'HQ'); END IF;
  IF length(btrim(coalesce(d ->> 'hq',''))) > 120 THEN missing := array_append(missing, 'HQ length'); END IF;
  IF length(btrim(coalesce(d ->> 'division',''))) < 2 THEN missing := array_append(missing, 'division'); END IF;
  IF length(btrim(coalesce(d ->> 'salary',''))) < 1 THEN missing := array_append(missing, 'salary'); END IF;
  IF length(btrim(coalesce(d ->> 'experience',''))) < 1 THEN missing := array_append(missing, 'experience'); END IF;
  IF length(btrim(coalesce(d ->> 'qualification',''))) < 1 THEN missing := array_append(missing, 'qualification'); END IF;
  IF length(btrim(coalesce(d ->> 'ageLimit',''))) < 1 THEN missing := array_append(missing, 'age limit'); END IF;
  IF length(btrim(coalesce(d ->> 'vacancyCount',''))) < 1 THEN missing := array_append(missing, 'vacancy count'); END IF;
  IF length(btrim(coalesce(d ->> 'description',''))) < 5 THEN missing := array_append(missing, 'job description'); END IF;
  IF length(btrim(coalesce(d ->> 'managerEmail',''))) > 0 AND btrim(d ->> 'managerEmail') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' THEN missing := array_append(missing, 'valid hiring email'); END IF;
  IF cardinality(missing) > 0 THEN
    RAISE EXCEPTION 'Complete required vacancy fields: %.', array_to_string(missing, ', ') USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS vacancies_require_entry_fields ON public.vacancies;
CREATE TRIGGER vacancies_require_entry_fields
  BEFORE INSERT OR UPDATE OF data ON public.vacancies
  FOR EACH ROW EXECUTE FUNCTION public.enforce_vacancy_required_entry_fields();
REVOKE ALL ON FUNCTION public.enforce_vacancy_required_entry_fields() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
