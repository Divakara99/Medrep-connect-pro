-- Category-driven vacancy schema. Core values are typed columns; category-only
-- values remain in meta JSONB so adding a field does not require schema churn.
BEGIN;

ALTER TABLE public.vacancies
  ADD COLUMN IF NOT EXISTS category text,
  ADD COLUMN IF NOT EXISTS job_title text,
  ADD COLUMN IF NOT EXISTS experience text,
  ADD COLUMN IF NOT EXISTS qualification text,
  ADD COLUMN IF NOT EXISTS contact_name text,
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

-- Keep old deployments and admin tooling compatible while backfilling the
-- typed core from existing JSONB rows.
UPDATE public.vacancies SET
  category = coalesce(category, data ->> 'category', 'Others / General'),
  job_title = coalesce(job_title, data ->> 'job_title', data ->> 'title'),
  experience = coalesce(experience, data ->> 'experience'),
  qualification = coalesce(qualification, data ->> 'qualification'),
  contact_name = coalesce(contact_name, data ->> 'contact_name', data ->> 'manager'),
  phone = coalesce(phone, data ->> 'phone', data ->> 'contact'),
  email = coalesce(email, data ->> 'email', data ->> 'managerEmail'),
  meta = CASE WHEN jsonb_typeof(data -> 'meta') = 'object' THEN data -> 'meta' ELSE meta END;

DO $$
DECLARE item record;
BEGIN
  FOR item IN SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.vacancies'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP EXECUTE format('ALTER TABLE public.vacancies DROP CONSTRAINT %I', item.conname); END LOOP;
END $$;
ALTER TABLE public.vacancies ADD CONSTRAINT vacancies_status_allowed
  CHECK (status IN ('active','expired','draft','on_hold','pending_approval'));

CREATE INDEX IF NOT EXISTS vacancies_category_status_idx ON public.vacancies (category, status, expires_at DESC);
CREATE INDEX IF NOT EXISTS vacancies_created_by_idx ON public.vacancies (created_by, synced_at DESC);
CREATE INDEX IF NOT EXISTS vacancies_cleaned_phone_idx ON public.vacancies (cleaned_phone);
CREATE INDEX IF NOT EXISTS vacancies_meta_gin_idx ON public.vacancies USING gin (meta jsonb_path_ops);

CREATE OR REPLACE FUNCTION public.sync_vacancy_category_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  phone_text text;
  meta_value jsonb;
BEGIN
  IF TG_OP = 'INSERT' OR NEW.data IS DISTINCT FROM OLD.data THEN
    NEW.category := coalesce(nullif(btrim(NEW.data ->> 'category'), ''), NEW.category, 'Others / General');
    NEW.job_title := coalesce(nullif(btrim(NEW.data ->> 'job_title'), ''), nullif(btrim(NEW.data ->> 'title'), ''), NEW.job_title);
    NEW.experience := coalesce(nullif(btrim(NEW.data ->> 'experience'), ''), NEW.experience);
    NEW.qualification := coalesce(nullif(btrim(NEW.data ->> 'qualification'), ''), NEW.qualification);
    NEW.contact_name := coalesce(nullif(btrim(NEW.data ->> 'contact_name'), ''), nullif(btrim(NEW.data ->> 'manager'), ''), NEW.contact_name);
    NEW.phone := coalesce(nullif(btrim(NEW.data ->> 'phone'), ''), nullif(btrim(NEW.data ->> 'contact'), ''), NEW.phone);
    NEW.email := coalesce(nullif(btrim(NEW.data ->> 'email'), ''), nullif(btrim(NEW.data ->> 'managerEmail'), ''), NEW.email);
    meta_value := CASE WHEN jsonb_typeof(NEW.data -> 'meta') = 'object' THEN NEW.data -> 'meta' ELSE NEW.meta END;
    NEW.meta := coalesce(meta_value, '{}'::jsonb);
  ELSE
    NEW.data := coalesce(NEW.data, '{}'::jsonb)
      || jsonb_build_object('category', NEW.category, 'job_title', NEW.job_title,
        'experience', NEW.experience, 'qualification', NEW.qualification,
        'contact_name', NEW.contact_name, 'phone', NEW.phone, 'email', NEW.email,
        'meta', coalesce(NEW.meta, '{}'::jsonb));
  END IF;
  phone_text := coalesce(NEW.phone, NEW.data ->> 'phone', NEW.data ->> 'contact', '');
  NEW.cleaned_phone := public.normalize_indian_phone(phone_text);
  NEW.created_by := coalesce(NEW.created_by, auth.uid());
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS vacancies_require_entry_fields ON public.vacancies;
DROP TRIGGER IF EXISTS vacancies_sync_category_columns ON public.vacancies;
CREATE TRIGGER vacancies_sync_category_columns
  BEFORE INSERT OR UPDATE ON public.vacancies
  FOR EACH ROW EXECUTE FUNCTION public.sync_vacancy_category_columns();

