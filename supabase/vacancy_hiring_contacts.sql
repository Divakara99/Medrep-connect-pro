-- Multiple named contacts and phones beyond the legacy primary/alternate pair.
-- Run after supabase/role_position_manual_entry.sql and supabase/vacancy_submissions.sql.
-- The JSON field is private: it is returned only with the same contact entitlement as the legacy fields.
BEGIN;


CREATE OR REPLACE FUNCTION public.normalize_hiring_contacts(p_contacts jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog
AS $$
DECLARE
  entry jsonb;
  out_contacts jsonb := '[]'::jsonb;
  contact_name text;
  designation text;
  phone_digits text;
  contact_email text;
BEGIN
  IF p_contacts IS NULL THEN RETURN out_contacts; END IF;
  IF jsonb_typeof(p_contacts) <> 'array' THEN
    RAISE EXCEPTION 'Additional hiring contacts must be a list.' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_contacts) > 10 THEN
    RAISE EXCEPTION 'Add no more than 10 additional hiring contacts.' USING ERRCODE = '22023';
  END IF;
  FOR entry IN SELECT value FROM jsonb_array_elements(p_contacts) LOOP
    IF jsonb_typeof(entry) <> 'object' THEN RAISE EXCEPTION 'Each hiring contact must include a name and mobile number.' USING ERRCODE = '22023'; END IF;
    contact_name := left(btrim(coalesce(entry ->> 'name', '')), 120);
    designation := left(btrim(coalesce(entry ->> 'designation', '')), 120);
    phone_digits := regexp_replace(coalesce(entry ->> 'phone', ''), '[^0-9]', '', 'g');
    IF length(phone_digits) = 14 AND left(phone_digits, 4) = '0091' THEN phone_digits := right(phone_digits, 10);
    ELSIF length(phone_digits) = 12 AND left(phone_digits, 2) = '91' THEN phone_digits := right(phone_digits, 10);
    ELSIF length(phone_digits) = 11 AND left(phone_digits, 1) = '0' THEN phone_digits := right(phone_digits, 10);
    END IF;
    contact_email := left(btrim(coalesce(entry ->> 'email', '')), 200);
    IF length(contact_name) < 2 OR phone_digits !~ '^[6-9][0-9]{9}$' THEN
      RAISE EXCEPTION 'Each additional hiring contact needs a name and valid Indian mobile number.' USING ERRCODE = '22023';
    END IF;
    IF contact_email <> '' AND contact_email !~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+[.][A-Za-z]{2,}$' THEN
      RAISE EXCEPTION 'Enter a valid email for each additional hiring contact, or leave it blank.' USING ERRCODE = '22023';
    END IF;
    out_contacts := out_contacts || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'name', contact_name,
      'designation', nullif(designation, ''),
      'phone', phone_digits,
      'email', nullif(contact_email, '')
    )));
  END LOOP;
  RETURN out_contacts;
