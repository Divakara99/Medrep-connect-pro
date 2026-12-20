import { callEdgeFunction, hasAdminRole, supabase } from './supabase'
import { notifyDevices } from './push'
import type { Job } from './jobs'
import { deleteReasonProblem, type ActorRole, type AuditRow } from './vacancyRules'
import { parseFillCheck, type FillCheck } from './fillCheck'

/**
 * Vacancy team: login accounts that only post and delete vacancies, and the
 * audit log the administrator reads. Team logins are created through the
 * admin-manage-employees function (service role on the server). Posting,
 * listing and deleting go through three database functions that check the
 * caller's role themselves.
 */

export type TeamLogin = { userId: string; email: string; name: string; createdAt: number }

export type TeamVacancy = {
  id: string
  title: string
  company: string
  location: string
  category: string
  rolePosition?: string
  qualification?: string
  ageLimit?: string
  vacancyCount?: string
  postedAt: number
  postedBy: string
  /** Set when the administrator asks whether this vacancy is still open. */
  fillCheck?: FillCheck
}

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string }

function errorText(cause: unknown, fallback: string): string {
  return cause instanceof Error && cause.message ? cause.message : fallback
}

async function requireAdminSession(): Promise<void> {
  const { data: { session }, error } = await supabase.auth.getSession()
  if (error || !session || !hasAdminRole(session.user)) {
    throw new Error('Only a signed-in administrator can manage the vacancy team.')
  }
}

/** Calls the admin-manage-employees function and returns its JSON body. */
async function callEmployeeFunction(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data, error } = await callEdgeFunction('admin-manage-employees', body)
  if (error) throw new Error(error)
  return data ?? {}
}

// ---------------------------------------------------------------------------
// Administrator: team logins
// ---------------------------------------------------------------------------

export async function listTeamLogins(): Promise<TeamLogin[]> {
  await requireAdminSession()
  const payload = await callEmployeeFunction({ action: 'list' })
  const rows = (payload.employees ?? []) as { user_id: string; email: string; name: string; created_at: string }[]
  return rows.map((row) => ({
    userId: row.user_id,
    email: row.email,
    name: row.name,
    createdAt: new Date(row.created_at).getTime(),
  }))
}

export async function createTeamLogin(input: {
  email: string
  name: string
  password: string
}): Promise<Result<{ login: TeamLogin }>> {
  try {
    await requireAdminSession()
    const payload = await callEmployeeFunction({ action: 'create', ...input })
    const employee = payload.employee as { user_id: string; email: string; name: string }
    return {
      ok: true,
      login: { userId: employee.user_id, email: employee.email, name: employee.name, createdAt: Date.now() },
    }
  } catch (cause) {
    return { ok: false, error: errorText(cause, 'The team login could not be created.') }
  }
}

export async function resetTeamPassword(userId: string, password: string): Promise<Result> {
  try {
    await requireAdminSession()
    await callEmployeeFunction({ action: 'resetPassword', userId, password })
    return { ok: true }
  } catch (cause) {
    return { ok: false, error: errorText(cause, 'The password could not be changed.') }
  }
}

export async function deleteTeamLogin(userId: string): Promise<Result> {
  try {
    await requireAdminSession()
    await callEmployeeFunction({ action: 'delete', userId })
    return { ok: true }
  } catch (cause) {
    return { ok: false, error: errorText(cause, 'The team login could not be deleted.') }
  }
}

// ---------------------------------------------------------------------------
// Administrator: audit log (every vacancy added or deleted, by anyone)
// ---------------------------------------------------------------------------

type AuditDbRow = {
  id: number
  action: 'added' | 'deleted'
  vacancy_id: string
  title: string
  company: string
  location: string
  category: string
  role_position: string
  actor_role: ActorRole
  actor_email: string
  reason: string | null
  created_at: string
}

export async function listVacancyAudit(limit = 1000): Promise<AuditRow[]> {
  await requireAdminSession()
  const { data, error } = await supabase
    .from('vacancy_audit')
    .select('id,action,vacancy_id,title,company,location,category,role_position,actor_role,actor_email,reason,created_at')
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw new Error(error.message || 'The vacancy activity could not be loaded.')
  return ((data ?? []) as unknown as AuditDbRow[]).map((row) => ({
    id: row.id,
    action: row.action,
    vacancyId: row.vacancy_id,
    title: row.title,
    company: row.company,
    location: row.location,
    category: row.category,
    rolePosition: row.role_position ?? '',
    actorRole: row.actor_role,
    actorEmail: row.actor_email,
    reason: row.reason,
    createdAt: new Date(row.created_at).getTime(),
  }))
}

// ---------------------------------------------------------------------------
// Vacancy team: post, list and delete
// ---------------------------------------------------------------------------

export type TeamPostFields = Omit<Job, 'id' | 'postedAt' | 'pinned' | 'postedBy'>

