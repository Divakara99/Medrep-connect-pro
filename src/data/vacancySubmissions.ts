import { supabase } from './supabase'
import type { HiringContact, Job } from './jobs'

export type VacancySuggestionFields = Pick<Job, 'title' | 'company' | 'category' | 'location' | 'contact'> & {
  rolePosition?: string
  manager: string
  managerEmail?: string
  hiringContacts?: HiringContact[]
}

export type VacancySuggestion = {
  id: string
  submittedBy: string
  submittedEmail: string
  data: VacancySuggestionFields & Partial<Pick<Job, 'manager' | 'managerDesignation' | 'managerEmail' | 'hiringContacts' | 'hq' | 'salary' | 'experience' | 'qualification' | 'vacancyCount' | 'description'>>
  status: 'pending' | 'approved' | 'rejected'
  submittedAt: string
  reviewedAt?: string
  reviewNote: string
  publishedVacancyId?: string
}

export async function submitVacancySuggestion(fields: VacancySuggestionFields): Promise<void> {
  const { error } = await supabase.rpc('submit_vacancy_for_review', { p_fields: fields })
  if (error) throw new Error(error.message || 'Your vacancy suggestion could not be submitted.')
}

export async function listVacancySuggestions(status: 'pending' | 'approved' | 'rejected' | 'all' = 'pending'): Promise<VacancySuggestion[]> {
  const { data, error } = await supabase.rpc('admin_list_vacancy_submissions', { p_status: status })
  if (error) throw new Error(error.message || 'Vacancy suggestions could not be loaded.')
  if (!Array.isArray(data)) return []
  return data.filter((row): row is Record<string, unknown> => Boolean(row && typeof row === 'object'))
    .map((row) => ({
      id: String(row.id ?? ''),
      submittedBy: String(row.submittedBy ?? ''),
      submittedEmail: String(row.submittedEmail ?? ''),
      data: (row.data && typeof row.data === 'object' ? row.data : {}) as VacancySuggestion['data'],
      status: row.status === 'approved' || row.status === 'rejected' ? row.status : 'pending',
      submittedAt: String(row.submittedAt ?? ''),
      reviewedAt: typeof row.reviewedAt === 'string' ? row.reviewedAt : undefined,
      reviewNote: String(row.reviewNote ?? ''),
      publishedVacancyId: typeof row.publishedVacancyId === 'string' ? row.publishedVacancyId : undefined,
    }))
}

export async function reviewVacancySuggestion(
  id: string,
  decision: 'approve' | 'reject',
  note = '',
): Promise<{ publishedVacancyId?: string }> {
  const { data, error } = await supabase.rpc('admin_review_vacancy_submission', {
    p_id: id,
    p_decision: decision,
    p_note: note.trim(),
  })
  if (error) throw new Error(error.message || 'The vacancy suggestion could not be reviewed.')
  const result = data && typeof data === 'object' ? data as Record<string, unknown> : {}
  return { publishedVacancyId: typeof result.publishedVacancyId === 'string' ? result.publishedVacancyId : undefined }
}