-- Preserve the established admin-only raw-table boundary; users submit only
-- through the validated RPC below and read through list_visible_jobs().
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

CREATE OR REPLACE FUNCTION public.list_visible_jobs()
RETURNS SETOF jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE can_view_private boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in to see jobs.' USING ERRCODE = '28000'; END IF;
  SELECT coalesce(subscribed_until > now(),false) INTO can_view_private FROM public.user_accounts WHERE user_id=auth.uid();
  RETURN QUERY SELECT jsonb_build_object(
    'id',v.id,'title',coalesce(v.job_title,v.data->>'title'),'location',coalesce(v.data->>'location',v.meta->>'city',v.meta->>'base_location',v.meta->>'location',''),
    'category',coalesce(v.category,v.data->>'category'),'experience',v.experience,'qualification',v.qualification,
    'meta',CASE
      WHEN can_view_private OR EXISTS(SELECT 1 FROM public.job_unlocks ju WHERE ju.user_id=auth.uid() AND ju.job_id=v.id AND ju.payment_status='paid' AND (ju.expires_at IS NULL OR ju.expires_at>now())) THEN v.meta
      ELSE (v.meta-'company_name'-'email') || CASE WHEN EXISTS(SELECT 1 FROM public.company_unlocks cu WHERE cu.user_id=auth.uid() AND cu.job_id=v.id AND cu.expires_at>now()) THEN jsonb_build_object('company_name',v.meta->>'company_name') ELSE '{}'::jsonb END
    END,
    'salary',coalesce(v.meta->>'salary',v.data->>'salary'),'description',coalesce(v.meta->>'job_description',v.data->>'description'),
    'hq',coalesce(v.meta->>'hq',v.meta->>'regional_hq',v.data->>'hq'),'division',coalesce(v.meta->>'division',v.data->>'division'),
    'pinned',coalesce((v.data->>'pinned')::boolean,false),'postedAt',CASE WHEN v.data->>'postedAt'~'^[0-9]{1,13}$' THEN (v.data->>'postedAt')::bigint ELSE 0 END,
    'companyUnlocked',EXISTS(SELECT 1 FROM public.company_unlocks cu WHERE cu.user_id=auth.uid() AND cu.job_id=v.id AND cu.expires_at>now()),
    'unlockExpiresAt',(SELECT max(cu.expires_at)::text FROM public.company_unlocks cu WHERE cu.user_id=auth.uid() AND cu.job_id=v.id AND cu.expires_at>now()),
    'jobUnlocked',EXISTS(SELECT 1 FROM public.job_unlocks ju WHERE ju.user_id=auth.uid() AND ju.job_id=v.id AND ju.payment_status='paid' AND (ju.expires_at IS NULL OR ju.expires_at>now())),
    'jobUnlockExpiresAt',(SELECT max(ju.expires_at)::text FROM public.job_unlocks ju WHERE ju.user_id=auth.uid() AND ju.job_id=v.id AND ju.payment_status='paid' AND (ju.expires_at IS NULL OR ju.expires_at>now()))
  ) || CASE WHEN can_view_private OR EXISTS(SELECT 1 FROM public.job_unlocks ju WHERE ju.user_id=auth.uid() AND ju.job_id=v.id AND ju.payment_status='paid' AND (ju.expires_at IS NULL OR ju.expires_at>now())) THEN jsonb_build_object(
    'company',coalesce(v.meta->>'company_name',v.data->>'company'),'manager',v.contact_name,'contact',v.phone,'cleanedPhone',v.cleaned_phone,'managerEmail',coalesce(v.email,v.meta->>'email'),'contact_name',v.contact_name,'phone',v.phone,'email',coalesce(v.email,v.meta->>'email'),'posterPath',v.data->>'posterPath'
  ) ELSE '{}'::jsonb END
  FROM public.vacancies v WHERE coalesce(v.data->>'deleted','false')<>'true' AND v.status='active' AND v.expires_at>now()
  ORDER BY coalesce((v.data->>'pinned')::boolean,false) DESC,CASE WHEN v.data->>'postedAt'~'^[0-9]{1,13}$' THEN (v.data->>'postedAt')::bigint ELSE 0 END DESC LIMIT 500;
