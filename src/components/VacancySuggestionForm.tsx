import { useState, type ChangeEvent } from 'react'
import { Button, Input, Label, Modal, Select, Textarea } from './ui'
import { CATEGORY_FIELDS, isVacancyCategory, UNIVERSAL_REQUIRED, UNIVERSAL_OPTIONAL, VACANCY_CATEGORIES, type VacancyCategory, type VacancyField } from '../data/vacancyCategories'
import { normalizeIndianMobile } from '../data/vacancyRules'
import { submitVacancySuggestion } from '../data/vacancySubmissions'
import { editMyPostedVacancy, type PostedVacancy } from '../data/myPostedVacancies'

type FieldErrors = Record<string, string>
type Values = Record<string, string>
const emailProblem = (value: string) => value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ? 'Enter a valid email address.' : ''
const uniqueFields = (fields: readonly VacancyField[]) => [...new Map(fields.map((field) => [field.key, field])).values()]

export function VacancySuggestionForm({ open, onClose, onSubmitted, editing }: { open: boolean; onClose: () => void; onSubmitted: () => void; editing?: PostedVacancy | null }) {
  const [category, setCategory] = useState<VacancyCategory>(() => editing && isVacancyCategory(editing.data.category) ? editing.data.category : VACANCY_CATEGORIES[0])
  const [values, setValues] = useState<Values>(() => {
    if (!editing) return {}
    const row = editing.data
    const values: Record<string, unknown> = { ...(row.meta ?? {}) }
    values.job_title = row.job_title ?? row.title ?? ''
    values.experience = row.experience ?? ''
    values.qualification = row.qualification ?? ''
    values.contact_name = row.contact_name ?? row.manager ?? ''
    values.phone = row.phone ?? row.contact ?? ''
    values.email = row.email ?? ''
    return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, Array.isArray(value) ? value.join(', ') : typeof value === 'string' ? value : value == null ? '' : String(value)]))
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const setValue = (key: string, value: string) => setValues((current) => ({ ...current, [key]: value }))
  const reset = () => { setCategory(VACANCY_CATEGORIES[0]); setValues({}); setError(null); setFieldErrors({}) }
  const config = CATEGORY_FIELDS[category]
  const universalKeys = new Set([...UNIVERSAL_REQUIRED, ...UNIVERSAL_OPTIONAL].map((field) => field.key))
  const optionalFields = uniqueFields(config.optional).filter((field) => !universalKeys.has(field.key))

  async function submit() {
    const next: FieldErrors = {}
    for (const field of [...UNIVERSAL_REQUIRED, ...config.required]) {
      const value = (values[field.key] ?? '').trim()
      if (!value) next[field.key] = `Enter ${field.label.toLowerCase()}.`
      if (field.key === 'phone' && value && !/^[6-9]\d{9}$/.test(normalizeIndianMobile(value))) next.phone = 'Enter a valid 10-digit Indian mobile number.'
    }
    for (const field of [...UNIVERSAL_OPTIONAL, ...optionalFields]) {
      if (field.kind === 'email') {
        const issue = emailProblem(values[field.key] ?? '')
        if (issue) next[field.key] = issue
      }
    }
    setFieldErrors(next)
    if (Object.keys(next).length) { setError('Please correct the highlighted fields.'); return }
    setBusy(true); setError(null)
    try {
      const normalized: Values = { ...values, phone: normalizeIndianMobile(values.phone ?? '') }
      const keys = new Set([...UNIVERSAL_REQUIRED, ...UNIVERSAL_OPTIONAL, ...config.required, ...config.optional].map((field) => field.key))
      const fields = Object.fromEntries([...keys].map((key) => [key, (normalized[key] ?? '').trim()]))
      if (editing) await editMyPostedVacancy(editing.id, { category, ...fields })
      else await submitVacancySuggestion({ category, ...fields })
      reset(); onSubmitted()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your vacancy could not be submitted. Please try again.')
    } finally { setBusy(false) }
  }

  const star = <span className="text-rose-700" aria-label="required"> *</span>
  const fieldClass = (key: string) => fieldErrors[key] ? 'border-red-500 bg-red-50 text-red-900 focus:border-red-600 focus:ring-red-500/15' : ''
  const warning = (key: string) => fieldErrors[key] ? <p role="alert" className="mt-1 text-xs font-bold text-red-700">⚠ {fieldErrors[key]}</p> : null
  const renderField = (field: VacancyField, required: boolean) => {
    const value = values[field.key] ?? ''
    const props = { id: `vacancy-${field.key}`, className: fieldClass(field.key), 'aria-invalid': Boolean(fieldErrors[field.key]), value, onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setValue(field.key, event.target.value) }
    return <div key={`${field.key}-${required ? 'required' : 'optional'}`} className={field.kind === 'textarea' ? 'sm:col-span-2' : ''}>
      <Label htmlFor={props.id}>{field.label}{required ? star : null}</Label>
      {field.kind === 'multi' ? <><Select {...props} multiple value={value.split(',').map((item) => item.trim()).filter(Boolean)} onChange={(event) => setValue(field.key, Array.from(event.target.selectedOptions, (option) => option.value).join(', '))}>{(field.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}</Select><p className="text-[11px] text-slate-500">Choose one or more options.</p></>
        : field.kind === 'select' ? <Select {...props}><option value="">Select {field.label.toLowerCase()}</option>{(field.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}</Select>
        : field.kind === 'textarea' ? <Textarea {...props} maxLength={2000} rows={4} placeholder={field.placeholder ?? field.label} />
        : <Input {...props} type={field.kind === 'email' ? 'email' : field.kind === 'tel' ? 'tel' : 'text'} inputMode={field.kind === 'tel' ? 'numeric' : undefined} maxLength={field.key === 'phone' ? 16 : field.kind === 'email' ? 200 : 240} placeholder={field.placeholder ?? field.label} />}
      {warning(field.key)}
    </div>
  }

  return <Modal open={open} onClose={() => { if (!busy) { reset(); onClose() } }} title={editing ? 'Edit Your Vacancy' : 'Post New Vacancy'} wide>
    <div className="space-y-3">
      <div><Label htmlFor="vacancy-category">Category{star}</Label><Select id="vacancy-category" value={category} onChange={(event) => { const next = event.target.value; if (isVacancyCategory(next)) { setCategory(next); setFieldErrors({}); setError(null) } }}><option value="">Select category</option>{VACANCY_CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}</Select></div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {UNIVERSAL_REQUIRED.map((field) => renderField(field, true))}
        {UNIVERSAL_OPTIONAL.map((field) => <div key={field.key} className="sm:col-span-2">{renderField(field, false)}</div>)}
        {config.required.map((field) => renderField(field, true))}
      </div>
      <details className="rounded-xl border border-slate-200 bg-slate-50 p-3">
        <summary className="cursor-pointer font-bold text-slate-800">Add More Details (Optional)</summary>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">{optionalFields.map((field) => renderField(field, false))}</div>
      </details>
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-sm font-semibold text-rose-800">{error}</p>}
      <div className="flex gap-2"><Button type="button" variant="secondary" className="flex-1" disabled={busy} onClick={() => { reset(); onClose() }}>Cancel</Button><Button type="button" className="flex-1" disabled={busy} onClick={() => { void submit() }}>{busy ? (editing ? 'Saving…' : 'Submitting…') : (editing ? 'Save changes' : 'Submit vacancy')}</Button></div>
    </div>
  </Modal>
}
