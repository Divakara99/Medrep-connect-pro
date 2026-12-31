import { useRef, useState } from 'react'
import { addJob, CATEGORIES, type Job } from '../data/jobs'
import { findConfidentialContact } from '../data/jobDescription'
import { digitsOnly, mobileNumberProblem, normalizeIndianMobile, normalizeIndianMobileList } from '../data/vacancyRules'
import { parseCsv, type VacancyCsvRow } from '../data/vacancyCsv'
import { checkVacancyDuplicates, type VacancyDuplicateFields } from '../data/vacancyDuplicates'
import { downloadTemplateInAndroid } from '../data/nativeDownloads'
import { Button, Card } from './ui'

type JobDraft = Omit<Job, 'id' | 'postedAt'>
type PreparedRow = { rowNumber: number; title: string; draft?: JobDraft; errors: string[]; source: VacancyCsvRow; selected: boolean; posted: boolean }

const MAX_FILE_BYTES = 2 * 1024 * 1024
const MAX_ROWS = 100
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function duplicateFields(draft: JobDraft): VacancyDuplicateFields {
  return {
    title: draft.title,
    company: draft.company,
    manager: draft.manager,
    contact: draft.contact,
    rolePosition: draft.rolePosition,
    managerAltPhone: draft.managerAltPhone,
    managerEmail: draft.managerEmail,
    hiringContacts: draft.hiringContacts,
    location: draft.location,
    hq: draft.hq,
    division: draft.division,
    category: draft.category,
    salary: draft.salary,
    experience: draft.experience,
    qualification: draft.qualification,
    ageLimit: draft.ageLimit,
    vacancyCount: draft.vacancyCount,
    description: draft.description,
  }
}

function prepareRow(row: VacancyCsvRow, index: number): PreparedRow {
  const errors: string[] = []
  const title = row.title.trim()
  const company = row.company.trim()
  const location = row.city.trim()
  const category = row.category.trim()
  const rolePosition = row.rolePosition.trim() || category
  const validCategory = CATEGORIES.find((option) => option !== 'All' && option === rolePosition) as Exclude<Job['category'], 'All'> | undefined
  const savedCategory = validCategory ?? (rolePosition ? 'Field' : undefined)
  if (!title) errors.push('Title is required.')
  if (!company) errors.push('Company is required.')
  if (!location) errors.push('City is required.')
  if (!row.manager.trim()) errors.push('Hiring contact name is required.')
  if (!row.managerDesignation.trim()) errors.push('Hiring person type is required.')
  if (!rolePosition) errors.push('Category / Role/Position is required.')
  if (rolePosition && !validCategory) {
    if (rolePosition.length < 2 || rolePosition.length > 80) errors.push('Role/Position must be 2 to 80 characters.')
    if (findConfidentialContact(rolePosition)) errors.push('Role/Position cannot contain contact details.')
  }
  const contactNumbers = normalizeIndianMobileList(row.contact)
  const contactProblem = contactNumbers.length ? null : mobileNumberProblem(row.contact)
  if (contactProblem) errors.push(`Contact number: ${contactProblem}`)
  const alternateProblem = mobileNumberProblem(row.alternateContact, { optional: true })
  if (alternateProblem) errors.push(`Alternate contact: ${alternateProblem}`)
  if (row.managerEmail && !emailPattern.test(row.managerEmail.trim())) errors.push('Manager email is not valid.')
  const hiringContacts = row.additionalContacts.split(';').map((part) => part.trim()).filter(Boolean).map((part) => {
    const [name = '', designation = '', phone = '', email = ''] = part.split('|').map((item) => item.trim())
    return { name, designation, phone: normalizeIndianMobile(phone), email }
  })
  if (hiringContacts.length > 10) errors.push('Add no more than 10 additional hiring contacts.')
  hiringContacts.forEach((contact, contactIndex) => {
    if (!contact.name || !contact.designation || mobileNumberProblem(contact.phone) || !/^[6-9]\d{9}$/.test(normalizeIndianMobile(contact.phone))) errors.push(`Additional contact ${contactIndex + 1} must include a name, hiring person type and valid mobile number.`)
    if (contact.email && !emailPattern.test(contact.email)) errors.push(`Additional contact ${contactIndex + 1} email is not valid.`)
  })
  const hqEntries = row.hq.split(/[;\r\n]+/).map((entry) => entry.trim()).filter(Boolean)
  if (!hqEntries.length) errors.push('At least one HQ is required.')
  if (hqEntries.join('\n').length > 120) errors.push('Combined HQ entries must stay within 120 characters.')
  if (!row.division.trim()) errors.push('Division is required.')
  if (!row.salary.trim()) errors.push('Salary is required.')
  if (!row.experience.trim()) errors.push('Experience is required.')
  if (!row.qualification.trim()) errors.push('Qualification is required.')
  if (!row.ageLimit.trim()) errors.push('Age limit is required; use "Not specified" if unknown.')
  if (!row.vacancyCount.trim()) errors.push('Number of vacancies is required.')
  if (row.description.trim().length < 5) errors.push('Job description is required (at least 5 characters).')
  const descriptionProblem = findConfidentialContact(row.description)
  if (descriptionProblem) errors.push(descriptionProblem)

  if (errors.length || !savedCategory) return { rowNumber: index + 2, title: title || `CSV row ${index + 2}`, errors, source: row, selected: true, posted: false }

  return {
    rowNumber: index + 2,
    title,
    errors,
    source: row,
    selected: true,
    posted: false,
    draft: {
      title,
      company,
      category: savedCategory,
      rolePosition: validCategory ? undefined : rolePosition,
      manager: row.manager.trim() || undefined,
      managerDesignation: row.managerDesignation.trim() || undefined,
      contact: contactNumbers[0] ?? digitsOnly(row.contact),
      managerAltPhone: row.alternateContact.trim()
        ? normalizeIndianMobile(row.alternateContact)
        : contactNumbers[1],
      sourceType: 'csv_bulk',
      managerEmail: row.managerEmail.trim() || undefined,
      hiringContacts: hiringContacts.length ? hiringContacts : undefined,
      location,
      hq: hqEntries.length ? hqEntries.join('\n') : undefined,
      division: row.division.trim() || undefined,
      salary: row.salary.trim() || undefined,
      experience: row.experience.trim() || undefined,
      qualification: row.qualification.trim() || undefined,
      ageLimit: row.ageLimit.trim() || undefined,
      vacancyCount: row.vacancyCount.trim() || undefined,
      description: row.description.trim() || undefined,
      pinned: false,
      extraFields: [],
    },
  }
}

