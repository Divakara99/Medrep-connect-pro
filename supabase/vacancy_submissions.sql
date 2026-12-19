-- Public users may suggest vacancies, but only admins can publish them.
-- Submissions stay in a separate RLS-protected table until an admin approves.
CREATE TABLE IF NOT EXISTS public.vacancy_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submitted_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  submitted_email text NOT NULL DEFAULT '',
  data jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  review_note text NOT NULL DEFAULT '',
  published_vacancy_id text REFERENCES public.vacancies(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS vacancy_submissions_status_date_idx
  ON public.vacancy_submissions (status, submitted_at DESC);
CREATE INDEX IF NOT EXISTS vacancy_submissions_user_status_idx
  ON public.vacancy_submissions (submitted_by, status);

ALTER TABLE public.vacancy_submissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.vacancy_submissions FROM PUBLIC, anon, authenticated;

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

CREATE OR REPLACE FUNCTION public.admin_list_vacancy_submissions(p_status text DEFAULT 'pending')
RETURNS SETOF jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_app_admin() THEN RAISE EXCEPTION 'Administrator access is required.' USING ERRCODE='42501'; END IF;
  IF p_status NOT IN ('pending','approved','rejected','all') THEN RAISE EXCEPTION 'Choose a valid review status.' USING ERRCODE='22023'; END IF;
  RETURN QUERY
  SELECT jsonb_build_object(
    'id',s.id,'submittedBy',s.submitted_by,'submittedEmail',s.submitted_email,'data',s.data,
    'status',s.status,'submittedAt',s.submitted_at,'reviewedAt',s.reviewed_at,
    'reviewedBy',s.reviewed_by,'reviewNote',s.review_note,'publishedVacancyId',s.published_vacancy_id
  )
  FROM public.vacancy_submissions s
  WHERE p_status='all' OR s.status=p_status
  ORDER BY s.submitted_at DESC
  LIMIT 200;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_review_vacancy_submission(p_id uuid,p_decision text,p_note text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
  current_submission public.vacancy_submissions%ROWTYPE;
  posted jsonb;
  published_id text;
  note_text text := left(btrim(coalesce(p_note,'')),500);
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_app_admin() THEN RAISE EXCEPTION 'Administrator access is required.' USING ERRCODE='42501'; END IF;
  IF p_decision NOT IN ('approve','reject') THEN RAISE EXCEPTION 'Choose approve or reject.' USING ERRCODE='22023'; END IF;
  SELECT * INTO current_submission FROM public.vacancy_submissions WHERE id=p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This submission no longer exists.' USING ERRCODE='P0002'; END IF;
  IF current_submission.status <> 'pending' THEN RAISE EXCEPTION 'This submission has already been reviewed.' USING ERRCODE='22023'; END IF;

  IF p_decision='approve' THEN
    posted := public.employee_post_vacancy_from_source(current_submission.data,'manual',21);
    published_id := posted->>'id';
    UPDATE public.vacancy_submissions
    SET status='approved', reviewed_at=now(), reviewed_by=auth.uid(), review_note=note_text, published_vacancy_id=published_id
    WHERE id=p_id;
    RETURN jsonb_build_object('id',p_id,'status','approved','publishedVacancyId',published_id,'posted',posted);
  END IF;

  UPDATE public.vacancy_submissions
  SET status='rejected', reviewed_at=now(), reviewed_by=auth.uid(), review_note=note_text
  WHERE id=p_id;
  RETURN jsonb_build_object('id',p_id,'status','rejected');
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_vacancy_for_review(jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_list_vacancy_submissions(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_review_vacancy_submission(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_vacancy_for_review(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_vacancy_submissions(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_review_vacancy_submission(uuid,text,text) TO authenticated;
