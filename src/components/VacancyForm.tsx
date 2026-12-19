import { useState } from 'react'
import { Badge, Button, Input, Label, Modal, Select, Textarea } from './ui'
import { addJob, CATEGORIES, descriptionPoints, getJobs, updateJob, type Job } from '../data/jobs'
import { cleanExtraFields, extraFieldProblem, EXTRA_FIELD_LIMIT, type ExtraField } from '../data/extraFields'
import { findConfidentialContact, generateVacancyDescriptionDraft } from '../data/jobDescription'
import { digitsOnly, hasNonPhoneCharacters, mobileNumberProblem, MOBILE_DIGITS, MOBILE_MAX_DIGITS, MAX_HQ_TEXT_LENGTH, isPharmaSalesCategory, normalizeIndianMobile, parseHeadquarters, requiredHeadquartersProblem, serializeHeadquarters } from '../data/vacancyRules'
import { teamPostVacancy } from '../data/vacancyTeam'
import { extractExtraFields, normalizeVacancyEntryTableText, type VacancyExtraction } from '../data/vacancyExtraction'
import { checkVacancyDuplicates, vacancyDuplicateApprovalKey, type VacancyDuplicateCheck, type VacancyDuplicateFields } from '../data/vacancyDuplicates'
import { deleteVacancyPoster, uploadVacancyPoster } from '../data/vacancyPoster'
import { downloadTemplateInAndroid } from '../data/nativeDownloads'
import { fileToBase64, parseVacancyInput } from '../data/vacancyParse'
import { BulkVacancyUpload } from './BulkVacancyUpload'

/**
 * The vacancy form, shared by the administrator (post, edit, pin) and the
 * vacancy team (post only). The database checks the same rules either way.
 */

/**
 * What the pasted-text reader may find, in form order. Auto-fill never writes
 * these on its own: the admin ticks the values that belong in this vacancy.
 */
function expiryFromNow(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString()
}

