/** The message that goes to the hiring manager. Public details only. */
export function managerVacancyStatusText(job: {
  title: string
  company?: string
  location: string
  manager?: string
}): string {
  const who = job.manager?.trim() ? `Hello ${job.manager.trim()},` : 'Hello,'
  const where = job.company?.trim()
    ? `${job.title} at ${job.company.trim()}, ${job.location}`
    : `${job.title}, ${job.location}`
  return `${who} is the ${where} vacancy still open? Please reply YES (still open) or NO (filled). — MedRep Connect Pro`
}

/** A 10-digit Indian mobile, or nothing. */
function managerNumber(raw: string | undefined): string | null {
  let digits = (raw ?? '').replace(/\D/g, '')
  // "0091 98765 43210" is the same number written the international way.
  if (digits.startsWith('00')) digits = digits.slice(2)
  const local = digits.length === 12 && digits.startsWith('91')
    ? digits.slice(2)
    : digits.length === 11 && digits.startsWith('0')
      ? digits.slice(1)
      : digits
  return /^[6-9]\d{9}$/.test(local) ? local : null
}

/**
 * WhatsApp, addressed to the manager when the vacancy has a usable number, and
 * to the app chooser when it does not — never a dead link.
 */
export function managerVacancyStatusUrl(job: {
  title: string
  company?: string
  location: string
  manager?: string
  contact?: string
}): string {
  const text = encodeURIComponent(managerVacancyStatusText(job))
  const number = managerNumber(job.contact)
  return number ? `https://wa.me/91${number}?text=${text}` : `https://wa.me/?text=${text}`
}