export async function teamPostVacancy(
  fields: TeamPostFields,
  sourceType: Job['sourceType'] = 'manual',
  expiryDays = 21,
): Promise<Result<{ id: string }>> {
  const payload = {
    title: fields.title,
    company: fields.company,
    manager: fields.manager ?? '',
    managerDesignation: fields.managerDesignation ?? '',
    contact: fields.contact ?? '',
    managerAltPhone: fields.managerAltPhone ?? '',
    managerEmail: fields.managerEmail ?? '',
    hiringContacts: fields.hiringContacts ?? [],
    location: fields.location,
    hq: fields.hq ?? '',
    division: fields.division ?? '',
    category: fields.category,
    rolePosition: fields.rolePosition ?? '',
    salary: fields.salary ?? '',
    experience: fields.experience ?? '',
    qualification: fields.qualification ?? '',
    ageLimit: fields.ageLimit ?? '',
    vacancyCount: fields.vacancyCount ?? '',
    description: fields.description ?? '',
    posterPath: fields.posterPath ?? '',
  }
  const { data, error } = await supabase.rpc('employee_post_vacancy_from_source', {
    p_fields: payload,
    p_source_type: sourceType ?? 'manual',
    p_expiry_days: expiryDays,
  })
  if (error) return { ok: false, error: error.message || 'The vacancy could not be posted.' }
  const id = (data as { id: string }).id
  // The database already wrote the notice for every user; ask the send-push
  // function to ring their phones as well (the team role may push a vacancy).
  void notifyDevices({ jobId: id })
  return { ok: true, id }
}

export async function teamBulkPostVacancies(
  fields: TeamPostFields[],
  sourceType: Job['sourceType'] = 'csv_bulk',
  expiryDays = 21,
): Promise<Result<{ count: number }>> {
  if (fields.length < 1 || fields.length > 50) return { ok: false, error: 'Upload between 1 and 50 vacancies at a time.' }
  const rows = fields.map((item) => ({
    title: item.title, company: item.company, manager: item.manager ?? '',
    managerDesignation: item.managerDesignation ?? '', contact: item.contact ?? '',
    managerAltPhone: item.managerAltPhone ?? '', managerEmail: item.managerEmail ?? '',
    hiringContacts: item.hiringContacts ?? [],
    location: item.location, hq: item.hq ?? '', division: item.division ?? '',
    category: item.category, rolePosition: item.rolePosition ?? '', salary: item.salary ?? '',
    experience: item.experience ?? '', qualification: item.qualification ?? '',
    ageLimit: item.ageLimit ?? '', vacancyCount: item.vacancyCount ?? '',
    description: item.description ?? '', posterPath: item.posterPath ?? '',
  }))
  const { data, error } = await supabase.rpc('employee_bulk_post_vacancies', {
    p_rows: rows, p_source_type: sourceType, p_expiry_days: expiryDays,
  })
  if (error) return { ok: false, error: error.message || 'The batch could not be posted.' }
  const posted = Array.isArray(data) ? data as { id?: string }[] : []
  for (const item of posted) if (item.id) void notifyDevices({ jobId: item.id })
  return { ok: true, count: posted.length }
}

export async function teamListVacancies(): Promise<TeamVacancy[]> {
  const { data, error } = await supabase.rpc('employee_list_vacancies')
  if (error) throw new Error(error.message || 'Vacancies could not be loaded.')
  return ((data ?? []) as unknown as { id: string; title: string; company: string; location: string; category: string; rolePosition?: string; qualification?: string; ageLimit?: string; vacancyCount?: string; postedAt: number; postedBy: string; fillCheck?: unknown }[])
    .map((row) => ({
      id: row.id,
      title: row.title,
      company: row.company,
      location: row.location,
      category: row.category,
      rolePosition: row.rolePosition,
      qualification: row.qualification,
      ageLimit: row.ageLimit,
      vacancyCount: row.vacancyCount,
      postedAt: Number(row.postedAt) || 0,
      postedBy: row.postedBy ?? '',
      fillCheck: parseFillCheck(row.fillCheck),
    }))
}

/**
 * Answers the administrator's "is this still open?" question. The database
 * stamps who answered and when, so the reply cannot be forged from the browser.
 */
export async function teamAnswerFillCheck(id: string, answer: 'open' | 'filled'): Promise<Result> {
  if (!id) return { ok: false, error: 'Choose the vacancy and try again.' }
  if (answer !== 'open' && answer !== 'filled') return { ok: false, error: 'Answer Open or Filled.' }
  const { error } = await supabase.rpc('employee_answer_fill_check', { p_id: id, p_answer: answer })
  if (error) return { ok: false, error: error.message || 'The answer could not be saved.' }
  return { ok: true }
}

export async function teamDeleteVacancy(id: string, reason: string): Promise<Result> {
  const problem = deleteReasonProblem(reason)
  if (problem) return { ok: false, error: problem }
  const { error } = await supabase.rpc('employee_delete_vacancy', { p_id: id, p_reason: reason.trim() })
  if (error) return { ok: false, error: error.message || 'The vacancy could not be deleted.' }
  return { ok: true }
}