const EXTRACTED_FIELDS: { key: keyof VacancyExtraction; label: string }[] = [
  { key: 'title', label: 'Title' },
  { key: 'company', label: 'Company' },
  { key: 'category', label: 'Role/Position' },
  { key: 'manager', label: 'Contact name' },
  { key: 'managerDesignation', label: 'Contact designation' },
  { key: 'contact', label: 'Contact number' },
  { key: 'managerAltPhone', label: 'Alternate number' },
  { key: 'managerEmail', label: 'Manager email' },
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
export function VacancyForm({ job, seed, open, onClose, onSaved, mode = 'admin' }: {
  job: Job | null
  seed?: Partial<Job>
  open: boolean
  onClose: () => void
  onSaved: () => void
  mode?: 'admin' | 'team'
}) {
  // A saved vacancy wins over a seed; both are read-only starting values.
  const start = job ?? seed ?? null
  const [title, setTitle] = useState(start?.title ?? '')
  const [company, setCompany] = useState(start?.company ?? '')
  const [manager, setManager] = useState(start?.manager ?? '')
  const [managerDesignation, setManagerDesignation] = useState(start?.managerDesignation ?? '')
  const [expiryDays, setExpiryDays] = useState(21)
  const [sourceType, setSourceType] = useState<NonNullable<Job['sourceType']>>(start?.sourceType ?? 'manual')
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
  const [location, setLocation] = useState(start?.location ?? '')
  const [hqEntries, setHqEntries] = useState(() => {
    const savedEntries = parseHeadquarters(start?.hq)
    return savedEntries.length > 0 ? savedEntries : ['']
  })
  const [hqError, setHqError] = useState<string | null>(null)
  const [division, setDivision] = useState(start?.division ?? '')
  const [category, setCategory] = useState<Exclude<Job['category'], 'All'>>((start?.category as Exclude<Job['category'], 'All'> | undefined) ?? 'MR')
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
  const [saving, setSaving] = useState(false)
  const [sourceText, setSourceText] = useState('')
  const [sourceImage, setSourceImage] = useState<File | null>(null)
  const [uploadTab, setUploadTab] = useState<'text' | 'image' | 'document' | 'csv'>('text')
  const [extractFiles, setExtractFiles] = useState<File[]>([])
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
  const pharmaFields = isPharmaSalesCategory(category)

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
    setHqError(null)
  }

  function addHq() {
    setHqEntries((entries) => [...entries, ''])
    setHqError(null)
  }

  function removeHq(index: number) {
    setHqEntries((entries) => entries.filter((_, current) => current !== index))
    setHqError(null)
  }

  function collectDraftFields(): VacancyDuplicateFields {
    return {
      title,
      company,
      manager,
      contact,
      managerAltPhone,
      managerEmail,
      location,
      hq: pharmaFields ? serializeHeadquarters(hqEntries) : '',
      division: pharmaFields ? division : '',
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
      setHqError(null)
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
      let extractedItems: VacancyExtraction[] = []
      let engine = 'regex'
      let rawText = ''
      const nextSourceType = uploadTab === 'text' ? 'whatsapp_text' : uploadTab === 'image' ? 'flyer_image' : 'document_upload'
      setSourceType(nextSourceType)

      if (uploadTab === 'text') {
        rawText = normalizeVacancyEntryTableText(sourceText.trim())
        if (!rawText) throw new Error('Paste the vacancy text first.')
        const result = await parseVacancyInput({ type: 'text', content: rawText })
        extractedItems = result.vacancies
        engine = result.engine
      } else {
        if (extractFiles.length === 0) throw new Error(`Choose a ${uploadTab === 'image' ? 'JPG or PNG flyer' : 'DOCX, PDF, or TXT document'} first.`)
        const files = extractFiles.slice(0, 10)
        for (const file of files) {
          if (file.size > 8 * 1024 * 1024) throw new Error(`${file.name} is over the 8 MB limit.`)
          const base64 = await fileToBase64(file)
          if (uploadTab === 'image') {
            const mimeType = file.type || (file.name.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg')
            const result = await parseVacancyInput({ type: 'image', imageBase64: base64, mimeType })
            extractedItems.push(...result.vacancies)
            engine = result.engine
          } else {
            const mimeType = file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf'
              : file.name.toLowerCase().endsWith('.docx') ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                : 'text/plain')
            const result = await parseVacancyInput({ type: 'document', fileBase64: base64, fileName: file.name, mimeType })
            extractedItems.push(...result.vacancies)
            engine = result.engine
          }
        }
      }

      const usable = extractedItems.filter((fields) => Object.values(fields).some((value) => typeof value === 'string' && value.trim()))
      if (usable.length === 0) throw new Error('No vacancy fields were confidently detected. Review the source and type the details manually.')
      setExtractionQueue(usable)
      const extracted = usable[0]
      const found = EXTRACTED_FIELDS.filter(({ key }) => typeof extracted[key] === 'string' && String(extracted[key]).trim())
      const extras = mode === 'team' || !rawText ? [] : extractExtraFields(rawText)
        .filter((extra) => !extraFields.some((current) => current.label.toLowerCase() === extra.label.toLowerCase()))
        .map((extra) => ({ ...extra, checked: true }))
      const picked: Partial<Record<keyof VacancyExtraction, boolean>> = {}
      for (const { key } of found) picked[key] = !draftValue(key).trim()
      setReview({ fields: extracted, picked, extras })
      setExtractNotice(`${engine === 'ai' ? 'AI extracted' : 'The fallback reader found'} ${usable.length} vacancy draft${usable.length === 1 ? '' : 's'}. Review and edit each suggestion before publishing.`)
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
    if (mode !== 'admin' || !id) return
    const existing = getJobs().find((item) => item.id === id)
    if (!existing) {
      setError('That existing vacancy is no longer in the admin list. Refresh and check the duplicate again.')
      setDuplicatePrompt(null)
      return
    }
    setSaving(true)
    setError(null)
    let newlyUploadedPoster: string | undefined
    try {
      let posterPath = existing.posterPath
      if (sourceImage) {
        const uploaded = await uploadVacancyPoster(sourceImage)
        if (!uploaded.ok) throw new Error(uploaded.error)
        posterPath = uploaded.path
        newlyUploadedPoster = uploaded.path
      }
      const fields = collectDraftFields()
      await updateJob(id, {
        ...fields,
        managerDesignation,
        rolePosition: manualRolePosition ? customRolePosition.trim() : undefined,
        pinned: existing.pinned,
        posterPath,
        sourceType,
        expiresAt: expiryFromNow(expiryDays),
        extraFields: cleanExtraFields(extraFields),
      })
      if (newlyUploadedPoster && existing.posterPath && existing.posterPath !== newlyUploadedPoster) {
        try { await deleteVacancyPoster(existing.posterPath) } catch (cleanupError) { console.warn('Replaced vacancy poster cleanup failed:', cleanupError) }
      }
      newlyUploadedPoster = undefined
      setDuplicatePrompt(null)
      if (!job) resetDraft()
      onSaved()
    } catch (cause) {
      if (newlyUploadedPoster) {
        try { await deleteVacancyPoster(newlyUploadedPoster) } catch (cleanupError) { console.warn('Unattached vacancy poster cleanup failed:', cleanupError) }
      }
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
    setExtractFiles([])
    setContact(digitsOnly(job?.contact ?? ''))
    setManagerAltPhone(normalizeIndianMobile(job?.managerAltPhone ?? ''))
    setManagerEmail(job?.managerEmail ?? '')
    setLocation(job?.location ?? '')
    const savedHqEntries = parseHeadquarters(job?.hq)
    setHqEntries(savedHqEntries.length > 0 ? savedHqEntries : [''])
    setDivision(job?.division ?? '')
    setCategory(job?.category ?? 'MR')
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
    setHqError(null)
    setSourceText('')
    setSourceImage(null)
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
    if (!title || !company || !location) {
      setError('Title, company, and location are required.')
      return
    }
    if (manualRolePosition) {
      const position = customRolePosition.trim()
      if (position.length < 2 || position.length > 80) {
        setError('Enter a Role/Position using 2 to 80 characters.')
        return
      }
      const confidentialPosition = findConfidentialContact(position)
      if (confidentialPosition) {
        setError('Role/Position cannot contain contact details.')
        return
      }
    }
    const hqProblem = requiredHeadquartersProblem(category, hqEntries)
    setHqError(hqProblem)
    if (hqProblem) {
      setError(null)
      return
    }
    // Each mobile number is checked on its own and reported inside its own box.
    const contactProblem = mobileNumberProblem(contact)
    const altPhoneProblem = mobileNumberProblem(managerAltPhone, { optional: true })
    setContactError(contactProblem)
    setAltPhoneError(altPhoneProblem)
    if (contactProblem || altPhoneProblem) {
      // The message lives in the number's own box, never in a list below the form.
      setError(null)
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
    let newlyUploadedPoster: string | undefined
    try {
      const fields = collectDraftFields()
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
      let posterPath = job?.posterPath
      if (sourceImage) {
        const uploaded = await uploadVacancyPoster(sourceImage)
        if (!uploaded.ok) throw new Error(uploaded.error)
        posterPath = uploaded.path
        newlyUploadedPoster = uploaded.path
      }
      if (mode === 'team') {
        // The team posts through the database function: no pinning, no editing.
        const result = await teamPostVacancy({ ...savedFields, posterPath }, sourceType, expiryDays)
        if (!result.ok) throw new Error(result.error)
      } else if (job) {
        await updateJob(job.id, {
          ...savedFields, pinned, posterPath, sourceType,
          expiresAt: expiryFromNow(expiryDays),
          extraFields: cleanExtraFields(extraFields),
        })
        if (job.posterPath && job.posterPath !== posterPath) {
          try { await deleteVacancyPoster(job.posterPath) } catch (cleanupError) { console.warn('Old vacancy poster cleanup failed:', cleanupError) }
        }
      } else {
        await addJob({
          ...savedFields, pinned, posterPath, sourceType,
          expiresAt: expiryFromNow(expiryDays),
          extraFields: cleanExtraFields(extraFields),
        })
      }
      newlyUploadedPoster = undefined
      if (!job) resetDraft()
      onSaved()
    } catch (cause) {
      if (newlyUploadedPoster) {
        try { await deleteVacancyPoster(newlyUploadedPoster) } catch (cleanupError) { console.warn('Unattached vacancy poster cleanup failed:', cleanupError) }
      }
      setError(cause instanceof Error ? cause.message : 'Could not save vacancy.')
    } finally { setSaving(false) }
  }

  return (
    <>
      <Modal open={open} onClose={onClose} title={job ? 'Edit vacancy' : 'Post vacancy'} wide={!job}>
      <div className="space-y-3">
        {!job && (
          <section className="rounded-2xl border border-brand-200 bg-gradient-to-br from-brand-50 to-indigo-50 p-3 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="font-bold text-slate-900">✨ Vacancy upload</div>
                <p className="mt-1 text-xs text-slate-600">Paste vacancy notice text or a completed Word template, then review suggested values.</p>
                <details className="mt-1.5 text-xs text-slate-600">
                  <summary className="cursor-pointer font-semibold text-brand-800">Read more</summary>
                  <p className="mt-1 leading-snug">Choose text, image, document, or CSV input. Extracted fields are suggestions: review, edit, and select what to apply. To use the Word template, fill the Entry column, copy the table, and paste it here. CSV rows are checked for required fields and duplicate vacancies before publishing.</p>
                </details>
              </div>
              <div className="flex flex-wrap gap-2">
                <a href={`${import.meta.env.BASE_URL}templates/vacancy-template.jpg`} download="medrep-vacancy-template.jpg" onClick={(event) => downloadTemplateInAndroid(event, 'templates/vacancy-template.jpg', 'medrep-vacancy-template.jpg', 'image/jpeg')} className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-brand-800 ring-1 ring-brand-200">Download JPG reference</a>
                <a href={`${import.meta.env.BASE_URL}templates/vacancy-template.docx`} download="medrep-vacancy-template.docx" onClick={(event) => downloadTemplateInAndroid(event, 'templates/vacancy-template.docx', 'medrep-vacancy-template.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')} className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-brand-800 ring-1 ring-brand-200">Download editable Word template</a>
                <a href={`${import.meta.env.BASE_URL}templates/medrep_vacancy_template.csv`} download="medrep_vacancy_template.csv" className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-brand-800 ring-1 ring-brand-200">Download CSV template</a>
                <a href={`${import.meta.env.BASE_URL}templates/medrep_vacancy_template.txt`} download="medrep_vacancy_template.txt" className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-brand-800 ring-1 ring-brand-200">Download text template</a>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-white p-1 ring-1 ring-slate-200 sm:grid-cols-4">
              {([
                ['text', 'Paste WhatsApp Text'], ['image', 'Upload Image'],
                ['document', 'Upload Document'], ['csv', 'Bulk CSV'],
              ] as const).map(([tab, label]) => (
                <button key={tab} type="button" onClick={() => { setUploadTab(tab); setExtractError(null) }}
                  className={`rounded-lg px-2 py-2 text-xs font-bold ${uploadTab === tab ? 'bg-brand-700 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'}`}>
                  {label}
                </button>
              ))}
            </div>
            {uploadTab === 'text' && (
              <Textarea rows={5} maxLength={20000} value={sourceText}
                onChange={(event) => { setSourceText(event.target.value); setExtractError(null); setSourceType('whatsapp_text') }}
                placeholder="Paste the WhatsApp vacancy message here…" aria-label="Paste WhatsApp vacancy text" disabled={extracting} />
            )}
            {uploadTab === 'image' && (
              <label className="block space-y-1 text-xs font-semibold text-slate-700">
                <span>Choose one or more JPG/PNG vacancy flyers (8 MB each)</span>
                <Input type="file" accept="image/jpeg,image/png,.jpg,.jpeg,.png" multiple aria-label="Choose vacancy flyer images"
                  onChange={(event) => { const files = Array.from(event.target.files ?? []); setExtractFiles(files); setSourceImage(files[0] ?? null); setSourceType('flyer_image') }} disabled={extracting} />
              </label>
            )}
            {uploadTab === 'document' && (
              <label className="block space-y-1 text-xs font-semibold text-slate-700">
                <span>Choose DOCX, PDF, or TXT files (8 MB each)</span>
                <Input type="file" accept=".docx,.pdf,.txt,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document" multiple aria-label="Choose vacancy documents"
                  onChange={(event) => { setExtractFiles(Array.from(event.target.files ?? [])); setSourceType('document_upload') }} disabled={extracting} />
              </label>
            )}
            {uploadTab === 'csv' && (
              <BulkVacancyUpload mode={mode} onComplete={async () => { onSaved() }} />
            )}
            {extractFiles.length > 0 && uploadTab !== 'csv' && (
              <p className="text-xs font-semibold text-slate-700">Selected: {extractFiles.map((file) => file.name).join(', ')}</p>
            )}
            {sourceImage && uploadTab !== 'image' && <p className="text-xs font-semibold text-slate-700 truncate">Flyer attachment: {sourceImage.name}</p>}
            {uploadTab !== 'csv' && (
              <Button type="button" className="w-full" variant="secondary" onClick={() => { void readSource() }} disabled={extracting}>
                {extracting ? 'Extracting…' : uploadTab === 'text' ? '✨ Extract with AI / smart reader' : uploadTab === 'image' ? '✨ Extract flyer fields' : '✨ Extract document fields'}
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
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(280px,0.8fr)]">
          <div className="space-y-3">
        <div>
          <Label>Title</Label>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Medical Representative" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <Label>Company</Label>
            <Input value={company} onChange={(e) => setCompany(e.target.value)} />
          </div>
          <div>
            <Label>Role/Position</Label>
            <Select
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
              {CATEGORIES.filter((c) => c !== 'All').map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
              <option value="__manual_role_position__">Other — enter manually</option>
            </Select>
            {manualRolePosition && (
              <div className="mt-2">
                <Label>Enter Role/Position</Label>
                <Input
                  value={customRolePosition}
                  onChange={(event) => setCustomRolePosition(event.target.value)}
                  maxLength={80}
                  placeholder="e.g. Key Account Manager"
                  aria-label="Enter custom Role/Position"
                />
                <p className="mt-1 text-xs text-slate-500">2–80 characters · contact details are not allowed.</p>
              </div>
            )}
          </div>
          <div>
            <Label>Manager</Label>
            <Input value={manager} onChange={(e) => setManager(e.target.value)} />
          </div>
          <div>
            <Label>Contact designation</Label>
            <Input value={managerDesignation} onChange={(e) => setManagerDesignation(e.target.value)} placeholder="e.g. Regional Sales Manager" />
          </div>
          <div>
            <Label>Contact (phone · ABM/ASM)</Label>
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
            {contactError && (
              <p id="vacancy-contact-error" role="alert" className="mt-1.5 text-sm font-bold text-red-700">{contactError}</p>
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
            <Label>Manager email</Label>
            <Input type="email" value={managerEmail} onChange={(e) => setManagerEmail(e.target.value)} placeholder="hr@company.com" />
          </div>
          <div>
            <Label>City</Label>
            <Input value={location} onChange={(e) => setLocation(e.target.value)} />
          </div>
          {pharmaFields && (
            <>
              <div className="sm:col-span-2 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label>HQ (required for MR/ABM)</Label>
                  <Button type="button" variant="secondary" onClick={addHq}>
                    + Add HQ
                  </Button>
                </div>
                <div className="space-y-2">
                  {hqEntries.map((entry, index) => (
                    <div key={index} className="flex items-center gap-2">
                      <Input
                        value={entry}
                        onChange={(event) => updateHq(index, event.target.value)}
                        placeholder={index === 0 ? 'Required · e.g. Hyderabad HO' : `HQ ${index + 1}`}
                        aria-label={`HQ entry ${index + 1}`}
                        aria-required={index === 0}
                        maxLength={MAX_HQ_TEXT_LENGTH}
                        aria-invalid={hqError ? true : undefined}
                        aria-describedby={hqError ? 'vacancy-hq-error' : undefined}
                      />
                      {index > 0 && (
                        <Button type="button" variant="ghost" className="shrink-0 px-3" onClick={() => removeHq(index)} aria-label={`Remove HQ ${index + 1}`}>
                          Remove
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
                <p className="text-xs text-slate-500">Add each head office in its own box. At least one HQ is required. Combined entries can be up to {MAX_HQ_TEXT_LENGTH} characters.</p>
                {hqError && <p id="vacancy-hq-error" role="alert" className="text-sm font-bold text-red-700">{hqError}</p>}
              </div>
              <div>
                <Label>Division (optional)</Label>
                <Input value={division} onChange={(e) => setDivision(e.target.value)} placeholder="e.g. Cardiology" />
              </div>
            </>
          )}
          <div>
            <Label>Salary</Label>
            <Input value={salary} onChange={(e) => setSalary(e.target.value)} placeholder="₹2-3 LPA" />
          </div>
          <div>
            <Label>Experience</Label>
            <Input value={experience} onChange={(e) => setExperience(e.target.value)} placeholder="0-2 years" />
          </div>
          <div>
            <Label>Qualification</Label>
            <Input value={qualification} onChange={(e) => setQualification(e.target.value)} placeholder="e.g. Any degree / B.Pharm" />
          </div>
          <div>
            <Label>Age limit</Label>
            <Input value={ageLimit} onChange={(e) => setAgeLimit(e.target.value)} placeholder="e.g. Below 25 years" />
          </div>
          <div>
            <Label>Number of vacancies</Label>
            <Input value={vacancyCount} onChange={(e) => setVacancyCount(e.target.value)} placeholder="e.g. 1 position" />
          </div>
          {mode === 'admin' && (
            <div className="flex items-center gap-2 self-end pb-1">
              <input type="checkbox" id="pinned" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
              <label htmlFor="pinned" className="text-sm font-semibold text-slate-700">Pin to Priority</label>
            </div>
          )}
        </div>
        <div className="rounded-xl ring-1 ring-amber-200 bg-amber-50/40 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <Label>Job description — one point per line</Label>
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
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={'Field sales in the assigned territory\nDoctor and chemist calls as per the tour plan\nGraduate with 0-3 years of pharma experience'}
          />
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
        {mode !== 'team' && (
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
        )}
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
                <div><Label htmlFor="vacancy-source">Vacancy source</Label><Select id="vacancy-source" value={sourceType} onChange={(event) => setSourceType(event.target.value as NonNullable<Job['sourceType']>)}><option value="manual">Manual entry</option><option value="whatsapp_text">WhatsApp text</option><option value="flyer_image">Flyer image</option><option value="document_upload">Document</option><option value="csv_bulk">CSV upload</option></Select></div>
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
                    {mode === 'admin' && <Button type="button" variant="secondary" className="mt-2 px-3 py-1.5 text-xs" disabled={saving} onClick={() => { void updateExistingDuplicate(match.id) }}>Update this existing vacancy</Button>}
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
