export const VACANCY_CSV_HEADERS = [
  'job_title', 'company_name', 'role', 'contact_name', 'Contact number', 'Alternate contact',
  'Manager email', 'additional_contacts', 'city', 'headquarters', 'division', 'salary_package', 'experience',
  'qualification', 'age_limit', 'vacancies_count', 'description', 'contact_designation',
] as const

export type VacancyCsvRow = {
  title: string
  company: string
  category: string
  rolePosition: string
  manager: string
  managerDesignation: string
  contact: string
  alternateContact: string
  managerEmail: string
  additionalContacts: string
  city: string
  hq: string
  division: string
  salary: string
  experience: string
  qualification: string
  ageLimit: string
  vacancyCount: string
  description: string
}

const HEADER_KEYS: Record<string, keyof VacancyCsvRow> = {
  title: 'title',
  'job title': 'title',
  job_title: 'title',
  company: 'company',
  company_name: 'company',
  category: 'category',
  'role/position': 'rolePosition',
  'role / position': 'rolePosition',
  role: 'rolePosition',
  manager: 'manager',
  contact_name: 'manager',
  contact_designation: 'managerDesignation',
  'contact number': 'contact',
  contact_phone: 'contact',
  contact: 'contact',
  'alternate contact': 'alternateContact',
  'alternate number': 'alternateContact',
  alternate_contact: 'alternateContact',
  alternate_phone: 'alternateContact',
  'manager email': 'managerEmail',
  manager_email: 'managerEmail',
  additional_contacts: 'additionalContacts',
  'additional hiring contacts': 'additionalContacts',
  email: 'managerEmail',
  city: 'city',
  location: 'city',
  hq: 'hq',
  headquarters: 'hq',
  'hq / area': 'hq',
  'hq/area': 'hq',
  'hq / territory': 'hq',
  division: 'division',
  salary: 'salary',
  salary_package: 'salary',
  experience: 'experience',
  qualification: 'qualification',
  'age limit': 'ageLimit',
  age_limit: 'ageLimit',
  vacancies_count: 'vacancyCount',
  'number of vacancies': 'vacancyCount',
  'vacancy count': 'vacancyCount',
  'job description': 'description',
  description: 'description',
}

/** Parse an RFC 4180-style CSV, including escaped quotes and quoted line breaks. */
export function parseCsv(text: string): VacancyCsvRow[] {
  const input = text.replace(/^\uFEFF/, '')
  const records: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false

  for (let index = 0; index < input.length; index += 1) {
    const char = input[index]
    if (quoted) {
      if (char === '"' && input[index + 1] === '"') {
        cell += '"'
        index += 1
      } else if (char === '"') {
        quoted = false
      } else {
        cell += char
      }
      continue
    }
    if (char === '"' && cell.length === 0) {
      quoted = true
    } else if (char === ',') {
      row.push(cell)
      cell = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[index + 1] === '\n') index += 1
      row.push(cell)
      if (row.some((value) => value.trim())) records.push(row)
      row = []
      cell = ''
    } else {
      cell += char
    }
  }
  if (quoted) throw new Error('A quoted CSV value was not closed.')
  row.push(cell)
  if (row.some((value) => value.trim())) records.push(row)
  if (records.length < 2) return []

  const headers = records[0].map((header) => header.trim().toLowerCase().replace(/\s+/g, ' '))
  const mapped = headers.map((header) => HEADER_KEYS[header] ?? null)
  if (!mapped.some((key) => key !== null)) {
    throw new Error('Use the provided template or include columns such as Title, Company, Role/Position, Contact number, and City.')
  }
  const mappedKeys = new Set(mapped.filter((key): key is keyof VacancyCsvRow => key !== null))
  const required: [keyof VacancyCsvRow, string][] = [
    ['title', 'Title'], ['company', 'Company'], ['contact', 'Contact number'], ['city', 'City'],
  ]
  const missing = required.filter(([key]) => !mappedKeys.has(key)).map(([, label]) => label)
  if (!mappedKeys.has('rolePosition') && !mappedKeys.has('category')) missing.push('Role/Position')
  if (missing.length) throw new Error(`Missing required columns: ${missing.join(', ')}`)
  return records.slice(1).map((record) => {
    const values: Partial<VacancyCsvRow> = {}
    mapped.forEach((key, index) => {
      if (key) values[key] = record[index] ?? ''
    })
    return {
      title: values.title ?? '',
      company: values.company ?? '',
      category: values.category ?? '',
      rolePosition: values.rolePosition ?? '',
      manager: values.manager ?? '',
      managerDesignation: values.managerDesignation ?? '',
      contact: values.contact ?? '',
      alternateContact: values.alternateContact ?? '',
      managerEmail: values.managerEmail ?? '',
      additionalContacts: values.additionalContacts ?? '',
      city: values.city ?? '',
      hq: values.hq ?? '',
      division: values.division ?? '',
      salary: values.salary ?? '',
      experience: values.experience ?? '',
      qualification: values.qualification ?? '',
      ageLimit: values.ageLimit ?? '',
      vacancyCount: values.vacancyCount ?? '',
      description: values.description ?? '',
    }
  })
}
