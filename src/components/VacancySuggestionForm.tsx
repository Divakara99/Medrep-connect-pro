import { useState } from 'react'
import { Button, Input, Label, Modal, Select } from './ui'
import { CATEGORIES, type HiringContact, type Job } from '../data/jobs'
import { hasNonPhoneCharacters, mobileNumberProblem, normalizeIndianMobile } from '../data/vacancyRules'
import { submitVacancySuggestion } from '../data/vacancySubmissions'

export function VacancySuggestionForm({ open, onClose, onSubmitted }: { open: boolean; onClose: () => void; onSubmitted: () => void }) {
  const [title, setTitle] = useState('')
  const [company, setCompany] = useState('')
  const [manager, setManager] = useState('')
  const [managerEmail, setManagerEmail] = useState('')
  const [hiringContacts, setHiringContacts] = useState<HiringContact[]>([])
  const [location, setLocation] = useState('')
  const [category, setCategory] = useState<Exclude<Job['category'], 'All'>>('MR')
  const [customRole, setCustomRole] = useState('')
  const [manualRole, setManualRole] = useState(false)
  const [contact, setContact] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [roleError, setRoleError] = useState<string | null>(null)
  const [phoneError, setPhoneError] = useState<string | null>(null)

  function reset() {
    setTitle('')
    setCompany('')
    setManager('')
    setManagerEmail('')
    setHiringContacts([])
    setLocation('')
    setCategory('MR')
    setCustomRole('')
    setManualRole(false)
    setContact('')
    setError(null)
    setRoleError(null)
    setPhoneError(null)
  }

  async function submit() {
    const role = manualRole ? customRole.trim() : category
    if (title.trim().length < 2 || company.trim().length < 2 || manager.trim().length < 2 || location.trim().length < 2) {
      setError('Enter the vacancy title, company, hiring name, and city (at least 2 characters each).')
      return
    }
    if (managerEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(managerEmail.trim())) {
      setError('Enter a valid hiring contact email address, or leave it blank.')
      return
    }
    if (role.length < 2 || role.length > 80) {
      setRoleError('Role/Position must be 2 to 80 characters.')
      return
    }
    const invalidAdditional = hiringContacts.length > 10 || hiringContacts.some((item) => (item.name.trim() || item.phone.trim()) && (item.name.trim().length < 2 || mobileNumberProblem(item.phone) || !/^[6-9]\d{9}$/.test(normalizeIndianMobile(item.phone)) || (item.email?.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item.email.trim()))))
    if (invalidAdditional) { setError('Each added contact needs a name and valid mobile number; optional emails must be valid.'); return }
    const normalizedPhone = normalizeIndianMobile(contact)
    const phoneProblem = mobileNumberProblem(contact)
      ?? (hasNonPhoneCharacters(contact) || !/^[6-9]\d{9}$/.test(normalizedPhone) ? 'Enter a valid Indian mobile number using digits only.' : null)
    if (phoneProblem) {
      setPhoneError(phoneProblem)
      return
    }
    setBusy(true)
    setError(null)
    try {
      await submitVacancySuggestion({
        title: title.trim(), company: company.trim(), manager: manager.trim(), managerEmail: managerEmail.trim().toLowerCase(), location: location.trim(),
        category: manualRole ? 'Field' : category,
        rolePosition: manualRole ? role : undefined,
        contact: normalizeIndianMobile(contact),
        hiringContacts: hiringContacts.filter((item) => item.name.trim() && item.phone.trim()).map((item) => ({ ...item, name: item.name.trim(), phone: normalizeIndianMobile(item.phone) })),
      })
      reset()
      onSubmitted()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your suggestion could not be sent. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onClose={() => { if (!busy) { reset(); onClose() } }} title="Post New Vacancy">
      <div className="space-y-3">
        <p className="text-sm text-slate-600">Share a vacancy lead. It will only appear to users after an administrator reviews and approves it.</p>
        <div><Label htmlFor="suggest-title">Vacancy title <span className="text-rose-700">*</span></Label><Input id="suggest-title" value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Medical Representative" /></div>
        <div><Label htmlFor="suggest-company">Company <span className="text-rose-700">*</span></Label><Input id="suggest-company" value={company} maxLength={120} onChange={(event) => setCompany(event.target.value)} placeholder="Company name" /></div>
        <div><Label htmlFor="suggest-hiring-name">Hiring name <span className="text-rose-700">*</span></Label><Input id="suggest-hiring-name" value={manager} maxLength={120} onChange={(event) => setManager(event.target.value)} placeholder="Hiring manager or contact person" /></div>
        <div><Label htmlFor="suggest-email">Hiring contact email (optional)</Label><Input id="suggest-email" type="email" value={managerEmail} maxLength={200} onChange={(event) => setManagerEmail(event.target.value)} placeholder="name@company.com" /></div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2"><div><Label>Additional hiring contacts (optional)</Label><p className="text-xs text-slate-600">Names and mobile numbers required for each added contact; email optional.</p></div><Button type="button" variant="secondary" onClick={() => setHiringContacts((items) => items.length < 10 ? [...items, { name: '', phone: '' }] : items)} disabled={hiringContacts.length >= 10}>+ Add contact</Button></div>
          {hiringContacts.map((item, index) => <div key={index} className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-lg bg-white p-2">
            <Input value={item.name} onChange={(event) => setHiringContacts((items) => items.map((contact, i) => i === index ? { ...contact, name: event.target.value } : contact))} placeholder="Hiring name" aria-label={`Additional hiring name ${index + 1}`} />
            <Input value={item.designation ?? ''} onChange={(event) => setHiringContacts((items) => items.map((contact, i) => i === index ? { ...contact, designation: event.target.value } : contact))} placeholder="Designation (optional)" aria-label={`Additional hiring designation ${index + 1}`} />
            <Input type="tel" inputMode="numeric" value={item.phone} onChange={(event) => setHiringContacts((items) => items.map((contact, i) => i === index ? { ...contact, phone: event.target.value } : contact))} placeholder="10-digit mobile number" aria-label={`Additional hiring mobile ${index + 1}`} />
            <div className="flex gap-2"><Input type="email" value={item.email ?? ''} onChange={(event) => setHiringContacts((items) => items.map((contact, i) => i === index ? { ...contact, email: event.target.value } : contact))} placeholder="Email (optional)" aria-label={`Additional hiring email ${index + 1}`} /><Button type="button" variant="ghost" onClick={() => setHiringContacts((items) => items.filter((_, i) => i !== index))}>Remove</Button></div>
          </div>)}
        </div>
        <div>
          <Label htmlFor="suggest-role">Role/Position <span className="text-rose-700">*</span></Label>
          <Select id="suggest-role" value={manualRole ? '__other__' : category} onChange={(event) => {
            if (event.target.value === '__other__') { setManualRole(true); setCategory('Field') }
            else { setManualRole(false); setCustomRole(''); setCategory(event.target.value as Exclude<Job['category'], 'All'>) }
            setRoleError(null)
          }}>
            {CATEGORIES.filter((item) => item !== 'All' && item !== 'Field').map((item) => <option key={item} value={item}>{item}</option>)}
            <option value="__other__">Other — enter manually</option>
          </Select>
          {manualRole && <Input className="mt-2" aria-label="Enter custom Role/Position" value={customRole} maxLength={80} onChange={(event) => { setCustomRole(event.target.value); setRoleError(null) }} placeholder="e.g. Key Account Manager" />}
          {roleError && <p role="alert" className="mt-1 text-xs font-bold text-rose-700">{roleError}</p>}
        </div>
        <div><Label htmlFor="suggest-city">City <span className="text-rose-700">*</span></Label><Input id="suggest-city" value={location} maxLength={120} onChange={(event) => setLocation(event.target.value)} placeholder="e.g. Bengaluru" /></div>
        <div><Label htmlFor="suggest-phone">Hiring contact mobile <span className="text-rose-700">*</span></Label><Input id="suggest-phone" type="tel" inputMode="numeric" value={contact} maxLength={16} onChange={(event) => { setContact(event.target.value); setPhoneError(null) }} placeholder="10-digit Indian mobile number" aria-invalid={phoneError ? true : undefined} />{phoneError && <p role="alert" className="mt-1 text-xs font-bold text-rose-700">{phoneError}</p>}</div>
        <p className="text-xs text-slate-500">Fields marked * are required. Your suggestion stays private while pending review.</p>
        {error && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-sm font-semibold text-rose-800">{error}</p>}
        <div className="flex gap-2"><Button type="button" variant="secondary" className="flex-1" disabled={busy} onClick={() => { reset(); onClose() }}>Cancel</Button><Button type="button" className="flex-1" disabled={busy} onClick={() => { void submit() }}>{busy ? 'Sending…' : 'Submit for admin approval'}</Button></div>
      </div>
    </Modal>
  )
}
