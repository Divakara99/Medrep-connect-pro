import { supabase } from './supabase'

/** Saved ids are scoped to the authenticated Supabase user by RLS. */
export async function listSavedVacancyIds(): Promise<Set<string>> {
  const { data, error } = await supabase.from('saved_vacancies').select('vacancy_id')
  if (error) throw new Error(error.message || 'Saved vacancies could not be loaded.')
  return new Set((data ?? []).map((row) => String(row.vacancy_id)))
}

export async function setVacancySaved(vacancyId: string, saved: boolean): Promise<void> {
  if (saved) {
    const { error } = await supabase.from('saved_vacancies').insert({ vacancy_id: vacancyId })
    if (error && !/duplicate key|already exists/i.test(error.message)) throw new Error(error.message || 'This vacancy could not be saved.')
    return
  }
  const { error } = await supabase.from('saved_vacancies').delete().eq('vacancy_id', vacancyId)
  if (error) throw new Error(error.message || 'This saved vacancy could not be removed.')
}
