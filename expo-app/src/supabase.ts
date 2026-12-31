import 'react-native-url-polyfill/auto'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { createClient } from '@supabase/supabase-js'

// These are the same public Supabase project credentials used by the current
// client. For another environment, set EXPO_PUBLIC_SUPABASE_URL and
// EXPO_PUBLIC_SUPABASE_ANON_KEY in the Expo app's build environment.
const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://lmhmbrusjizncumrufsx.supabase.co'
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_4uiy6UZHkIjzAZssMfLWKQ_TwG6x7fC'

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    autoRefreshToken: true,
    detectSessionInUrl: false,
    persistSession: true,
    storage: AsyncStorage,
    storageKey: 'mrc_supabase_auth_v1',
  },
})

export type HiringContact = { name: string; designation?: string; phone: string; email?: string }
export type Vacancy = {
  id: string
  title: string
  company: string
  location: string
  category: string
  rolePosition?: string
  salary?: string
  experience?: string
  qualification?: string
  ageLimit?: string
  vacancyCount?: string
  description?: string
  hq?: string
  division?: string
  manager?: string
  managerDesignation?: string
  contact?: string
  cleanedPhone?: string
  managerAltPhone?: string
  managerEmail?: string
  hiringContacts?: HiringContact[]
  pinned?: boolean
  postedAt?: number
  companyUnlocked?: boolean
  unlockExpiresAt?: string | null
  jobUnlocked?: boolean
  jobUnlockExpiresAt?: string | null
  meta?: Record<string, unknown>
}

export async function loadVacancies(): Promise<Vacancy[]> {
  const { data, error } = await supabase.rpc('list_visible_jobs')
  if (error) throw new Error('Vacancies are temporarily unavailable. Please try again.')
  return Array.isArray(data) ? data as Vacancy[] : []
}

export function isContactUnlocked(job: Vacancy): boolean {
  return typeof job.contact === 'string' || typeof job.manager === 'string'
    || typeof job.managerEmail === 'string' || Array.isArray(job.hiringContacts)
}

export function formatMobile(raw?: string): string {
  const digits = (raw ?? '').replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2)
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1)
  if (digits.length === 14 && digits.startsWith('0091')) return digits.slice(4)
  return digits
}

export function whatsappNumber(raw?: string): string | null {
  const local = formatMobile(raw)
  return /^[6-9]\d{9}$/.test(local) ? `91${local}` : null
}