END;
$$;
REVOKE ALL ON FUNCTION public.normalize_hiring_contacts(jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.list_visible_jobs()
RETURNS SETOF jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  can_view_private boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to see jobs.' USING ERRCODE = '28000';
  END IF;

  SELECT coalesce(subscribed_until > now(), false)
  INTO can_view_private
  FROM public.user_accounts
  WHERE user_id = auth.uid();

  RETURN QUERY
  SELECT jsonb_build_object(
      'id', v.id,
      'title', v.data ->> 'title',
      'location', v.data ->> 'location',
      'category', v.data ->> 'category',
      'rolePosition', nullif(v.data ->> 'rolePosition', ''),
      'extraFields', CASE
        WHEN jsonb_typeof(v.data -> 'extraFields') = 'array' THEN v.data -> 'extraFields'
        ELSE '[]'::jsonb
      END,
      'salary', v.data ->> 'salary',
      'experience', v.data ->> 'experience',
      'qualification', v.data ->> 'qualification',
      'ageLimit', v.data ->> 'ageLimit',
      'vacancyCount', v.data ->> 'vacancyCount',
      'description', v.data ->> 'description',
      'hq', v.data ->> 'hq',
      'division', v.data ->> 'division',
      'pinned', coalesce((v.data ->> 'pinned')::boolean, false),
      'postedAt', coalesce((v.data ->> 'postedAt')::bigint, 0),
      'companyUnlocked', EXISTS (
        SELECT 1 FROM public.company_unlocks AS cu
        WHERE cu.user_id = auth.uid() AND cu.job_id = v.id AND cu.expires_at > now()
      ),
      'unlockExpiresAt', (
        SELECT max(cu.expires_at)::text FROM public.company_unlocks AS cu
        WHERE cu.user_id = auth.uid() AND cu.job_id = v.id AND cu.expires_at > now()
      ),
      'jobUnlocked', EXISTS (
        SELECT 1 FROM public.job_unlocks AS ju
        WHERE ju.user_id = auth.uid() AND ju.job_id = v.id
          AND ju.payment_status = 'paid'
          AND (ju.expires_at IS NULL OR ju.expires_at > now())
      ),
      'jobUnlockExpiresAt', (
        SELECT max(ju.expires_at)::text FROM public.job_unlocks AS ju
        WHERE ju.user_id = auth.uid() AND ju.job_id = v.id
          AND ju.payment_status = 'paid'
          AND (ju.expires_at IS NULL OR ju.expires_at > now())
          AND (ju.expires_at IS NULL OR ju.expires_at < 'infinity'::timestamptz)
      )
    ) || CASE
      WHEN can_view_private OR EXISTS (
        SELECT 1 FROM public.job_unlocks AS ju
        WHERE ju.user_id = auth.uid() AND ju.job_id = v.id
          AND ju.payment_status = 'paid'
          AND (ju.expires_at IS NULL OR ju.expires_at > now())
      ) THEN jsonb_build_object(
        'company', v.data ->> 'company',
        'manager', v.data ->> 'manager',
        'managerDesignation', v.data ->> 'managerDesignation',
        'hiringContacts', CASE WHEN jsonb_typeof(v.data -> 'hiringContacts') = 'array' THEN v.data -> 'hiringContacts' ELSE '[]'::jsonb END,
        'contact', v.data ->> 'contact',
        'managerAltPhone', v.data ->> 'managerAltPhone',
        'managerEmail', v.data ->> 'managerEmail',
        'posterPath', v.data ->> 'posterPath'
      )
      WHEN EXISTS (
        SELECT 1 FROM public.company_unlocks AS cu
        WHERE cu.user_id = auth.uid() AND cu.job_id = v.id AND cu.expires_at > now()
      ) THEN jsonb_build_object('company', v.data ->> 'company')
      ELSE '{}'::jsonb
    END
  FROM public.vacancies AS v
  WHERE coalesce(v.data ->> 'deleted', 'false') <> 'true'
  ORDER BY coalesce((v.data ->> 'pinned')::boolean, false) DESC,
           coalesce((v.data ->> 'postedAt')::bigint, 0) DESC
  LIMIT 500;
END;
$$;

CREATE OR REPLACE FUNCTION public.employee_post_vacancy(p_fields jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  caller_email text := coalesce(auth.jwt() ->> 'email', '');
  new_id text := gen_random_uuid()::text;
  now_ms bigint := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
  v_title text;
  v_company text;
  v_location text;
  v_category text;
  v_poster_path text := btrim(coalesce(p_fields ->> 'posterPath', ''));
  v_role_position text := btrim(coalesce(p_fields ->> 'rolePosition', ''));
  v_data jsonb;
  allowed_categories text[] := ARRAY[
    'MR', 'ABM', 'Part-time', 'E-commerce', 'Finance', 'Banking',
    'IT', 'Healthcare', 'Insurance', 'FMCG', 'Field'
  ];
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_vacancy_editor() OR public.is_app_admin()) THEN
    RAISE EXCEPTION 'Only a vacancy team account can post vacancies.' USING ERRCODE = '42501';
  END IF;

  v_title := btrim(coalesce(p_fields ->> 'title', ''));
  v_company := btrim(coalesce(p_fields ->> 'company', ''));
  v_location := btrim(coalesce(p_fields ->> 'location', ''));
  v_category := coalesce(p_fields ->> 'category', '');

  IF length(v_title) < 2 OR length(v_title) > 120 THEN
    RAISE EXCEPTION 'Enter a job title of 2 to 120 characters.' USING ERRCODE = '22023';
  END IF;
  IF length(v_company) < 2 OR length(v_company) > 120 THEN
    RAISE EXCEPTION 'Enter the company name of 2 to 120 characters.' USING ERRCODE = '22023';
  END IF;
  IF length(v_location) < 2 OR length(v_location) > 120 THEN
    RAISE EXCEPTION 'Enter the city of 2 to 120 characters.' USING ERRCODE = '22023';
  END IF;
  IF NOT (v_category = ANY (allowed_categories)) THEN
    RAISE EXCEPTION 'Choose a valid category.' USING ERRCODE = '22023';
  END IF;
  IF v_role_position <> '' AND (
    length(v_role_position) < 2 OR length(v_role_position) > 80
    OR v_role_position ~ '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+[.][A-Za-z]{2,}'
    OR length(regexp_replace(v_role_position, '[^0-9]', '', 'g')) >= 10
  ) THEN
    RAISE EXCEPTION 'Enter a 2 to 80 character Role/Position without contact details.' USING ERRCODE = '22023';
  END IF;
  IF v_role_position <> '' THEN v_category := 'Field'; END IF;
  IF v_poster_path <> '' AND (
    length(v_poster_path) > 200
    OR split_part(v_poster_path, '/', 1) <> auth.uid()::text
    OR NOT EXISTS (
      SELECT 1 FROM storage.objects AS so
      WHERE so.bucket_id = 'vacancy-posters' AND so.name = v_poster_path
    )
  ) THEN
    RAISE EXCEPTION 'Choose a poster uploaded from this account.' USING ERRCODE = '22023';
  END IF;

  v_data := jsonb_build_object(
    'title', v_title,
    'company', v_company,
    'location', v_location,
    'category', v_category,
    'manager', left(btrim(coalesce(p_fields ->> 'manager', '')), 120),
    'managerDesignation', left(btrim(coalesce(p_fields ->> 'managerDesignation', '')), 120),
    'contact', left(btrim(coalesce(p_fields ->> 'contact', '')), 120),
    'managerAltPhone', left(btrim(coalesce(p_fields ->> 'managerAltPhone', '')), 120),
    'hiringContacts', public.normalize_hiring_contacts(p_fields -> 'hiringContacts'),
    'managerEmail', left(btrim(coalesce(p_fields ->> 'managerEmail', '')), 200),
    'hq', left(btrim(coalesce(p_fields ->> 'hq', '')), 120),
    'division', left(btrim(coalesce(p_fields ->> 'division', '')), 120),
    'salary', left(btrim(coalesce(p_fields ->> 'salary', '')), 120),
    'experience', left(btrim(coalesce(p_fields ->> 'experience', '')), 120),
    'qualification', left(btrim(coalesce(p_fields ->> 'qualification', '')), 200),
    'ageLimit', left(btrim(coalesce(p_fields ->> 'ageLimit', '')), 120),
    'vacancyCount', left(btrim(coalesce(p_fields ->> 'vacancyCount', '')), 80),
    'description', left(coalesce(p_fields ->> 'description', ''), 4000),
    'posterPath', nullif(v_poster_path, ''),
    'rolePosition', nullif(v_role_position, ''),
    'pinned', false,
    'postedAt', now_ms,
    'postedBy', caller_email
  );

  INSERT INTO public.vacancies (id, data, synced_at) VALUES (new_id, v_data, now());
  INSERT INTO public.notifications (id, data, synced_at) VALUES (
    'n_' || replace(gen_random_uuid()::text, '-', ''),
    jsonb_build_object(
      'title', 'New vacancy: ' || v_title,
      'body', v_title || ' · ' || coalesce(nullif(v_role_position, ''), v_category) || ' · ' || v_location
        || E'\n\nOpen Priority Jobs to view the vacancy. Company details are available with an active subscription.',
      'type', 'job',
      'createdAt', now_ms,
      'from', 'MedRep Connect Pro',
      'target', 'all',
      'meta', jsonb_build_object('jobId', new_id)
    ),
    now()
  );
  RETURN jsonb_build_object(
    'id', new_id, 'title', v_title, 'company', v_company,
    'location', v_location, 'category', v_category,
    'rolePosition', nullif(v_role_position, ''), 'postedAt', now_ms
  );
END;
$$;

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
  v_phone text := public.normalize_vacancy_phone_list(coalesce(p_fields ->> 'contact',''));
  v_id uuid;
  v_data jsonb;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in to suggest a vacancy.' USING ERRCODE='28000'; END IF;
  IF p_fields IS NULL OR jsonb_typeof(p_fields) <> 'object' THEN RAISE EXCEPTION 'Vacancy details are required.' USING ERRCODE='22023'; END IF;
  IF length(v_title) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Title must be 2 to 120 characters.' USING ERRCODE='22023'; END IF;
  IF length(v_company) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Company must be 2 to 120 characters.' USING ERRCODE='22023'; END IF;
  IF length(v_location) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'City must be 2 to 120 characters.' USING ERRCODE='22023'; END IF;
  IF v_category NOT IN ('MR','ABM','Part-time','E-commerce','Finance','Banking','IT','Healthcare','Insurance','FMCG','Field') THEN
    RAISE EXCEPTION 'Choose a valid Role/Position.' USING ERRCODE='22023';
  END IF;
  IF length(v_role) NOT BETWEEN 2 AND 80 THEN RAISE EXCEPTION 'Role/Position must be 2 to 80 characters.' USING ERRCODE='22023'; END IF;
  IF v_role ~ '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+[.][A-Za-z]{2,}' OR length(regexp_replace(v_role,'[^0-9]','','g')) >= 10 THEN
    RAISE EXCEPTION 'Role/Position cannot contain contact details.' USING ERRCODE='22023';
  END IF;
  IF v_phone IS NULL THEN RAISE EXCEPTION 'Enter a valid Indian mobile number.' USING ERRCODE='22023'; END IF;
  IF (SELECT count(*) FROM public.vacancy_submissions WHERE submitted_by=v_user AND status='pending') >= 5 THEN
    RAISE EXCEPTION 'You already have five vacancies waiting for review.' USING ERRCODE='22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.vacancy_submissions WHERE submitted_by=v_user AND submitted_at > now()-interval '1 minute') THEN
    RAISE EXCEPTION 'Please wait a minute before sending another vacancy.' USING ERRCODE='22023';
  END IF;

  v_data := jsonb_build_object(
    'title',v_title,'company',v_company,'location',v_location,'category',v_category,
    'rolePosition',nullif(btrim(coalesce(p_fields->>'rolePosition','')),''),'contact',split_part(v_phone,',',1),
    'manager',left(btrim(coalesce(p_fields->>'manager','')),120),
    'managerDesignation',left(btrim(coalesce(p_fields->>'managerDesignation','')),120),
    'hiringContacts',public.normalize_hiring_contacts(p_fields->'hiringContacts'),
    'managerEmail',left(btrim(coalesce(p_fields->>'managerEmail','')),200),
    'hq',left(btrim(coalesce(p_fields->>'hq','')),120),
    'salary',left(btrim(coalesce(p_fields->>'salary','')),120),
    'experience',left(btrim(coalesce(p_fields->>'experience','')),120),
    'qualification',left(btrim(coalesce(p_fields->>'qualification','')),200),
    'vacancyCount',left(btrim(coalesce(p_fields->>'vacancyCount','')),80),
    'description',left(btrim(coalesce(p_fields->>'description','')),2000)
  );
  INSERT INTO public.vacancy_submissions (submitted_by,submitted_email,data)
  VALUES (v_user,coalesce(auth.jwt()->>'email',''),v_data)
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('id',v_id,'status','pending','submittedAt',now());
END;
$function$;

-- Source-aware wrappers used by the team form, CSV batch uploader and admin-approved submissions.
-- Keep the existing role check in employee_post_vacancy() as the final write gate.
CREATE OR REPLACE FUNCTION public.employee_post_vacancy_from_source(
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
  posted := public.employee_post_vacancy(p_fields);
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

CREATE OR REPLACE FUNCTION public.employee_bulk_post_vacancies(
  p_rows jsonb, p_source_type text DEFAULT 'csv_bulk', p_expiry_days integer DEFAULT 21
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  item jsonb;
  posted jsonb;
  results jsonb := '[]'::jsonb;
  row_count integer;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_vacancy_editor() OR public.is_app_admin()) THEN
    RAISE EXCEPTION 'Only a vacancy team account can post vacancies.' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_rows) <> 'array' THEN RAISE EXCEPTION 'Vacancy rows must be a list.' USING ERRCODE = '22023'; END IF;
  row_count := jsonb_array_length(p_rows);
  IF row_count < 1 OR row_count > 50 THEN RAISE EXCEPTION 'Upload between 1 and 50 vacancies at a time.' USING ERRCODE = '22023'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    posted := public.employee_post_vacancy_from_source(item, p_source_type, p_expiry_days);
    results := results || jsonb_build_array(posted);
  END LOOP;
  RETURN results;
END;
$$;


REVOKE ALL ON FUNCTION public.list_visible_jobs() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_visible_jobs() TO authenticated;
REVOKE ALL ON FUNCTION public.employee_post_vacancy(jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.employee_post_vacancy_from_source(jsonb,text,integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.employee_bulk_post_vacancies(jsonb,text,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.employee_post_vacancy(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.employee_post_vacancy_from_source(jsonb,text,integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.employee_bulk_post_vacancies(jsonb,text,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.submit_vacancy_for_review(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_vacancy_for_review(jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
