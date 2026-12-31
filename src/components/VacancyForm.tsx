import { useState } from 'react'
import { Badge, Button, Input, Label, Modal, Select, Textarea } from './ui'
import { CATEGORY_FIELDS, isVacancyCategory, UNIVERSAL_OPTIONAL, UNIVERSAL_REQUIRED, VACANCY_CATEGORIES, type VacancyCategory, type VacancyField } from '../data/vacancyCategories'
import { addJob, CATEGORIES, descriptionPoints, getJobs, updateJob, type HiringContact, type Job } from '../data/jobs'
import { cleanExtraFields, extraFieldProblem, EXTRA_FIELD_LIMIT, type ExtraField } from '../data/extraFields'
import { findConfidentialContact, generateVacancyDescriptionDraft } from '../data/jobDescription'
import { digitsOnly, hasNonPhoneCharacters, mobileNumberProblem, MOBILE_DIGITS, MOBILE_MAX_DIGITS, MAX_HQ_TEXT_LENGTH, normalizeIndianMobile, parseHeadquarters, serializeHeadquarters } from '../data/vacancyRules'
import { extractExtraFields, normalizeVacancyEntryTableText, type VacancyExtraction } from '../data/vacancyExtraction'
import { checkVacancyDuplicates, vacancyDuplicateApprovalKey, type VacancyDuplicateCheck, type VacancyDuplicateFields } from '../data/vacancyDuplicates'
import { parseVacancyInput } from '../data/vacancyParse'
import { downloadTemplateInAndroid } from '../data/nativeDownloads'
import { BulkVacancyUpload } from './BulkVacancyUpload'

/**
 * The administrator vacancy form for posting, editing, and pinning.
 */

/**
 * What the pasted-text reader may find, in form order. Auto-fill never writes
 * these on its own: the admin ticks the values that belong in this vacancy.
 */
function expiryFromNow(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString()
}

const HIRING_DESIGNATIONS = ['Manager', 'ASM', 'RSM', 'ZSM', 'HR', 'Other']
const RequiredMark = () => <span className="text-rose-700" aria-label="required"> *</span>
function FieldWarning({ message }: { message?: string }) { return message ? <p role="alert" className="mt-1 text-xs font-bold text-red-700">⚠ {message}</p> : null }

const EXTRACTED_FIELDS: { key: keyof VacancyExtraction; label: string }[] = [
  { key: 'title', label: 'Title' },
  { key: 'company', label: 'Company' },
  { key: 'category', label: 'Role/Position' },
  { key: 'manager', label: 'Contact name' },
  { key: 'managerDesignation', label: 'Contact designation' },
  { key: 'contact', label: 'Contact number' },
  { key: 'managerAltPhone', label: 'Alternate number' },
  { key: 'managerEmail', label: 'Manager email' },
  { key: 'additionalContacts', label: 'Additional contacts (Name | Designation | Phone | Email)' },
  { key: 'location', label: 'City' },
  { key: 'hq', label: 'HQ' },
  { key: 'division', label: 'Division' },
  { key: 'salary', label: 'Salary' },
  { key: 'experience', label: 'Experience' },
  { key: 'qualification', label: 'Qualification' },
  { key: 'ageLimit', label: 'Age limit' },
  { key: 'vacancyCount', label: 'Number of vacancies' },
  { key: 'description', label: 'Job description' },
]

/**
 * `seed` fills a brand-new form (no id) with values that came from somewhere
 * else — the activity log of a deleted vacancy that has no body left to
 * restore. It never edits an existing vacancy: that is what `job` is for.
 */