END;
$$;
REVOKE ALL ON FUNCTION public.list_visible_jobs() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_visible_jobs() TO authenticated;

-- Approval promotes the already-created pending row. Rejection leaves an audit
-- row and makes the vacancy non-public without creating a duplicate posting.
CREATE OR REPLACE FUNCTION public.admin_review_vacancy_submission(p_id uuid,p_decision text,p_note text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE current_submission public.vacancy_submissions%ROWTYPE; published_id text; note_text text := left(btrim(coalesce(p_note,'')),500);
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_app_admin() THEN RAISE EXCEPTION 'Administrator access is required.' USING ERRCODE='42501'; END IF;
  IF p_decision NOT IN ('approve','reject') THEN RAISE EXCEPTION 'Choose approve or reject.' USING ERRCODE='22023'; END IF;
  SELECT * INTO current_submission FROM public.vacancy_submissions WHERE id=p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This submission no longer exists.' USING ERRCODE='P0002'; END IF;
  IF current_submission.status <> 'pending' THEN RAISE EXCEPTION 'This submission has already been reviewed.' USING ERRCODE='22023'; END IF;
  published_id := current_submission.published_vacancy_id;
  IF p_decision='approve' THEN
    IF published_id IS NULL THEN
      SELECT id INTO published_id FROM public.vacancies WHERE created_by=current_submission.submitted_by AND data=current_submission.data ORDER BY synced_at DESC LIMIT 1;
    END IF;
    IF published_id IS NULL THEN
      -- Historical queue rows predate the pending vacancy row and retain the
      -- former one-time publication path.
      published_id := public.admin_post_vacancy_from_source(current_submission.data, 'manual', 21) ->> 'id';
    ELSE
      UPDATE public.vacancies SET status='active',expires_at=now()+interval '21 days',synced_at=now() WHERE id=published_id;
    END IF;
    UPDATE public.vacancy_submissions SET status='approved',reviewed_at=now(),reviewed_by=auth.uid(),review_note=note_text,published_vacancy_id=published_id WHERE id=p_id;
    RETURN jsonb_build_object('id',p_id,'status','approved','publishedVacancyId',published_id);
  END IF;
  IF published_id IS NOT NULL THEN UPDATE public.vacancies SET status='draft',data=jsonb_set(data,'{deleted}','true'::jsonb,true),synced_at=now() WHERE id=published_id; END IF;
  UPDATE public.vacancy_submissions SET status='rejected',reviewed_at=now(),reviewed_by=auth.uid(),review_note=note_text WHERE id=p_id;
  RETURN jsonb_build_object('id',p_id,'status','rejected');
END;
$$;
REVOKE ALL ON FUNCTION public.admin_review_vacancy_submission(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_vacancy_submission(uuid,text,text) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
