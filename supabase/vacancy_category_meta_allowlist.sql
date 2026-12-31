-- Only declared category fields may be stored in vacancies.meta. This protects
-- the public JSONB projection from arbitrary keys supplied to the RPC.
BEGIN;

CREATE OR REPLACE FUNCTION public.sanitize_vacancy_category_meta()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  allowed text[];
  clean_meta jsonb;
BEGIN
  allowed := CASE NEW.category
    WHEN 'MR / Business Executive' THEN ARRAY['company_name','division','hq','city','state','salary','two_wheeler_required','no_of_vacancies','job_description']
    WHEN 'ASM / ABM' THEN ARRAY['company_name','division','hq','city','state','team_size_handled','salary','age_limit','notice_period','vehicle_required','job_description']
    WHEN 'RSM / RM' THEN ARRAY['company_name','division','regional_hq','city','states_zones_covered','prior_managerial_exp','team_size_handled','salary','hospital_key_accounts','travel_percentage','age_limit','notice_period','job_description']
    WHEN 'ZSM / NSM' THEN ARRAY['company_name','division','base_location','zone_region','experience_10_plus','team_size_handled','salary','industry_segment','relocation_allowed','job_description']
    WHEN 'E-Commerce / Quick Commerce' THEN ARRAY['platforms_handled','role_focus','city','state','salary','skills','work_mode','age_limit','job_description']
    WHEN 'FMCG Sales (SO / TSI / DSR)' THEN ARRAY['company_name','hq','city','state','channel_type','role_type','salary','incentives_ta_da','two_wheeler_required','distributor_exp','no_of_vacancies','job_description']
    WHEN 'Part-Time / Freelance' THEN ARRAY['working_hours_shift','payout_structure','location','company_name','fixed_stipend_commission','days_per_week','age_limit','job_description']
    WHEN 'Work From Home (WFH)' THEN ARRAY['work_mode','languages_required','shift_timing','equipment_required','company_name','salary','fixed_vs_variable','location_preference','job_description']
    WHEN 'Hospital / Institutional (KAM)' THEN ARRAY['company_name','division','hospital_type','hq','city','state','salary','specialty_exposure','tender_contract_exp','job_description']
    WHEN 'Delivery / Logistics' THEN ARRAY['company_name','hub_station_name','pincode_zone','shift_window','vehicle_type','driving_license_required','pay_type','joining_bonus','fuel_allowance','smartphone_required','kyc_docs_required','job_description']
    WHEN 'Others / General' THEN ARRAY['department_unit','work_mode','city','state','company_name','salary','employment_type','working_days','age_limit','job_description']
    ELSE NULL
  END;
  IF allowed IS NULL THEN RETURN NEW; END IF;
  SELECT coalesce(jsonb_object_agg(key,value),'{}'::jsonb) INTO clean_meta
  FROM jsonb_each(coalesce(NEW.meta,'{}'::jsonb)) WHERE key = ANY(allowed);
  NEW.meta := clean_meta;
  NEW.data := jsonb_set(coalesce(NEW.data,'{}'::jsonb), '{meta}', clean_meta, true);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS vacancies_sanitize_category_meta ON public.vacancies;
CREATE TRIGGER vacancies_sanitize_category_meta
  BEFORE INSERT OR UPDATE ON public.vacancies
  FOR EACH ROW EXECUTE FUNCTION public.sanitize_vacancy_category_meta();
REVOKE ALL ON FUNCTION public.sanitize_vacancy_category_meta() FROM PUBLIC, anon, authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