export function VacancyForm({ job, seed, open, onClose, onSaved }: {
  job: Job | null
  seed?: Partial<Job>
  open: boolean
  onClose: () => void
  onSaved: () => void
}) {
  // A saved vacancy wins over a seed; both are read-only starting values.
  const start = job ?? seed ?? null
  const [title, setTitle] = useState(start?.title ?? '')
  const [company, setCompany] = useState(start?.company ?? '')
  const [manager, setManager] = useState(start?.manager ?? '')
  const [managerDesignation, setManagerDesignation] = useState(start?.managerDesignation ?? '')
  const [expiryDays, setExpiryDays] = useState(21)
  const [sourceType, setSourceType] = useState<NonNullable<Job['sourceType']>>(
    start?.sourceType === 'flyer_image' || start?.sourceType === 'document_upload' ? 'manual' : start?.sourceType ?? 'manual',
  )
  const [previewMode, setPreviewMode] = useState<'free' | 'pro'>('free')
  const [extractionQueue, setExtractionQueue] = useState<VacancyExtraction[]>([])
  // Mobile fields hold digits only — any formatting already on an older
  // vacancy is dropped here, so what is saved is always a clean number.
  const [contact, setContact] = useState(() => digitsOnly(start?.contact ?? ''))
  const [managerAltPhone, setManagerAltPhone] = useState(() => normalizeIndianMobile(start?.managerAltPhone ?? ''))
  // Shown inside the field itself (red border + red text), never in a list
  // below the form.
  const [contactError, setContactError] = useState<string | null>(null)
  const [altPhoneError, setAltPhoneError] = useState<string | null>(null)
  const [managerEmail, setManagerEmail] = useState(start?.managerEmail ?? '')
  const [hiringContacts, setHiringContacts] = useState<HiringContact[]>(() => start?.hiringContacts?.map((contact) => ({ ...contact })) ?? [])
  const [location, setLocation] = useState(start?.location ?? '')
  const [hqEntries, setHqEntries] = useState(() => {
    const savedEntries = parseHeadquarters(start?.hq)
    return savedEntries.length > 0 ? savedEntries : ['']
  })
  const [division, setDivision] = useState(start?.division ?? '')
  const [category, setCategory] = useState<Exclude<Job['category'], 'All'>>((start?.category as Exclude<Job['category'], 'All'> | undefined) ?? 'MR')
  const [entryCategory, setEntryCategory] = useState<VacancyCategory>(isVacancyCategory(String(start?.category ?? '')) ? String(start?.category) as VacancyCategory : VACANCY_CATEGORIES[0])
  const [entryValues, setEntryValues] = useState<Record<string, unknown>>(() => ({ ...(start?.meta ?? {}) }))
  const [entryOptionalOpen, setEntryOptionalOpen] = useState(false)
  const [manualRolePosition, setManualRolePosition] = useState(Boolean(start?.rolePosition))
  const [customRolePosition, setCustomRolePosition] = useState(start?.rolePosition ?? '')
  const [salary, setSalary] = useState(start?.salary ?? '')
  const [experience, setExperience] = useState(start?.experience ?? '')
  const [qualification, setQualification] = useState(start?.qualification ?? '')
  const [ageLimit, setAgeLimit] = useState(start?.ageLimit ?? '')
  const [vacancyCount, setVacancyCount] = useState(start?.vacancyCount ?? '')
  const [description, setDescription] = useState(start?.description ?? '')
  const [pinned, setPinned] = useState(start?.pinned ?? false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [sourceText, setSourceText] = useState('')
  const [uploadTab, setUploadTab] = useState<'text' | 'csv'>('text')
  const [extracting, setExtracting] = useState(false)
  const [extractStatus, setExtractStatus] = useState('')
  const [extractError, setExtractError] = useState<string | null>(null)
  const [extractNotice, setExtractNotice] = useState<string | null>(null)
  // Values found in the pasted text, waiting for the admin to choose them.
  // Details with no field of their own — created by a paste, or added here.
  const [extraFields, setExtraFields] = useState<ExtraField[]>(() => start?.extraFields ?? [])
  // Every extracted value is editable before it is filled: pasted vacancy text
  // can be imperfect, and correcting it here is faster than filling and editing later.
  type ReviewExtra = ExtraField & { checked: boolean }
  const [review, setReview] = useState<{
    fields: VacancyExtraction
    picked: Partial<Record<keyof VacancyExtraction, boolean>>
    extras: ReviewExtra[]
  } | null>(null)
  const [duplicatePrompt, setDuplicatePrompt] = useState<{ result: VacancyDuplicateCheck; approvalKey: string } | null>(null)
  const [approvedDuplicateReview, setApprovedDuplicateReview] = useState<string | null>(null)
  const designationSelection = HIRING_DESIGNATIONS.includes(managerDesignation) ? managerDesignation : managerDesignation ? 'Other' : ''
  const entryConfig = CATEGORY_FIELDS[entryCategory]
  const entryUniversalKeys = new Set([...UNIVERSAL_REQUIRED, ...UNIVERSAL_OPTIONAL].map((field) => field.key))
  const entryOptionalFields = [...new Map(entryConfig.optional.map((field) => [field.key, field])).values()].filter((field) => !entryUniversalKeys.has(field.key))
  const entryFieldValue = (key: string) => key === 'job_title' ? title : key === 'experience' ? experience : key === 'qualification' ? qualification : key === 'contact_name' ? manager : key === 'phone' ? contact : key === 'email' ? managerEmail : String(entryValues[key] ?? '')
  const setEntryFieldValue = (key: string, value: string) => {
    if (key === 'job_title') setTitle(value)
    else if (key === 'experience') setExperience(value)
    else if (key === 'qualification') setQualification(value)
    else if (key === 'contact_name') setManager(value)
    else if (key === 'phone') setContact(digitsOnly(value).slice(0, MOBILE_MAX_DIGITS))
    else if (key === 'email') setManagerEmail(value)
    else setEntryValues((current) => ({ ...current, [key]: value }))
  }
  const renderEntryField = (field: VacancyField, required: boolean) => {
    const value = entryFieldValue(field.key)
    const errorText = fieldErrors[field.key]
    const controlClass = errorText ? '!border-red-500 !bg-red-50' : ''
    return <div key={`${field.key}-${required}`} className={field.kind === 'textarea' ? 'sm:col-span-2' : ''}>
      <Label>{field.label}{required ? <RequiredMark /> : null}</Label>
      {field.kind === 'select' ? <Select className={controlClass} value={value} onChange={(event) => setEntryFieldValue(field.key, event.target.value)}><option value="">Select {field.label.toLowerCase()}</option>{(field.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}</Select>
        : field.kind === 'multi' ? <Select multiple className={controlClass} value={value.split(',').map((item) => item.trim()).filter(Boolean)} onChange={(event) => setEntryFieldValue(field.key, Array.from(event.target.selectedOptions, (option) => option.value).join(', '))}>{(field.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}</Select>
        : field.kind === 'textarea' ? <Textarea className={controlClass} value={value} onChange={(event) => setEntryFieldValue(field.key, event.target.value)} maxLength={2000} rows={4} placeholder={field.placeholder ?? field.label} />
        : <Input className={controlClass} type={field.kind === 'email' ? 'email' : field.kind === 'tel' ? 'tel' : 'text'} value={value} onChange={(event) => setEntryFieldValue(field.key, event.target.value)} maxLength={240} placeholder={field.placeholder ?? field.label} />}
      <FieldWarning message={errorText} />
    </div>
  }

  /**
   * Mobile fields accept digits only. A letter is refused as it is typed and
   * the complaint stays inside that one field; formatting characters (space,
   * +, -, brackets) are silently dropped, so a pasted number still works.
   */
  function changeMobile(raw: string, setValue: (value: string) => void, setProblem: (problem: string | null) => void, useIndiaPrefix = false) {
    const digits = useIndiaPrefix ? normalizeIndianMobile(raw) : digitsOnly(raw)
    setValue(digits.slice(0, useIndiaPrefix ? MOBILE_DIGITS : MOBILE_MAX_DIGITS))
    setProblem(hasNonPhoneCharacters(raw) ? 'Letters are not allowed here — digits only.' : null)
  }

  function updateHq(index: number, value: string) {
    setHqEntries((entries) => entries.map((entry, current) => current === index ? value : entry))
  }

  function addHq() {
    setHqEntries((entries) => [...entries, ''])
  }

  function removeHq(index: number) {
    setHqEntries((entries) => entries.filter((_, current) => current !== index))
  }

  function collectDraftFields(): VacancyDuplicateFields {
    return {
      title,
      company,
      manager,
      contact,
      managerAltPhone,
      managerEmail,
      hiringContacts: hiringContacts.filter((entry) => entry.name.trim() || entry.phone.trim()).map((entry) => ({ ...entry, name: entry.name.trim(), phone: normalizeIndianMobile(entry.phone), designation: entry.designation?.trim(), email: entry.email?.trim() })),
      location,
      hq: serializeHeadquarters(hqEntries),
      division,
      category,
      rolePosition: manualRolePosition ? customRolePosition.trim() : undefined,
      salary,
      experience,
      qualification,
      ageLimit,
      vacancyCount,
      description,
    }
  }

  /** What this field holds right now, used to leave typed values alone. */
  function collectCategoryDraftFields(): VacancyDuplicateFields & Pick<Job, 'meta'> {
    const meta = Object.fromEntries([...entryConfig.required, ...entryConfig.optional].map((field) => [field.key, entryFieldValue(field.key).trim()]))
    return {
      ...collectDraftFields(), title: title.trim(), category: entryCategory,
      company: String(meta.company_name ?? ''), location: String(meta.city ?? meta.base_location ?? meta.location ?? ''),
      hq: String(meta.hq ?? meta.regional_hq ?? ''), division: String(meta.division ?? ''),
      salary: String(meta.salary ?? ''), experience: experience.trim(), qualification: qualification.trim(),
      ageLimit: String(meta.age_limit ?? ''), vacancyCount: String(meta.no_of_vacancies ?? ''),
      description: String(meta.job_description ?? ''), manager: manager.trim(), contact: normalizeIndianMobile(contact),
      managerEmail: String(meta.email ?? managerEmail).trim(), meta,
    }
  }

  function draftValue(key: keyof VacancyExtraction): string {
    switch (key) {
      case 'title': return title
      case 'company': return company
      case 'category': return manualRolePosition ? customRolePosition : category
      case 'manager': return manager
      case 'managerDesignation': return managerDesignation
      case 'contact': return contact
      case 'managerAltPhone': return managerAltPhone
      case 'managerEmail': return managerEmail
      case 'additionalContacts': return hiringContacts.map((entry) => [entry.name, entry.designation ?? '', entry.phone, entry.email ?? ''].join(' | ')).join('; ')
      case 'location': return location
      case 'hq': return serializeHeadquarters(hqEntries)
      case 'division': return division
      case 'salary': return salary
      case 'experience': return experience
      case 'qualification': return qualification
      case 'ageLimit': return ageLimit
      case 'vacancyCount': return vacancyCount
      case 'description': return description
      default: return ''
    }
  }

  /**
   * Writes the values the admin ticked. HQ is special: a pasted block fills the
   * first HQ box and never adds boxes of its own, so importing text can never
   * create new fields in the form.
   */
  function applyExtractedFields(fields: VacancyExtraction) {
    if (fields.title?.trim()) setTitle(fields.title.trim())
    if (fields.company?.trim()) setCompany(fields.company.trim())
    if (fields.manager?.trim()) setManager(fields.manager.trim())
    if (fields.managerDesignation?.trim()) setManagerDesignation(fields.managerDesignation.trim())
    if (fields.contact?.trim()) {
      setContact(digitsOnly(fields.contact).slice(0, MOBILE_MAX_DIGITS))
      setContactError(null)
    }
    if (fields.managerAltPhone?.trim()) {
      setManagerAltPhone(normalizeIndianMobile(fields.managerAltPhone).slice(0, MOBILE_DIGITS))
      setAltPhoneError(null)
    }
    if (fields.managerEmail?.trim()) setManagerEmail(fields.managerEmail.trim())
    if (fields.additionalContacts?.trim()) {
      const parsedContacts = fields.additionalContacts.split(/[;\n]+/).map((part) => {
        const [name = '', designation = '', phone = '', email = ''] = part.split('|').map((value) => value.trim())
        return { name, designation, phone: digitsOnly(phone), email }
      }).filter((entry) => entry.name || entry.phone)
      if (parsedContacts.length) setHiringContacts(parsedContacts.slice(0, 10))
    }
    if (fields.location?.trim()) setLocation(fields.location.trim())
    if (fields.hq?.trim()) {
      const hqText = fields.hq
        .split(/\r?\n/)
        .map((entry) => entry.trim())
        .filter(Boolean)
        .join(', ')
        .slice(0, MAX_HQ_TEXT_LENGTH)
      setHqEntries((current) => {
        const next = current.length > 0 ? [...current] : ['']
        if (!next[0].trim() && hqText) next[0] = hqText
        return next
      })
    }
    if (fields.division?.trim()) setDivision(fields.division.trim())
    if (fields.category) {
      setCategory(fields.category)
      setManualRolePosition(false)
      setCustomRolePosition('')
    }
    if (fields.salary?.trim()) setSalary(fields.salary.trim())
    if (fields.experience?.trim()) setExperience(fields.experience.trim())
    if (fields.qualification?.trim()) setQualification(fields.qualification.trim())
    if (fields.ageLimit?.trim()) setAgeLimit(fields.ageLimit.trim())
    if (fields.vacancyCount?.trim()) setVacancyCount(fields.vacancyCount.trim())
    if (fields.description?.trim()) setDescription(fields.description.trim())
  }

  /** Fills only the ticked values, then says how many fields changed. */
  function applyReviewedFields() {
    if (!review) return
    const chosen: VacancyExtraction = {}
    let filled = 0
    for (const { key } of EXTRACTED_FIELDS) {
      if (!review.picked[key]) continue
      const value = review.fields[key]
      if (typeof value !== 'string' || !value.trim()) continue
      ;(chosen as Record<string, string>)[key] = value
      filled += 1
    }
    applyExtractedFields(chosen)
    const chosenExtras = review.extras
      .filter((extra) => extra.checked)
      .map(({ label, value }) => ({ label, value }))
    if (chosenExtras.length > 0) {
      setExtraFields((current) => cleanExtraFields([...current, ...chosenExtras]))
      filled += chosenExtras.length
    }
    setReview(null)
    setExtractNotice(filled > 0
      ? `Filled ${filled} detail${filled === 1 ? '' : 's'} from the pasted text. Check each value before Final Submit.`
      : 'Nothing was filled. Tick at least one value first.')
  }

  async function readSource() {
    setExtractError(null)
    setError(null)
    setExtractNotice(null)
    setReview(null)
    setExtractionQueue([])
    setExtracting(true)
    setExtractStatus('Extracting vacancy details…')
    try {
      const rawText = normalizeVacancyEntryTableText(sourceText.trim())
      if (!rawText) throw new Error('Paste the vacancy text first.')
      setSourceType('whatsapp_text')
      const result = await parseVacancyInput({ type: 'text', content: rawText })
      const usable = result.vacancies.filter((fields) => Object.values(fields).some((value) => typeof value === 'string' && value.trim()))
      if (usable.length === 0) throw new Error('No vacancy fields were confidently detected. Review the source and type the details manually.')
      setExtractionQueue(usable)
      const extracted = usable[0]
      const found = EXTRACTED_FIELDS.filter(({ key }) => typeof extracted[key] === 'string' && String(extracted[key]).trim())
      const extras = extractExtraFields(rawText)
        .filter((extra) => !extraFields.some((current) => current.label.toLowerCase() === extra.label.toLowerCase()))
        .map((extra) => ({ ...extra, checked: true }))
      const picked: Partial<Record<keyof VacancyExtraction, boolean>> = {}
      for (const { key } of found) picked[key] = !draftValue(key).trim()
      setReview({ fields: extracted, picked, extras })
      setExtractNotice(`${result.engine === 'ai' ? 'AI extracted' : 'The fallback reader found'} ${usable.length} vacancy draft${usable.length === 1 ? '' : 's'}. Review and edit each suggestion before publishing.`)
    } catch (cause) {
      setExtractError(cause instanceof Error ? cause.message : 'Could not read the vacancy source.')
    } finally {
      setExtracting(false)
      setExtractStatus('')
    }
  }

  function reviewQueuedVacancy(index: number) {
    const fields = extractionQueue[index]
    if (!fields) return
    const picked: Partial<Record<keyof VacancyExtraction, boolean>> = {}
    for (const { key } of EXTRACTED_FIELDS) {
      const value = fields[key]
      if (typeof value === 'string' && value.trim()) picked[key] = !draftValue(key).trim()
    }
    setReview({ fields, picked, extras: [] })
  }

  function approvePostChoice() {
    if (!duplicatePrompt) return
    setApprovedDuplicateReview(duplicatePrompt.approvalKey)
    setDuplicatePrompt(null)
    setExtractNotice('Status reviewed. Check the fields and use Final Submit only when ready to publish.')
  }

  async function updateExistingDuplicate(id: string) {
    if (!id) return
    const existing = getJobs().find((item) => item.id === id)
    if (!existing) {
      setError('That existing vacancy is no longer in the admin list. Refresh and check the duplicate again.')
      setDuplicatePrompt(null)
      return
    }
    setSaving(true)
    setError(null)
    try {
      const fields = collectCategoryDraftFields()
      await updateJob(id, {
        ...fields,
        managerDesignation,
        rolePosition: manualRolePosition ? customRolePosition.trim() : undefined,
        pinned: existing.pinned,
        sourceType,
        expiresAt: expiryFromNow(expiryDays),
        extraFields: cleanExtraFields(extraFields),
      })
      setDuplicatePrompt(null)
      if (!job) resetDraft()
      onSaved()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The existing vacancy could not be updated.')
      setDuplicatePrompt(null)
    } finally {
      setSaving(false)
    }
  }

  function resetDraft() {
    setTitle(job?.title ?? '')
    setCompany(job?.company ?? '')
    setManager(job?.manager ?? '')
    setManagerDesignation(job?.managerDesignation ?? '')
    setExpiryDays(21)
    setSourceType('manual')
    setExtractionQueue([])
    setUploadTab('text')
    setContact(digitsOnly(job?.contact ?? ''))
    setManagerAltPhone(normalizeIndianMobile(job?.managerAltPhone ?? ''))
    setManagerEmail(job?.managerEmail ?? '')
    setHiringContacts(job?.hiringContacts?.map((contact) => ({ ...contact })) ?? [])
    setLocation(job?.location ?? '')
    const savedHqEntries = parseHeadquarters(job?.hq)
    setHqEntries(savedHqEntries.length > 0 ? savedHqEntries : [''])
    setDivision(job?.division ?? '')
    setCategory(job?.category ?? 'MR')
    setEntryCategory(isVacancyCategory(String(job?.category ?? '')) ? String(job?.category) as VacancyCategory : VACANCY_CATEGORIES[0])
    setEntryValues({ ...(job?.meta ?? {}) })
    setEntryOptionalOpen(false)
    setManualRolePosition(Boolean(job?.rolePosition))
    setCustomRolePosition(job?.rolePosition ?? '')
    setSalary(job?.salary ?? '')
    setExperience(job?.experience ?? '')
    setQualification(job?.qualification ?? '')
    setAgeLimit(job?.ageLimit ?? '')
    setVacancyCount(job?.vacancyCount ?? '')
    setDescription(job?.description ?? '')
    setExtraFields(start?.extraFields ?? [])
    setPinned(job?.pinned ?? false)
    setError(null)
    setContactError(null)
    setAltPhoneError(null)
    setSourceText('')
    setExtracting(false)
    setExtractStatus('')
    setExtractError(null)
    setExtractNotice(null)
    setReview(null)
    setDuplicatePrompt(null)
    setApprovedDuplicateReview(null)
  }

  function discardDraft() {
    resetDraft()
    onClose()
  }

  async function save() {
    const requiredErrors: Record<string, string> = {}
    for (const field of [...UNIVERSAL_REQUIRED, ...entryConfig.required]) {
      const value = entryFieldValue(field.key).trim()
      if (!value) requiredErrors[field.key] = `Enter ${field.label.toLowerCase()}.`
      if (field.key === 'phone' && value && mobileNumberProblem(value)) requiredErrors.phone = 'Enter a valid phone number.'
    }
    for (const field of [...UNIVERSAL_OPTIONAL, ...entryOptionalFields]) {
      const value = entryFieldValue(field.key).trim()
      if (field.kind === 'email' && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) requiredErrors[field.key] = 'Enter a valid email address.'
    }
    setFieldErrors(requiredErrors)
    if (Object.keys(requiredErrors).length) {
      setError('Please correct the highlighted vacancy fields.')
      return
    }
    if (manualRolePosition) {
      const confidentialPosition = findConfidentialContact(customRolePosition.trim())
      if (confidentialPosition) {
        setError('Role/Position cannot contain contact details.')
        return
      }
    }
    // Each mobile number is checked on its own and reported inside its own box.
    const contactProblem = mobileNumberProblem(contact)
    const altPhoneProblem = mobileNumberProblem(managerAltPhone, { optional: true })
    setContactError(contactProblem)
    setAltPhoneError(altPhoneProblem)
    const extraContactProblem = hiringContacts.find((entry) => (entry.name.trim() || entry.designation?.trim() || entry.phone.trim()) && (!entry.name.trim() || !entry.designation?.trim() || mobileNumberProblem(entry.phone) || !/^[6-9]\d{9}$/.test(normalizeIndianMobile(entry.phone)) || (entry.email?.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(entry.email.trim()))))
    if (contactProblem || altPhoneProblem || extraContactProblem) {
      // Inline mobile errors remain with their fields; incomplete named contacts get a form-level explanation.
      if (extraContactProblem) setError('Each added contact needs a name, hiring person type, and valid mobile number; entered emails must be valid.')
      else setError(null)
      return
    }
    // Same rule the database enforces: the description is public, so it must
    // not carry contact details. Catching it here gives an immediate message.
    const confidential = findConfidentialContact(description)
    if (confidential) {
      setError(confidential)
      return
    }
    setSaving(true)
    setError(null)
    try {
      const fields = collectCategoryDraftFields()
      const duplicateResult = await checkVacancyDuplicates(fields, job?.id)
      const approvalKey = vacancyDuplicateApprovalKey(fields, duplicateResult)
      if (approvalKey !== approvedDuplicateReview) {
        setDuplicatePrompt({ result: duplicateResult, approvalKey })
        return
      }
      const savedFields = {
        ...fields,
        managerDesignation,
        rolePosition: manualRolePosition ? customRolePosition.trim() : undefined,
      }
      if (job) {
        await updateJob(job.id, {
          ...savedFields, pinned, sourceType,
          expiresAt: expiryFromNow(expiryDays),
          extraFields: cleanExtraFields(extraFields),
        })
      } else {
        await addJob({
          ...savedFields, pinned, sourceType,
          expiresAt: expiryFromNow(expiryDays),
          extraFields: cleanExtraFields(extraFields),
        })
      }
      if (!job) resetDraft()
      onSaved()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save vacancy.')
    } finally { setSaving(false) }
  }

  return (
    <>
      <Modal open={open} onClose={onClose} title={job ? 'Edit vacancy' : 'Post vacancy'} wide={!job}>
      <div className="space-y-3">
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3">
          <div><Label htmlFor="admin-vacancy-category">Category<RequiredMark /></Label><Select id="admin-vacancy-category" value={entryCategory} onChange={(event) => { const next = event.target.value; if (isVacancyCategory(next)) { setEntryCategory(next); setFieldErrors({}); setError(null) } }}>{VACANCY_CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}</Select></div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{UNIVERSAL_REQUIRED.map((field) => renderEntryField(field, true))}{UNIVERSAL_OPTIONAL.map((field) => <div key={field.key} className="sm:col-span-2">{renderEntryField(field, false)}</div>)}{entryConfig.required.map((field) => renderEntryField(field, true))}</div>
          <details open={entryOptionalOpen} onToggle={(event) => setEntryOptionalOpen(event.currentTarget.open)} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <summary className="cursor-pointer font-bold text-slate-800">Add More Details (Optional)</summary>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">{entryOptionalFields.map((field) => renderEntryField(field, false))}</div>
          </details>
        </section>
        {!job && (
          <section className="rounded-2xl border border-brand-200 bg-gradient-to-br from-brand-50 to-indigo-50 p-3 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="font-bold text-slate-900">✨ Vacancy upload</div>
                <details className="mt-1.5 text-xs text-slate-600">
                  <summary className="cursor-pointer font-semibold text-brand-800">Vacancy upload guidance</summary>
                  <p className="mt-1 leading-snug">Paste vacancy notice text or upload a completed CSV, then review suggested values. Extracted fields are suggestions: edit and select what to apply. CSV rows are checked for required fields and duplicates before publishing.</p>
                </details>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-white p-1 ring-1 ring-slate-200">
              {([
                ['text', 'Paste WhatsApp Text'], ['csv', 'Bulk CSV'],
              ] as const).map(([tab, label]) => (
                <button key={tab} type="button" onClick={() => { setUploadTab(tab); setExtractError(null) }}
                  className={`rounded-lg px-2 py-2 text-xs font-bold ${uploadTab === tab ? 'bg-brand-700 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'}`}>
                  {label}
                </button>
              ))}
            </div>
            {uploadTab === 'text' && (
              <>
                <Textarea rows={5} maxLength={20000} value={sourceText}
                  onChange={(event) => { setSourceText(event.target.value); setExtractError(null); setSourceType('whatsapp_text') }}
                  placeholder="Paste the WhatsApp vacancy message here…" aria-label="Paste WhatsApp vacancy text" disabled={extracting} />
                <a href={`${import.meta.env.BASE_URL}templates/medrep_vacancy_template.txt`} download="medrep_vacancy_template.txt"
                  onClick={(event) => downloadTemplateInAndroid(event, 'templates/medrep_vacancy_template.txt', 'medrep_vacancy_template.txt', 'text/plain')}
                  className="inline-flex rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-brand-800 ring-1 ring-brand-200">Download text template</a>
              </>
            )}
            {uploadTab === 'csv' && (
              <BulkVacancyUpload onComplete={async () => { onSaved() }} />
            )}
            {uploadTab !== 'csv' && (
              <Button type="button" className="w-full" variant="secondary" onClick={() => { void readSource() }} disabled={extracting}>
                {extracting ? 'Extracting…' : '✨ Extract vacancy fields'}
              </Button>
            )}
            {extracting && <div role="status" className="text-xs font-semibold text-brand-800">{extractStatus || 'Extracting vacancy details…'}</div>}
            {extractError && <p role="alert" className="text-xs font-bold text-red-700">{extractError}</p>}
            {extractNotice && <p role="status" className="text-xs font-semibold text-emerald-800">{extractNotice}</p>}
            {extractionQueue.length > 1 && (
              <div className="space-y-1 rounded-xl bg-indigo-50 p-2 ring-1 ring-indigo-200">
                <div className="text-xs font-bold text-indigo-950">Draft queue ({extractionQueue.length} vacancies detected)</div>
                <div className="flex flex-wrap gap-1.5">
                  {extractionQueue.map((draft, index) => (
                    <button key={index} type="button" onClick={() => reviewQueuedVacancy(index)} className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-indigo-800 ring-1 ring-indigo-200">
                      Review {index + 1}{draft.title ? ` · ${draft.title}` : ''}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {review && (
              <div className="space-y-2 rounded-xl bg-white p-3 ring-1 ring-slate-200">
                <div className="text-sm font-bold text-slate-900">Choose what to fill</div>
                <details className="text-xs text-slate-600">
                  <summary className="cursor-pointer font-semibold text-brand-800">Read more</summary>
                  <p className="mt-1">
                    Values are editable — correct anything the pasted text was read wrongly. Only the ticked ones are written
                    into the form. Fields you have already typed start unticked, and HQ text fills the first HQ box without
                    adding new ones.
                  </p>
                </details>
                <div className="space-y-2">
                  {EXTRACTED_FIELDS.map(({ key, label }) => {
                    const value = review.fields[key]
                    if (typeof value !== 'string' || !value.trim()) return null
                    const checked = review.picked[key] === true
                    const typed = draftValue(key).trim().length > 0
                    const long = key === 'description'
                    return (
                      <div key={key} className={`rounded-lg p-2 ring-1 ${checked ? 'bg-slate-50 ring-slate-200' : 'bg-white ring-slate-100'}`}>
                        <label className="flex items-start gap-2">
                          <input
                            type="checkbox"
                            className="mt-1"
                            checked={checked}
                            onChange={(event) => setReview((current) => current
                              ? { ...current, picked: { ...current.picked, [key]: event.target.checked } }
                              : current)}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="text-xs font-bold text-slate-800">{label}</span>
                            {typed && <span className="ml-1 text-[11px] font-semibold text-amber-700">· replaces what you typed</span>}
                          </span>
                        </label>
                        {long
                          ? <Textarea
                              aria-label={`${label} found in the pasted text`}
                              rows={3}
                              className="mt-1.5 w-full text-xs"
                              value={value}
                              onChange={(event) => setReview((current) => current
                                ? { ...current, fields: { ...current.fields, [key]: event.target.value } }
                                : current)}
                            />
                          : <Input
                              aria-label={`${label} found in the pasted text`}
                              className="mt-1.5 w-full text-xs"
                              value={value}
                              onChange={(event) => setReview((current) => current
                                ? { ...current, fields: { ...current.fields, [key]: event.target.value } }
                                : current)}
                            />}
                      </div>
                    )
                  })}

                  {review.extras.length > 0 && (
                    <div className="space-y-2 rounded-lg bg-amber-50/60 p-2 ring-1 ring-amber-200">
                      <div className="text-xs font-bold text-amber-950">
                        Extra details — new fields for this vacancy
                      </div>
                      <details className="text-[11px] font-medium text-amber-900">
                        <summary className="cursor-pointer font-bold">Read more</summary>
                        <p className="mt-1">
                          These lines had no field of their own. Ticked ones are added to the vacancy as their own fields,
                          and everyone can read them. Phone numbers and emails are never accepted here.
                        </p>
                      </details>
                      {review.extras.map((extra, index) => {
                        const problem = extraFieldProblem(extra.label, extra.value)
                        return (
                          <div key={`${extra.label}-${index}`} className="rounded-lg bg-white p-2 ring-1 ring-amber-200">
                            <div className="flex items-start gap-2">
                              <input
                                type="checkbox"
                                className="mt-1"
                                checked={extra.checked}
                                onChange={(event) => setReview((current) => current
                                  ? { ...current, extras: current.extras.map((item, itemIndex) => itemIndex === index ? { ...item, checked: event.target.checked } : item) }
                                  : current)}
                              />
                              <div className="min-w-0 flex-1 space-y-1">
                                <Input
                                  aria-label="Field name"
                                  className="w-full text-xs font-bold"
                                  value={extra.label}
                                  onChange={(event) => setReview((current) => current
                                    ? { ...current, extras: current.extras.map((item, itemIndex) => itemIndex === index ? { ...item, label: event.target.value } : item) }
                                    : current)}
                                />
                                <Input
                                  aria-label={`${extra.label || 'Field'} value`}
                                  className="w-full text-xs"
                                  value={extra.value}
                                  onChange={(event) => setReview((current) => current
                                    ? { ...current, extras: current.extras.map((item, itemIndex) => itemIndex === index ? { ...item, value: event.target.value } : item) }
                                    : current)}
                                />
                                {extra.checked && problem && <div className="text-[11px] font-semibold text-red-700">{problem}</div>}
                              </div>
                              <button
                                type="button"
                                aria-label="Remove this field"
                                className="mt-1 text-xs font-bold text-slate-500 hover:text-red-700"
                                onClick={() => setReview((current) => current
                                  ? { ...current, extras: current.extras.filter((_, itemIndex) => itemIndex !== index) }
                                  : current)}
                              >
                                ✕
                              </button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button type="button" variant="secondary" className="flex-1" onClick={() => setReview(null)}>
                    Discard
                  </Button>
                  <Button
                    type="button"
                    className="flex-1"
                    onClick={applyReviewedFields}
                    disabled={!EXTRACTED_FIELDS.some(({ key }) => review.picked[key] === true)
                      && !review.extras.some((extra) => extra.checked)}
                  >
                    Fill selected values
                  </Button>
                </div>
              </div>
            )}
          </section>
        )}
        <div className="hidden grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(280px,0.8fr)]">
          <div className="space-y-3">
        <div>
          <Label>Title<RequiredMark /></Label>
          <Input className={fieldErrors.title ? '!border-red-500 !bg-red-50' : ''} aria-invalid={Boolean(fieldErrors.title)} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Medical Representative" />
          <FieldWarning message={fieldErrors.title} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <Label>Company<RequiredMark /></Label>
            <Input className={fieldErrors.company ? '!border-red-500 !bg-red-50' : ''} aria-invalid={Boolean(fieldErrors.company)} value={company} onChange={(e) => setCompany(e.target.value)} />
            <FieldWarning message={fieldErrors.company} />
          </div>
          <div className="sm:col-span-2 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-center justify-between gap-2">
              <Label>HQ / Head office<RequiredMark /></Label>
              <Button type="button" variant="secondary" onClick={addHq}>+ Add HQ</Button>
            </div>
            {hqEntries.map((entry, index) => <div key={index} className="flex items-center gap-2">
              <Input className={fieldErrors.hq ? '!border-red-500 !bg-red-50' : ''} value={entry} onChange={(event) => updateHq(index, event.target.value)} placeholder={index === 0 ? 'Enter HQ' : `HQ ${index + 1}`} aria-label={`HQ entry ${index + 1}`} aria-required={index === 0} maxLength={MAX_HQ_TEXT_LENGTH} aria-invalid={Boolean(fieldErrors.hq)} />
              {index > 0 && <Button type="button" variant="ghost" className="shrink-0 px-3" onClick={() => removeHq(index)} aria-label={`Remove HQ ${index + 1}`}>Remove</Button>}
            </div>)}
            <p className="text-xs text-slate-500">Add each HQ in its own box. At least one is required.</p>
            <FieldWarning message={fieldErrors.hq} />
          </div>
          <div>
            <Label>Division<RequiredMark /></Label>
            <Input className={fieldErrors.division ? '!border-red-500 !bg-red-50' : ''} aria-invalid={Boolean(fieldErrors.division)} value={division} onChange={(e) => setDivision(e.target.value)} placeholder="e.g. Cardiology" />
            <FieldWarning message={fieldErrors.division} />
          </div>
          <div>
            <Label>Role/Position<RequiredMark /></Label>
            <Select
              className={fieldErrors.role ? '!border-red-500 !bg-red-50' : ''}
              aria-invalid={Boolean(fieldErrors.role)}
              value={manualRolePosition ? '__manual_role_position__' : category}
              onChange={(event) => {
                if (event.target.value === '__manual_role_position__') {
                  setManualRolePosition(true)
                  setCategory('Field')
                } else {
                  setManualRolePosition(false)
                  setCustomRolePosition('')
                  setCategory(event.target.value as Exclude<Job['category'], 'All'>)
                }
              }}
            >
              {CATEGORIES.filter((c) => c !== 'All' && c !== 'Field').map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
              <option value="__manual_role_position__">Other</option>
            </Select>
            {manualRolePosition && (
              <div className="mt-2">
                <Label>Enter Role/Position</Label>
                <Input
                  className={fieldErrors.role ? '!border-red-500 !bg-red-50' : ''}
                  aria-invalid={Boolean(fieldErrors.role)}
                  value={customRolePosition}
                  onChange={(event) => setCustomRolePosition(event.target.value)}
                  maxLength={80}
                  placeholder="e.g. Key Account Manager"
                  aria-label="Enter custom Role/Position"
                />
                <p className="mt-1 text-xs text-slate-500">2–80 characters · contact details are not allowed.</p>
                <FieldWarning message={fieldErrors.role} />
              </div>
            )}
          </div>
          <div>
            <Label>Hiring contact name<RequiredMark /></Label>
            <Input className={fieldErrors.manager ? '!border-red-500 !bg-red-50' : ''} aria-invalid={Boolean(fieldErrors.manager)} value={manager} onChange={(e) => setManager(e.target.value)} />
            <FieldWarning message={fieldErrors.manager} />
          </div>
          <div>
            <Label>Hiring person type<RequiredMark /></Label>
            <Select className={fieldErrors.designation ? '!border-red-500 !bg-red-50' : ''} aria-invalid={Boolean(fieldErrors.designation)} value={designationSelection} onChange={(e) => setManagerDesignation(e.target.value)}>
              <option value="">Select type</option>{HIRING_DESIGNATIONS.map((item) => <option key={item} value={item}>{item}</option>)}
            </Select>
            <FieldWarning message={fieldErrors.designation} />
          </div>
          <div>
            <Label>Hiring contact mobile<RequiredMark /></Label>
            <Input
              type="tel"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="tel"
              value={contact}
              onChange={(e) => changeMobile(e.target.value, setContact, setContactError)}
              placeholder="10-digit mobile number"
              aria-invalid={contactError ? true : undefined}
              aria-describedby={contactError ? 'vacancy-contact-error' : undefined}
              /* Inline style: the shared Input's own border/text classes must lose here. */
              style={contactError ? { borderColor: '#dc2626', color: '#b91c1c', backgroundColor: '#fef2f2' } : undefined}
            />
            {(contactError || fieldErrors.contact) && (
              <p id="vacancy-contact-error" role="alert" className="mt-1.5 text-sm font-bold text-red-700">⚠ {contactError || fieldErrors.contact}</p>
            )}
          </div>
          <div>
            <Label>Manager alternate number</Label>
            <div className="flex items-stretch">
              <span
                aria-hidden
                className="inline-flex items-center px-2.5 rounded-l-xl border border-r-0 border-slate-200 bg-slate-100 text-slate-700 font-extrabold"
                style={altPhoneError ? { borderColor: '#dc2626', color: '#b91c1c' } : undefined}
              >
                +91
              </span>
              <Input
                type="tel"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="tel"
                value={managerAltPhone}
                onChange={(e) => changeMobile(e.target.value, setManagerAltPhone, setAltPhoneError, true)}
                placeholder="Optional · 10-digit mobile number"
                className="rounded-l-none"
                aria-invalid={altPhoneError ? true : undefined}
                aria-describedby={altPhoneError ? 'vacancy-alt-phone-error' : undefined}
                /* Inline style: the shared Input's own border/text classes must lose here. */
                style={altPhoneError ? { borderColor: '#dc2626', color: '#b91c1c', backgroundColor: '#fef2f2' } : undefined}
              />
            </div>
            {altPhoneError && (
              <p id="vacancy-alt-phone-error" role="alert" className="mt-1.5 text-sm font-bold text-red-700">{altPhoneError}</p>
            )}
          </div>
          <div>
            <Label>Hiring contact email</Label>
            <Input type="email" className={fieldErrors.email ? '!border-red-500 !bg-red-50' : ''} aria-invalid={Boolean(fieldErrors.email)} value={managerEmail} onChange={(e) => setManagerEmail(e.target.value)} placeholder="hr@company.com" />
            <FieldWarning message={fieldErrors.email} />
          </div>
          <div className="sm:col-span-2 rounded-2xl border border-slate-200 bg-slate-50 p-3 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div><Label>Additional hiring contacts</Label><p className="text-xs text-slate-600">Each added contact needs a name, type and mobile number.</p></div>
              <Button type="button" variant="secondary" onClick={() => setHiringContacts((current) => current.length < 10 ? [...current, { name: '', phone: '' }] : current)} disabled={hiringContacts.length >= 10}>+ Add contact</Button>
            </div>
            {hiringContacts.map((entry, index) => <div key={index} className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl bg-white p-3 ring-1 ring-slate-200">
              <Input value={entry.name} onChange={(e) => setHiringContacts((all) => all.map((item, i) => i === index ? { ...item, name: e.target.value } : item))} placeholder={`Contact ${index + 2} name`} aria-label={`Additional contact ${index + 1} name`} />
              <Select value={entry.designation ?? ''} onChange={(e) => setHiringContacts((all) => all.map((item, i) => i === index ? { ...item, designation: e.target.value } : item))} aria-label={`Additional contact ${index + 1} hiring person type`}><option value="">Hiring person type *</option>{HIRING_DESIGNATIONS.map((value) => <option key={value} value={value}>{value}</option>)}</Select>
              <Input type="tel" inputMode="numeric" value={entry.phone} onChange={(e) => setHiringContacts((all) => all.map((item, i) => i === index ? { ...item, phone: digitsOnly(e.target.value).slice(0, MOBILE_MAX_DIGITS) } : item))} placeholder="Mobile number" aria-label={`Additional contact ${index + 1} mobile number`} />
              <div className="flex gap-2"><Input type="email" value={entry.email ?? ''} onChange={(e) => setHiringContacts((all) => all.map((item, i) => i === index ? { ...item, email: e.target.value } : item))} placeholder="Email" aria-label={`Additional contact ${index + 1} email`} /><Button type="button" variant="ghost" onClick={() => setHiringContacts((all) => all.filter((_, i) => i !== index))} aria-label={`Remove additional contact ${index + 1}`}>Remove</Button></div>
            </div>)}
          </div>
          <div>
            <Label>City<RequiredMark /></Label>
            <Input className={fieldErrors.location ? '!border-red-500 !bg-red-50' : ''} aria-invalid={Boolean(fieldErrors.location)} value={location} onChange={(e) => setLocation(e.target.value)} />
            <FieldWarning message={fieldErrors.location} />
          </div>
          <div>
            <Label>Salary<RequiredMark /></Label>
            <Input className={fieldErrors.salary ? '!border-red-500 !bg-red-50' : ''} aria-invalid={Boolean(fieldErrors.salary)} value={salary} onChange={(e) => setSalary(e.target.value)} placeholder="₹2-3 LPA" />
            <FieldWarning message={fieldErrors.salary} />
          </div>
          <div>
            <Label>Experience<RequiredMark /></Label>
            <Input className={fieldErrors.experience ? '!border-red-500 !bg-red-50' : ''} aria-invalid={Boolean(fieldErrors.experience)} value={experience} onChange={(e) => setExperience(e.target.value)} placeholder="0-2 years" />
            <FieldWarning message={fieldErrors.experience} />
          </div>
          <div>
            <Label>Qualification<RequiredMark /></Label>
            <Input className={fieldErrors.qualification ? '!border-red-500 !bg-red-50' : ''} aria-invalid={Boolean(fieldErrors.qualification)} value={qualification} onChange={(e) => setQualification(e.target.value)} placeholder="e.g. Any degree / B.Pharm" />
            <FieldWarning message={fieldErrors.qualification} />
          </div>
          <div>
            <Label>Age limit<RequiredMark /></Label>
            <Input className={fieldErrors.ageLimit ? '!border-red-500 !bg-red-50' : ''} aria-invalid={Boolean(fieldErrors.ageLimit)} value={ageLimit} onChange={(e) => setAgeLimit(e.target.value)} placeholder="e.g. Below 25 years" />
            <FieldWarning message={fieldErrors.ageLimit} />
          </div>
          <div>
            <Label>Number of vacancies<RequiredMark /></Label>
            <Input className={fieldErrors.vacancyCount ? '!border-red-500 !bg-red-50' : ''} aria-invalid={Boolean(fieldErrors.vacancyCount)} value={vacancyCount} onChange={(e) => setVacancyCount(e.target.value)} placeholder="e.g. 1 position" />
            <FieldWarning message={fieldErrors.vacancyCount} />
          </div>
          <div className="flex items-center gap-2 self-end pb-1">
              <input type="checkbox" id="pinned" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
              <label htmlFor="pinned" className="text-sm font-semibold text-slate-700">Pin to Priority</label>
            </div>
        </div>
        <div className="rounded-xl ring-1 ring-amber-200 bg-amber-50/40 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <Label>Job description — one point per line<RequiredMark /></Label>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                className="px-3 py-1.5 text-xs"
                disabled={!title.trim() || !location.trim()}
                onClick={() => setDescription(generateVacancyDescriptionDraft({
                  title,
                  rolePosition: manualRolePosition ? customRolePosition : category,
                  category,
                  location,
                  hq: serializeHeadquarters(hqEntries),
                  division,
                  experience,
                  qualification,
                  salary,
                  vacancyCount,
                }))}
              >
                ✨ Generate draft
              </Button>
              <Badge color="amber">PUBLIC · shown to every user</Badge>
            </div>
          </div>
          <p className="text-xs text-slate-600">Builds an editable draft from entered vacancy details using a built-in prompt. Review it before saving; no external AI service is called.</p>
          <p className="text-xs font-medium text-amber-900">
            Free users read this description before subscribing, so it must not contain confidential contact details.
            Phone numbers and email addresses are rejected here and by the database — use the Manager, Contact,
            Manager alternate number and Manager email fields above instead.
          </p>
          <Textarea
            rows={6}
            className={fieldErrors.description ? '!border-red-500 !bg-red-50' : ''}
            aria-invalid={Boolean(fieldErrors.description)}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={'Field sales in the assigned territory\nDoctor and chemist calls as per the tour plan\nGraduate with 0-3 years of pharma experience'}
          />
          <FieldWarning message={fieldErrors.description} />
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              type="button"
              variant="secondary"
              className="px-3 py-1.5 text-xs"
              onClick={() => setDescription((current) => (current.trim() ? `${current.replace(/\n+$/, '')}\n` : ''))}
            >
              + Add a point
            </Button>
            <span className="text-[11px] text-slate-600">
              {descriptionPoints(description).length} point{descriptionPoints(description).length === 1 ? '' : 's'} · each line becomes a • bullet
            </span>
          </div>
          {descriptionPoints(description).length > 0 && (
            <div className="rounded-lg bg-white ring-1 ring-slate-200 p-2.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">How users will see it</div>
              <ul className="space-y-1">
                {descriptionPoints(description).map((point, index) => (
                  <li key={index} className="flex items-start gap-1.5 text-xs text-slate-800 leading-snug">
                    <span aria-hidden className="text-brand-600 font-extrabold shrink-0">•</span>
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-bold text-slate-900">Extra details</div>
                <div className="text-xs text-slate-600">
                  Any field this form does not have — “Territory”, “Joining date”, “Two-wheeler”. Each becomes its own
                  line on the vacancy and is public. {extraFields.length}/{EXTRA_FIELD_LIMIT} used.
                </div>
              </div>
              <Button
                type="button"
                variant="secondary"
                className="px-3 py-1.5 text-xs"
                disabled={extraFields.length >= EXTRA_FIELD_LIMIT}
                onClick={() => setExtraFields((current) => [...current, { label: '', value: '' }])}
              >
                ＋ Add field
              </Button>
            </div>
            {extraFields.length > 0 && (
              <div className="mt-2 space-y-2">
                {extraFields.map((field, index) => {
                  const problem = extraFieldProblem(field.label, field.value)
                  const complete = field.label.trim().length > 0 || field.value.trim().length > 0
                  return (
                    <div key={index} className="rounded-lg bg-white p-2 ring-1 ring-slate-200">
                      <div className="flex items-start gap-2">
                        <div className="grid min-w-0 flex-1 grid-cols-1 gap-1.5 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
                          <Input
                            aria-label={`Extra field ${index + 1} name`}
                            className="w-full text-xs font-bold"
                            placeholder="Field name"
                            value={field.label}
                            maxLength={40}
                            onChange={(event) => setExtraFields((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, label: event.target.value } : item))}
                          />
                          <Input
                            aria-label={`Extra field ${index + 1} value`}
                            className="w-full text-xs"
                            placeholder="Value"
                            value={field.value}
                            maxLength={200}
                            onChange={(event) => setExtraFields((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, value: event.target.value } : item))}
                          />
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          className="shrink-0 px-2.5 py-1.5 text-xs"
                          aria-label={`Remove ${field.label || 'this field'}`}
                          onClick={() => setExtraFields((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                        >
                          ✕
                        </Button>
                      </div>
                      {complete && problem && <div className="mt-1 text-[11px] font-semibold text-red-700">{problem}</div>}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        <p className="text-sm font-medium text-slate-700">
          <span className="font-bold">Public to every signed-in user:</span> title, role/position, city, salary, experience,
          qualification, age limit, number of vacancies, posted date, HQ entries, division, the description above, and
          every extra detail added here.
          <span className="font-bold"> Locked until an active subscription:</span> company name, manager name, manager
          email, contact number (ABM/ASM), and the optional +91 manager alternate number. Free users see blurred
          placeholders only — those values are never sent to them.
        </p>
          </div>
          {!job && (
            <aside className="space-y-3 lg:sticky lg:top-2 lg:self-start">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="text-sm font-bold text-slate-900">Mobile listing preview</div>
                  <div className="flex rounded-lg bg-white p-1 ring-1 ring-slate-200">
                    {(['free', 'pro'] as const).map((modeOption) => <button key={modeOption} type="button" onClick={() => setPreviewMode(modeOption)} className={`rounded-md px-2 py-1 text-[11px] font-bold capitalize ${previewMode === modeOption ? 'bg-brand-700 text-white' : 'text-slate-600'}`}>{modeOption}</button>)}
                  </div>
                </div>
                <div className="mx-auto max-w-sm rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
                  <div className="flex items-start justify-between gap-2"><div className="min-w-0"><div className="truncate text-sm font-extrabold text-slate-900">{title || 'Medical Representative'}</div><div className="mt-0.5 truncate text-xs font-semibold text-slate-600">{previewMode === 'pro' ? (company || 'Company name') : '🔒 Company name'}</div></div><span className="shrink-0 rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-800">{previewMode === 'pro' ? 'PRO' : 'FREE'}</span></div>
                  <div className="mt-2 space-y-1 text-xs text-slate-600"><div>{location || 'City'} · {manualRolePosition ? (customRolePosition || 'Role') : category}</div><div>{salary || 'Salary'} · {experience || 'Experience'}</div><div className="line-clamp-3 whitespace-pre-line text-slate-700">{description || 'Vacancy details and requirements will appear here.'}</div></div>
                  <div className="mt-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500">{previewMode === 'pro' ? `${manager || 'Contact name'} · ${contact || 'Contact number'}` : '🔒 Contact details available with Pro'}</div>
                </div>
              </div>
              <div className="rounded-2xl border border-brand-100 bg-brand-50/60 p-3 space-y-2">
                <div><Label htmlFor="vacancy-expiry">Listing expiry</Label><Select id="vacancy-expiry" value={expiryDays} onChange={(event) => setExpiryDays(Number(event.target.value))}><option value={15}>15 days</option><option value={21}>21 days</option><option value={30}>30 days</option></Select></div>
                <div><Label htmlFor="vacancy-source">Vacancy source</Label><Select id="vacancy-source" value={sourceType === 'flyer_image' || sourceType === 'document_upload' ? 'manual' : sourceType} onChange={(event) => setSourceType(event.target.value as NonNullable<Job['sourceType']>)}><option value="manual">Manual entry</option><option value="whatsapp_text">WhatsApp text</option><option value="csv_bulk">CSV upload</option></Select></div>
                <p className="text-[11px] leading-snug text-slate-600">Expiry is calculated from today when published. You can repost expired vacancies for 21 days from vacancy management.</p>
              </div>
            </aside>
          )}
        </div>
        {error && <p role="alert" className="text-sm font-bold text-red-800">{error}</p>}
        <Button className="w-full" onClick={() => { void save() }} disabled={saving || extracting}>{saving ? 'Checking and saving…' : job ? 'Save changes' : 'Final Submit'}</Button>
      </div>
      </Modal>
      <Modal open={Boolean(duplicatePrompt)} onClose={discardDraft} title="Review duplicate status">
        {duplicatePrompt && (
          <div className="space-y-4">
            <div className={`rounded-xl p-3 ring-1 ${duplicatePrompt.result.status === 'exact' ? 'bg-red-50 ring-red-200' : duplicatePrompt.result.status === 'possible' || duplicatePrompt.result.status === 'incomplete' ? 'bg-amber-50 ring-amber-200' : 'bg-emerald-50 ring-emerald-200'}`}>
              <div className="font-bold text-slate-900">
                {duplicatePrompt.result.status === 'exact' && 'An exact active vacancy already exists.'}
                {duplicatePrompt.result.status === 'possible' && 'A possible active duplicate was found.'}
                {duplicatePrompt.result.status === 'none' && 'No exact active duplicate was found.'}
                {duplicatePrompt.result.status === 'incomplete' && 'The duplicate check needs more vacancy details.'}
              </div>
              <p className="text-xs text-slate-700 mt-1">
                {duplicatePrompt.result.status === 'exact' && 'Review the existing listing below. Post explicitly to continue, or choose Don’t Post to discard this draft.'}
                {duplicatePrompt.result.status === 'possible' && 'The employer, role, city and matching details overlap. Check whether this is the same active opening.'}
                {duplicatePrompt.result.status === 'none' && 'You may continue to review the form. Nothing has been published yet.'}
                {duplicatePrompt.result.status === 'incomplete' && `Complete title, company, city and Role/Position; ${job ? 'Save changes' : 'Final Submit'} will check again before saving.`}
              </p>
            </div>
            {duplicatePrompt.result.matches.length > 0 && (
              <div className="space-y-2">
                {duplicatePrompt.result.matches.map((match) => (
                  <div key={match.id} className="rounded-xl border border-slate-200 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-bold text-sm text-slate-900">{match.title}</div>
                      <Badge color={match.matchType === 'exact' ? 'red' : 'amber'}>{match.matchType === 'exact' ? 'Exact match' : 'Possible match'}</Badge>
                    </div>
                    <div className="text-sm text-slate-700 mt-1">{match.company} · {match.location}</div>
                    <div className="text-xs text-slate-600 mt-1">
                      {[match.category, match.division, match.hq, match.qualification, match.ageLimit, match.vacancyCount, match.experience, match.salary].filter(Boolean).join(' · ')}
                    </div>
                    <Button type="button" variant="secondary" className="mt-2 px-3 py-1.5 text-xs" disabled={saving} onClick={() => { void updateExistingDuplicate(match.id) }}>Update this existing vacancy</Button>
                  </div>
                ))}
              </div>
            )}
            <p className="text-xs text-slate-600">This review does not save anything. Choosing <span className="font-bold">Post</span> only approves continuing; review the editable form and press <span className="font-bold">{job ? 'Save changes' : 'Final Submit'}</span> to publish.</p>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" className="flex-1" onClick={discardDraft}>
                Don’t Post
              </Button>
              <Button type="button" className="flex-1" onClick={approvePostChoice}>
                Post
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  )
}