/** CSV template parser and one-click batch posting for admins. */
export function BulkVacancyUpload({ onComplete }: { onComplete: (count: number) => Promise<void> }) {
  const [rows, setRows] = useState<PreparedRow[]>([])
  const inputRef = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [uploaded, setUploaded] = useState(0)
  const [duplicateWarnings, setDuplicateWarnings] = useState<string[]>([])
  const [duplicatesApproved, setDuplicatesApproved] = useState(false)
  const invalidCount = rows.filter((row) => row.errors.length > 0).length
  const selectedCount = rows.filter((row) => row.selected && !row.posted && row.draft).length

  async function readFile(file?: File) {
    setRows([])
    setFileName(file?.name ?? '')
    setError(null)
    setUploaded(0)
    setDuplicateWarnings([])
    setDuplicatesApproved(false)
    if (!file) return
    if (file.size > MAX_FILE_BYTES) {
      setError('Keep the CSV file under 2 MB.')
      return
    }
    try {
      const parsed = parseCsv(await file.text())
      if (parsed.length > MAX_ROWS) throw new Error(`Upload no more than ${MAX_ROWS} vacancies at a time.`)
      setRows(parsed.map(prepareRow))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not read the CSV file.')
    }
  }

  function invalidateDuplicateReview() {
    setDuplicateWarnings([])
    setDuplicatesApproved(false)
  }

  function updateRow(rowNumber: number, key: keyof VacancyCsvRow, value: string) {
    invalidateDuplicateReview()
    setRows((current) => current.map((row) => {
      if (row.rowNumber !== rowNumber || row.posted) return row
      const refreshed = prepareRow({ ...row.source, [key]: value }, row.rowNumber - 2)
      return { ...refreshed, selected: row.selected, posted: false }
    }))
  }

  async function upload() {
    if (busy || selectedCount === 0) return
    setBusy(true)
    setError(null)
    const startingUploaded = uploaded
    let completed = uploaded
    try {
      if (!duplicatesApproved) {
        const warnings: string[] = []
        for (const row of rows.filter((item) => item.selected && !item.posted)) {
          if (!row.draft || row.errors.length > 0) continue
          const result = await checkVacancyDuplicates(duplicateFields(row.draft))
          if (result.status !== 'none') {
            const matches = result.matches.map((match) => `“${match.title}” · ${match.company} · ${match.location}`).join('; ')
            warnings.push(`CSV row ${row.rowNumber}: ${matches || 'the server could not fully compare this vacancy'}`)
          }
        }
        if (warnings.length > 0) {
          setDuplicateWarnings(warnings)
          return
        }
      }
      const selectedRows = rows.filter((row) => row.selected && !row.posted)
      if (selectedRows.some((row) => !row.draft || row.errors.length > 0)) throw new Error('Fix selected invalid rows before publishing.')
        for (const row of selectedRows) {
          const draft = row.draft as JobDraft
          try {
            await addJob(draft)
            completed += 1
            setRows((current) => current.map((item) => item.rowNumber === row.rowNumber ? { ...item, posted: true, selected: false } : item))
            setUploaded(completed)
          } catch (cause) {
            const reason = cause instanceof Error ? cause.message : 'The vacancy could not be saved.'
            throw new Error(`Uploaded ${completed} vacancies so far. CSV row ${row.rowNumber} failed: ${reason} You can retry selected rows.`)
          }
        }
      await onComplete(completed - startingUploaded)
      setDuplicateWarnings([])
      setDuplicatesApproved(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The batch could not be uploaded.')
      if (completed > startingUploaded) await onComplete(completed - startingUploaded)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="space-y-2.5 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-slate-900">Upload multiple vacancies</h3>
          <details className="mt-0.5 text-xs text-slate-600">
            <summary className="cursor-pointer font-semibold text-brand-800">CSV posting instructions</summary>
            <p className="mt-1 leading-snug">Fill one vacancy per CSV row. Enter a listed Role/Position or type a custom one, then upload the validated batch.</p>
          </details>
        </div>
        <a
          href={`${import.meta.env.BASE_URL}templates/medrep_vacancy_template.csv`}
          download="medrep_vacancy_template.csv"
          onClick={(event) => downloadTemplateInAndroid(event, 'templates/medrep_vacancy_template.csv', 'medrep_vacancy_template.csv', 'text/csv')}
          className="shrink-0 rounded-lg bg-brand-50 px-2.5 py-1.5 text-xs font-bold text-brand-800 ring-1 ring-brand-200 hover:bg-brand-100"
        >
          Download CSV template
        </a>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept=".csv,text/csv"
        aria-label="Choose a vacancy batch CSV"
        onChange={(event) => { void readFile(event.target.files?.[0]) }}
        disabled={busy}
        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-2.5 file:py-1.5 file:text-xs file:font-bold file:text-brand-800"
      />
      <details className="text-[11px] leading-snug text-slate-500">
        <summary className="cursor-pointer font-semibold text-brand-800">CSV rules and file limit</summary>
        <p className="mt-1">Keep Contact number, Manager email and Alternate contact in separate columns, in that order; enter one number per phone column. Additional hiring contacts use Name | Designation | Phone | Email, separated by semicolons; name, designation and phone are required for each added contact. Email may be blank. Separate multiple HQs with semicolons; at least one HQ is required for every category. Maximum {MAX_ROWS} vacancies per file.</p>
      </details>
      {fileName && <p className="truncate text-xs font-semibold text-slate-700">Selected: {fileName}</p>}
      {rows.length > 0 && (
        <div className="rounded-lg bg-slate-50 px-2.5 py-2 text-xs text-slate-700 ring-1 ring-slate-200">
          {rows.filter((row) => row.draft && !row.errors.length).length} of {rows.length} rows ready
          {uploaded > 0 && ` · ${uploaded} already published`}
          <label className="ml-2 inline-flex items-center gap-1.5 font-bold"><input type="checkbox" checked={rows.some((row) => row.selected && !row.posted)} onChange={(event) => { invalidateDuplicateReview(); setRows((current) => current.map((row) => row.posted ? row : { ...row, selected: event.target.checked })) }} /> Select rows to publish</label>
          {invalidCount > 0 && (
            <details className="mt-1.5">
              <summary className="cursor-pointer font-bold text-rose-700">Fix {invalidCount} invalid row{invalidCount === 1 ? '' : 's'}</summary>
              <ul className="mt-1 list-inside list-disc space-y-0.5 text-rose-800">
                {rows.filter((row) => row.errors.length > 0).map((row) => (
                  <li key={row.rowNumber}>Row {row.rowNumber} ({row.title}): {row.errors.join(' ')}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
      {rows.length > 0 && (
        <div className="max-h-80 space-y-2 overflow-y-auto pr-1" aria-label="CSV row review queue">
          {rows.map((row) => (
            <div key={row.rowNumber} className={`rounded-xl border p-2.5 ${row.posted ? 'border-emerald-200 bg-emerald-50/60' : row.errors.length ? 'border-rose-200 bg-rose-50/60' : 'border-slate-200 bg-white'}`}>
              <div className="mb-2 flex items-center gap-2">
                <input type="checkbox" aria-label={`Select CSV row ${row.rowNumber}`} checked={row.selected} disabled={row.posted} onChange={(event) => { invalidateDuplicateReview(); setRows((current) => current.map((item) => item.rowNumber === row.rowNumber ? { ...item, selected: event.target.checked } : item)) }} />
                <span className="text-xs font-bold text-slate-800">Row {row.rowNumber}: {row.title}</span>
                <span className={`ml-auto rounded-full px-2 py-0.5 text-[10px] font-extrabold ${row.posted ? 'bg-emerald-100 text-emerald-800' : row.errors.length ? 'bg-rose-100 text-rose-800' : 'bg-blue-100 text-blue-800'}`}>{row.posted ? 'Published' : row.errors.length ? 'Needs review' : 'Ready'}</span>
                <button type="button" aria-label={`Remove CSV row ${row.rowNumber}`} disabled={row.posted} onClick={() => { invalidateDuplicateReview(); setRows((current) => current.filter((item) => item.rowNumber !== row.rowNumber)) }} className="rounded px-1.5 py-0.5 text-xs font-bold text-slate-500 hover:bg-white hover:text-rose-700 disabled:opacity-40">Remove</button>
              </div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-5">
                {([
                  ['title', 'Title'], ['company', 'Company'], ['rolePosition', 'Role/Position'], ['manager', 'Contact name'], ['managerDesignation', 'Contact designation'],
                  ['contact', 'Contact number'], ['managerEmail', 'Manager email'], ['alternateContact', 'Alternate contact'], ['additionalContacts', 'Additional hiring contacts (Name | Designation | Phone | Email; …)'], ['city', 'City'], ['hq', 'HQ / Area'],
                ] as const).map(([key, label]) => (
                  <label key={key} className="min-w-0 text-[10px] font-semibold text-slate-600">{label}
                    <input value={row.source[key]} disabled={row.posted} onChange={(event) => updateRow(row.rowNumber, key, event.target.value)} aria-label={`CSV row ${row.rowNumber} ${label}`} className="mt-0.5 w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900 disabled:bg-slate-100" />
                  </label>
                ))}
              </div>
              {row.errors.length > 0 && <p className="mt-1.5 text-[11px] font-semibold text-rose-800">{row.errors.join(' ')}</p>}
            </div>
          ))}
        </div>
      )}
      {duplicateWarnings.length > 0 && (
        <div className="space-y-1.5 rounded-lg bg-amber-50 px-2.5 py-2 text-xs text-amber-950 ring-1 ring-amber-200">
          <p className="font-bold">Review possible matches before importing.{uploaded > 0 ? ` ${uploaded} earlier rows were already uploaded.` : ' No vacancies have been uploaded yet.'}</p>
          <ul className="list-inside list-disc space-y-0.5">
            {duplicateWarnings.map((warning) => <li key={warning}>{warning}</li>)}
          </ul>
          <label className="flex items-start gap-2 pt-1 font-semibold">
            <input type="checkbox" className="mt-0.5" checked={duplicatesApproved} onChange={(event) => setDuplicatesApproved(event.target.checked)} />
            I reviewed these matches and want to continue with this CSV batch.
          </label>
        </div>
      )}
      {error && <p role="alert" className="text-xs font-bold text-rose-700">{error}</p>}
      <Button type="button" className="w-full sm:w-auto" onClick={() => { void upload() }} disabled={busy || selectedCount === 0 || rows.some((row) => row.selected && !row.posted && row.errors.length > 0) || (duplicateWarnings.length > 0 && !duplicatesApproved)}>
        {busy ? `Publishing ${uploaded} of ${rows.length}…` : duplicateWarnings.length > 0 && !duplicatesApproved ? 'Review matches above' : duplicatesApproved ? `Publish ${selectedCount} selected` : `Check duplicates & publish ${selectedCount} selected`}
      </Button>
    </Card>
  )
}
