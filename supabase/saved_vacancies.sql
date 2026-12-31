-- Per-account saved vacancies. Job cards toggle these rows so saved state
-- follows the signed-in user across the website and Expo devices.
BEGIN;

CREATE TABLE IF NOT EXISTS public.saved_vacancies (
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  vacancy_id text NOT NULL REFERENCES public.vacancies(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, vacancy_id)
);

CREATE INDEX IF NOT EXISTS saved_vacancies_user_created_idx
  ON public.saved_vacancies (user_id, created_at DESC);

ALTER TABLE public.saved_vacancies ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS saved_vacancies_select_own ON public.saved_vacancies;
DROP POLICY IF EXISTS saved_vacancies_insert_own ON public.saved_vacancies;
DROP POLICY IF EXISTS saved_vacancies_delete_own ON public.saved_vacancies;
CREATE POLICY saved_vacancies_select_own ON public.saved_vacancies
  FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY saved_vacancies_insert_own ON public.saved_vacancies
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY saved_vacancies_delete_own ON public.saved_vacancies
  FOR DELETE TO authenticated USING (user_id = auth.uid());

GRANT SELECT, INSERT, DELETE ON public.saved_vacancies TO authenticated;
REVOKE ALL ON public.saved_vacancies FROM anon;

COMMIT;
