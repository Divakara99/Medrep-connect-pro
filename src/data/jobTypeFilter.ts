export const JOB_TYPE_OPTIONS = ['Full-time', 'Part-time', 'Contract', 'Internship'] as const
export type JobTypeOption = typeof JOB_TYPE_OPTIONS[number]

type JobTypeLike = {
  title?: string
  description?: string
  category?: string
  jobType?: string
  employmentType?: string
  type?: string
  extraFields?: Array<{ label?: string; value?: string }>
  meta?: Record<string, unknown>
}

/** Infer a broad employment type from explicit type fields and vacancy text. */
export function inferredJobType(job: JobTypeLike): JobTypeOption {
  const extraType = job.extraFields?.filter((item) => /job type|employment type|work type/i.test(item.label ?? '')).map((item) => item.value ?? '').join(' ')
  const metaType = [job.meta?.employment_type, job.meta?.employmentType, job.meta?.job_type, job.meta?.jobType]
    .filter((value): value is string => typeof value === 'string').join(' ')
  const text = [job.jobType, job.employmentType, job.type, extraType, metaType, job.title, job.description, job.category]
    .filter(Boolean).join(' ').toLowerCase().replace(/[–—]/g, '-')
  if (/intern(ship)?/.test(text)) return 'Internship'
  if (/part[ -]?time/.test(text)) return 'Part-time'
  if (/contract|temporary|fixed[ -]?term/.test(text)) return 'Contract'
  return 'Full-time'
}

/** Multiple checked types are ORed; no checked type means no type restriction. */
export function matchesJobTypes(job: JobTypeLike, selected: readonly JobTypeOption[]): boolean {
  return selected.length === 0 || selected.includes(inferredJobType(job))
}
