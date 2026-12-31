import { supabase } from './supabase'
import type { VacancyCategory } from './vacancyCategories'

export type PostedVacancyData = {
  category: VacancyCategory
  title?: string
  job_title?: string
  experience?: string
  qualification?: string
  contact_name?: string
  manager?: string
  phone?: string
  contact?: string
  email?: string
  meta?: Record<string, unknown>
  [key: string]: unknown
}

export type PostedVacancy = {
  id: string
  data: PostedVacancyData
  status: string
  expiresAt?: string
}

export async function listMyPostedVacancies(): Promise<PostedVacancy[]> {
  const { data, error } = await supabase.rpc('list_my_posted_vacancies')
  if (error) throw new Error(error.message || 'Your posted vacancies could not be loaded.')
  if (!Array.isArray(data)) return []
  return data.flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const row = item as Record<string, unknown>
    const fields = row.data && typeof row.data === 'object' ? row.data as PostedVacancyData : null
    if (typeof row.id !== 'string' || !fields || typeof fields.category !== 'string') return []
    return [{ id: row.id, data: fields, status: typeof row.status === 'string' ? row.status : 'active', expiresAt: typeof row.expiresAt === 'string' ? row.expiresAt : undefined }]
  })
}

export async function editMyPostedVacancy(id: string, fields: Record<string, string>): Promise<void> {
  const { error } = await supabase.rpc('edit_my_posted_vacancy', { p_id: id, p_fields: fields })
  if (error) throw new Error(error.message || 'Your vacancy could not be updated.')
}

export async function deleteMyPostedVacancy(id: string): Promise<void> {
  const { error } = await supabase.rpc('delete_my_posted_vacancy', { p_id: id })
  if (error) throw new Error(error.message || 'Your vacancy could not be removed.')
}
