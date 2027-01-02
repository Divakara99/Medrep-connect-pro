import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator, Alert, Animated, AppState, FlatList, Image, KeyboardAvoidingView, Linking, Modal, PanResponder, Platform,
  Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput,
  View, useWindowDimensions, Share,
} from 'react-native'
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { StatusBar as ExpoStatusBar } from 'expo-status-bar'
import { Ionicons } from '@expo/vector-icons'
import type { Session } from '@supabase/supabase-js'
import type { ScrollViewInstance } from 'react-native'
import { formatMobile, isContactUnlocked, loadVacancies, supabase, whatsappNumber, type Vacancy } from './src/supabase'
import { listSavedVacancyIds, setVacancySaved } from './src/savedVacancies'
import PlanCheckout from './src/PlanCheckout'
import AccountHub from './src/AccountHub.native'
import LegalPage from './src/LegalPage.native'
import HiringContactCard from './src/HiringContactCard'
import MyPostedVacanciesScreen from './src/MyPostedVacancies.native'
import * as DocumentPicker from 'expo-document-picker'
import { File } from 'expo-file-system'
import * as Crypto from 'expo-crypto'
import * as ImagePicker from 'expo-image-picker'
import * as Location from 'expo-location'
import { NativeContentAds, watchRewardedUnlock } from './src/NativeAds'
// Use the full administrator portal in the Expo web preview too. The generic
// platform fallback is only a lightweight redirect placeholder.
import AdminPortal from './AdminPortal.native'
import { CATEGORY_FIELDS, UNIVERSAL_OPTIONAL, UNIVERSAL_REQUIRED, VACANCY_CATEGORIES, isVacancyCategory, type VacancyCategory } from '../src/data/vacancyCategories'
import { JOB_TYPE_OPTIONS, matchesJobTypes, type JobTypeOption } from '../src/data/jobTypeFilter'
import { APP_VERSION_LABEL } from './src/appVersion'

type TabKey = 'home' | 'priority' | 'applications' | 'account'
type AccountPanel = 'main' | 'notifications' | 'profile' | 'support' | 'plans' | 'myVacancies' | 'savedJobs' | 'privacy' | 'terms'
type NativeApplication = { id: string; jobId?: string; jobTitle: string; company?: string; manager?: string; channel?: string; to?: string; sentAt?: number; resumeFileName?: string }
type NativeRequest = { id: string; kind: string; subject: string; message?: string; details?: Record<string, unknown>; status: string; admin_reply?: string | null; created_at: string }
type ResumeRecord = { id: string; file_name: string; mime_type: string; size_bytes: number; storage_path: string; uploaded_at: string; expires_at: string }
type EducationEntry = { id: string; level: string; course: string; institution: string; year: string }
type CompanyEntry = { id: string; companyName: string; role: string; hq: string; startDate: string; endDate: string; duration?: string; description?: string; isCurrent?: boolean }
type JobFilterSelection = { category: string[]; location: string; hq: string[]; experienceLevel: 'Any' | 'Fresher' | 'Experienced'; jobType: JobTypeOption[] }
type Profile = { full_name?: string; phone?: string; city?: string; state?: string; address?: string; dob?: string; gender?: string; languages?: string; skills?: string; preferredRoles?: string; currentRole?: string; currentHq?: string; preferredHq?: string; ctc?: string; noticePeriod?: string; education?: string; experience?: string; educationEntries?: EducationEntry[]; workStatus?: 'fresher' | 'experienced'; currentCompany?: CompanyEntry; previousCompanies?: CompanyEntry[]; bio?: string; photoPath?: string; _sourceData?: Record<string, unknown> }
type Plan = { id: string; title: string; days: number; amount_paise: number; tagline?: string; popular?: boolean; play_product_id?: string }
type AuthMode = 'signin' | 'signup' | 'reset'
type ProfileField = 'full_name' | 'phone' | 'city' | 'state' | 'address' | 'dob' | 'gender' | 'languages' | 'skills' | 'preferredRoles' | 'currentRole' | 'preferredHq' | 'ctc' | 'noticePeriod' | 'bio'

function isAdministratorSession(session: Session | null): boolean {
  const metadata = session?.user.app_metadata
  return metadata?.role === 'admin' || metadata?.is_admin === true || metadata?.is_admin === 'true'
}
function sameSessionPrincipal(a: Session | null, b: Session | null): boolean {
  return a?.user.id === b?.user.id && JSON.stringify(a?.user ?? null) === JSON.stringify(b?.user ?? null)
}

const C = {
  ink: '#172554', muted: '#64748b', brand: '#1748dc', brandDeep: '#1033a8',
  pale: '#edf3ff', line: '#e2e8f0', canvas: '#f4f7fb', white: '#ffffff',
  green: '#13845b', greenPale: '#e7f7ef', amber: '#f3a712', red: '#b42318',
}
const TABS: { id: TabKey; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: 'home', label: 'Home', icon: 'home-outline' },
  { id: 'priority', label: 'Priority', icon: 'star-outline' },
  { id: 'applications', label: 'Applied', icon: 'document-text-outline' },
  { id: 'account', label: 'Account', icon: 'person-circle-outline' },
]
const JOB_CATEGORY_FILTERS = [
  { label: 'All', categories: [] as string[], terms: [] as string[] },
  ...VACANCY_CATEGORIES.map((category) => ({ label: category, categories: [category], terms: [category.toLowerCase()] })),
]
const EMPTY_JOB_FILTERS: JobFilterSelection = { category: [], location: '', hq: [], experienceLevel: 'Any', jobType: [] }
const emptyEducation = (): EducationEntry => ({ id: Crypto.randomUUID(), level: '', course: '', institution: '', year: '' })
const emptyCompany = (): CompanyEntry => ({ id: Crypto.randomUUID(), companyName: '', role: '', hq: '', startDate: '', endDate: '' })

function visibleCategoryFields(job: Vacancy): Array<{ label: string; value: string }> {
  if (!isVacancyCategory(job.category)) return []
  const config = CATEGORY_FIELDS[job.category]
  return [...config.required, ...config.optional]
    .filter((field) => !['salary','job_description','experience','qualification','company_name','company','division','hq','regional_hq','location'].includes(field.key))
    .map((field) => ({ label: field.label, raw: job.meta?.[field.key] }))
    .filter((field) => field.raw !== undefined && field.raw !== null && (typeof field.raw !== 'string' || field.raw.trim()) && (!Array.isArray(field.raw) || field.raw.length > 0))
    .map((field) => ({ label: field.label, value: cleanJobField(field.label, Array.isArray(field.raw) ? field.raw.join(', ') : String(field.raw)) }))
}
function cleanJobField(label: string, value?: string): string {
  if (!value?.trim()) return ''
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const prefix = new RegExp(`^(?:${escaped}\\s*:\\s*)+`, 'i')
  return value.trim().replace(prefix, '').replace(/[\\s.]+$/, '').trim()
}

function cleanJobTitle(value: string): string {
  let title = value.trim()
  const duplicateSuffix = /\s+(\([^()]+\))\s+\1$/
  while (duplicateSuffix.test(title)) title = title.replace(duplicateSuffix, ' $1')
  return title
}

function cleanJobDescription(job: Vacancy): string {
  const qualification = cleanJobField('Qualification', job.qualification).toLowerCase()
  return (job.description ?? '').split(/\r?\n/).map((line) => {
    let cleaned = line.trim().replace(/\b(Division|Qualification)\s*:\s*(?:\1\s*:\s*)+/gi, '$1: ')
    const qualificationLine = cleaned.match(/^Qualification\s*:\s*(.+)$/i)
    if (qualificationLine && qualification && cleanJobField('Qualification', qualificationLine[1]).toLowerCase() === qualification) return ''
    const divisionLine = cleaned.match(/^Division\s*:\s*(.+)$/i)
    if (divisionLine && cleanJobField('Division', divisionLine[1]).toLowerCase() === cleanJobField('Division', job.division).toLowerCase()) return ''
    cleaned = cleaned.replace(/^Description\s*:\s*/i, '')
    return cleaned
  }).filter(Boolean).join('\n').trim()
}

function jobDetails(job: Vacancy): Array<{ label: string; value: string }> {
  const rows: Array<{ label: string; value: string }> = [
    { label: 'Posted', value: formatPostedDate(job.postedAt) },
    { label: 'Experience', value: cleanJobField('Experience', job.experience) },
    { label: 'Qualification', value: cleanJobField('Qualification', job.qualification) },
    { label: 'Division', value: cleanJobField('Division', job.division) },
    { label: 'HQ / Area', value: cleanJobField('HQ / Area', job.hq) },
    { label: 'Age limit', value: cleanJobField('Age limit', job.ageLimit) },
    { label: 'Vacancies', value: cleanJobField('Vacancies', job.vacancyCount) },
    { label: 'Salary', value: cleanJobField('Salary', job.salary) },
  ].filter((row) => Boolean(row.value))
  const seen = new Set(rows.map((row) => row.label.toLowerCase()))
  for (const row of visibleCategoryFields(job)) {
    const key = row.label.toLowerCase()
    if (!seen.has(key)) { rows.push(row); seen.add(key) }
  }
  return rows
}

function formatJobShare(job: Vacancy, includeContacts = false): string {
  const description = cleanJobDescription(job)
  const fields = [
    `*Job Title:* ${cleanJobTitle(job.title)}`,
    job.company ? `*Company:* ${job.company.trim()}` : '',
    job.location ? `*Location:* ${cleanJobField('Location', job.location)}` : '',
    job.hq ? `*HQ / Area:* ${cleanJobField('HQ / Area', job.hq)}` : '',
    job.division ? `*Division:* ${cleanJobField('Division', job.division)}` : '',
    job.qualification ? `*Qualification:* ${cleanJobField('Qualification', job.qualification)}` : '',
    job.salary ? `*Salary:* ${cleanJobField('Salary', job.salary)}` : '',
    job.experience ? `*Experience:* ${cleanJobField('Experience', job.experience)}` : '',
    description ? `*Description:* ${description}` : '',
  ].filter(Boolean)
  const phone = job.cleanedPhone || job.contact || job.hiringContacts?.[0]?.phone
  const contactName = job.manager || job.hiringContacts?.[0]?.name || 'Hiring contact'
  if (includeContacts && phone) fields.push(`*Contact:* ${contactName}${job.managerDesignation ? ` · ${job.managerDesignation}` : ''} — +91 ${formatMobile(phone)}`)
  fields.push('', 'Apply now via MedRep Connect Pro!', 'https://play.google.com/store/apps/details?id=in.medrepconnect.app')
  return fields.join('\n')
}

function matchesCategory(job: Vacancy, selected: readonly string[]): boolean {
  if (selected.length === 0) return true
  const category = (job.category ?? '').trim().toLowerCase()
  return selected.some((label) => category === label.trim().toLowerCase())
}
function companyDurationMonths(entry: CompanyEntry, current = false): number | null {
  const parse = (value: string) => {
    const match = value.trim().match(/^([0-9]{1,2})[/-]([0-9]{4})$|^([0-9]{4})-([0-9]{1,2})$|^([0-9]{4})$/)
    if (!match) return null
    const year = Number(match[2] || match[3] || match[5])
    const month = Number(match[1] || match[4] || 1)
    return year >= 1900 && year <= 2200 && month >= 1 && month <= 12 ? year * 12 + month - 1 : null
  }
  const start = parse(entry.startDate)
  const end = current ? new Date().getFullYear() * 12 + new Date().getMonth() : parse(entry.endDate)
  return start === null || end === null || end < start ? null : end - start + 1
}
function legacyDurationMonths(value?: string): number | null {
  const text = (value ?? '').toLowerCase()
  const years = Number(text.match(/([0-9]+(?:\.[0-9]+)?)\s*(?:years?|yrs?)/)?.[1] ?? 0)
  const months = Number(text.match(/([0-9]+)\s*(?:months?|mos?)/)?.[1] ?? 0)
  const total = Math.round(years * 12 + months)
  return total > 0 ? total : null
}
function resolvedCompanyMonths(entry: CompanyEntry, current = false): number | null {
  return companyDurationMonths(entry, current) ?? legacyDurationMonths(entry.duration)
}
function formatDuration(months: number | null): string {
  if (months === null) return 'Add valid dates to calculate'
  const years = Math.floor(months / 12), remainingMonths = months % 12
  if (!years && !remainingMonths) return 'Less than 1 month'
  return [years ? `${years} yr${years === 1 ? '' : 's'}` : '', remainingMonths ? `${remainingMonths} mo${remainingMonths === 1 ? '' : 's'}` : ''].filter(Boolean).join(' ')
}
function educationSummary(entries: EducationEntry[]): string {
  return entries.filter((item) => item.level || item.course || item.institution || item.year)
    .map((item) => [item.level, item.course, item.institution, item.year].filter(Boolean).join(' · ')).join('\n')
}
function experienceSummary(status: 'fresher' | 'experienced', current: CompanyEntry, previous: CompanyEntry[]): string {
  if (status === 'fresher') return 'Fresher'
  const entries = [current, ...previous]
  const durations = [resolvedCompanyMonths(current, true), ...previous.map((entry) => resolvedCompanyMonths(entry))]
  const months = durations.filter((value): value is number => value !== null).reduce((sum, value) => sum + value, 0)
  if (!months) return entries.some((entry) => entry.companyName || entry.role || entry.startDate) ? 'Add dates to calculate' : 'Experienced'
  return `Experienced · ${formatDuration(months)}`
}
function matchesJobFilters(job: Vacancy, filters: JobFilterSelection): boolean {
  if (!matchesCategory(job, filters.category)) return false
  if (filters.location && !job.location.toLowerCase().includes(filters.location.trim().toLowerCase())) return false
  if (filters.hq.length > 0 && !filters.hq.some((hq) => (job.hq ?? '').toLowerCase().includes(hq.trim().toLowerCase()))) return false
  const experience = (job.experience ?? '').toLowerCase()
  const fresherPosting = /fresher|entry.level|no experience|(?:^|[^0-9])0\s*(?:years?|yrs?)/.test(experience)
  if (filters.experienceLevel === 'Fresher' && !fresherPosting) return false
  if (filters.experienceLevel === 'Experienced' && (!experience || fresherPosting)) return false
  if (!matchesJobTypes(job, filters.jobType)) return false
  return true
}

export default function App() {
  const { width } = useWindowDimensions()
  const [session, setSession] = useState<Session | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [authHydrated, setAuthHydrated] = useState(false)
  const authHydratedRef = useRef(false)
  const sessionSnapshotRef = useRef<Session | null>(null)
  const pendingAuthEvent = useRef<{ event: string; session: Session | null } | null>(null)
  const [accountBlocked, setAccountBlocked] = useState<{ reason: string; checked: boolean } | null>(null)
  const [accessChecking, setAccessChecking] = useState(false)
  const accountBlockedRef = useRef(false)
  const [authMode, setAuthMode] = useState<AuthMode>('signin')
  const [adminPortal, setAdminPortal] = useState(false)
  const adminEntryAllowedRef = useRef(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [authError, setAuthError] = useState('')
  const [tab, setTab] = useState<TabKey>('home')
  const [accountPanel, setAccountPanel] = useState<AccountPanel>('main')
  const [applications, setApplications] = useState<NativeApplication[]>([])
  const [requests, setRequests] = useState<NativeRequest[]>([])
  const [notifications, setNotifications] = useState<Array<{id:string;title:string;body:string;type:string;createdAt:number;from:string}>>([])
  const [panelBusy, setPanelBusy] = useState(false)
  const [rewardBusyJobId, setRewardBusyJobId] = useState<string | null>(null)
  const [jobs, setJobs] = useState<Vacancy[]>([])
  const [savedJobIds, setSavedJobIds] = useState<Set<string>>(() => new Set())
  const [jobsLoading, setJobsLoading] = useState(false)
  const [jobsError, setJobsError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [selectedJob, setSelectedJob] = useState<Vacancy | null>(null)
  const [search, setSearch] = useState('')
  const [jobFilters, setJobFilters] = useState<JobFilterSelection>(EMPTY_JOB_FILTERS)
  const [profile, setProfile] = useState<Profile>({})
  const [profileBusy, setProfileBusy] = useState(false)
  const [locationSharing, setLocationSharing] = useState(false)
  const [locationShareBusy, setLocationShareBusy] = useState(false)
  const [sharedCoordinates, setSharedCoordinates] = useState<string | null>(null)
  const locationSubscription = useRef<Location.LocationSubscription | null>(null)
  const locationHeartbeat = useRef<ReturnType<typeof setInterval> | null>(null)
  const lastSharedLocation = useRef<{ latitude: number; longitude: number; accuracy: number | null } | null>(null)
  const locationPromptedUser = useRef<string | null>(null)
  const locationPermissionPromptedAtLaunch = useRef(false)
  const [resumes, setResumes] = useState<ResumeRecord[]>([])
  const [resumeBusy, setResumeBusy] = useState(false)
  const [photoUrl, setPhotoUrl] = useState<string | null>(null)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [plans, setPlans] = useState<Plan[]>([])
  const [plansLoading, setPlansLoading] = useState(false)
  const [plansError, setPlansError] = useState('')
  const [entitlementLoading, setEntitlementLoading] = useState(false)
  const [entitlementError, setEntitlementError] = useState('')
  const [subscribedUntil, setSubscribedUntil] = useState<string | null>(null)
  const [suggestOpen, setSuggestOpen] = useState(false)
  const [suggestBusy, setSuggestBusy] = useState(false)
  const [suggest, setSuggest] = useState({ category: VACANCY_CATEGORIES[0], values: {} as Record<string, string> })
  const [suggestErrors, setSuggestErrors] = useState<Record<string, string>>({})
  const contentMax = Math.min(width, 760)

  const refreshJobs = useCallback(async () => {
    setJobsLoading(true)
    setJobsError('')
    try {
      const fresh = await loadVacancies()
      setJobs(fresh)
      setSelectedJob((current) => current ? fresh.find((job) => job.id === current.id) ?? null : null)
    }
    catch (error) { setJobsError(error instanceof Error ? error.message : 'Vacancies could not be loaded.') }
    finally { setJobsLoading(false); setRefreshing(false) }
  }, [])

  const writeLiveLocation = useCallback(async (location: { latitude: number; longitude: number; accuracy: number | null }) => {
    const userId = session?.user.id
    if (!userId || isAdministratorSession(session) || AppState.currentState !== 'active') return
    lastSharedLocation.current = location
    const now = new Date().toISOString()
    const { error } = await supabase.from('user_live_locations').upsert({
      user_id: userId, sharing_enabled: true, latitude: location.latitude, longitude: location.longitude,
      accuracy_m: location.accuracy, last_seen_at: now, location_updated_at: now,
    }, { onConflict: 'user_id' })
    if (error) throw error
    setSharedCoordinates(`${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}`)
  }, [session])

  const stopLocationSharing = useCallback(async () => {
    const userId = session?.user.id
    locationSubscription.current?.remove(); locationSubscription.current = null
    if (locationHeartbeat.current) clearInterval(locationHeartbeat.current)
    locationHeartbeat.current = null
    lastSharedLocation.current = null
    setLocationSharing(false); setSharedCoordinates(null)
    if (userId && !isAdministratorSession(session)) {
      const { error } = await supabase.from('user_live_locations').update({ sharing_enabled: false, latitude: null, longitude: null, accuracy_m: null, last_seen_at: new Date(0).toISOString(), location_updated_at: null }).eq('user_id', userId)
      if (error) Alert.alert('Could not stop sharing', error.message)
    }
  }, [session])

  const startLocationSharing = useCallback(async () => {
    const userId = session?.user.id
    if (!userId || isAdministratorSession(session)) return
    setLocationShareBusy(true)
    try {
      const permission = await Location.requestForegroundPermissionsAsync()
      if (!permission.granted) return
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })
      await writeLiveLocation({ latitude: position.coords.latitude, longitude: position.coords.longitude, accuracy: position.coords.accuracy })
      locationSubscription.current?.remove()
      locationSubscription.current = await Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, timeInterval: 30_000, distanceInterval: 50 }, (next) => {
        if (AppState.currentState === 'active') void writeLiveLocation({ latitude: next.coords.latitude, longitude: next.coords.longitude, accuracy: next.coords.accuracy }).catch((error) => console.warn('Live location update failed.', error))
      })
      if (locationHeartbeat.current) clearInterval(locationHeartbeat.current)
      locationHeartbeat.current = setInterval(() => {
        const last = lastSharedLocation.current
        if (last && AppState.currentState === 'active') void writeLiveLocation(last).catch((error) => console.warn('Live presence heartbeat failed.', error))
      }, 30_000)
      setLocationSharing(true)
    } catch (cause) { Alert.alert('Location unavailable', cause instanceof Error ? cause.message : 'Could not get your current location.') }
    finally { setLocationShareBusy(false) }
  }, [session, writeLiveLocation])

  useEffect(() => {
    if (Platform.OS !== 'android' || locationPermissionPromptedAtLaunch.current || authLoading || accessChecking || accountBlocked || adminPortal) return
    locationPermissionPromptedAtLaunch.current = true
    // Android cannot display a runtime permission dialog from the installer.
    // Ask on the first app launch, before sign-in, so every audience sees the
    // system-owned foreground permission prompt without an app-made consent sheet.
    void Location.getForegroundPermissionsAsync().then((permission) => {
      if (permission.status === 'undetermined' && permission.canAskAgain) {
        return Location.requestForegroundPermissionsAsync()
      }
      return undefined
    }).catch((error) => console.warn('Initial foreground location permission request failed.', error))
  }, [authLoading, accessChecking, accountBlocked, adminPortal])

  useEffect(() => {
    const userId = session?.user.id
    if (!userId || isAdministratorSession(session) || authLoading || accessChecking || accountBlocked) return
    if (locationPromptedUser.current === userId) return
    locationPromptedUser.current = userId
    // Ask Android directly on first signed-in app use instead of showing a
    // second in-app consent sheet. If the user has already declined, do not
    // keep prompting at every launch; they can enable sharing from Profile.
    void Location.getForegroundPermissionsAsync().then((permission) => {
      // The first-launch effect above owns the initial prompt. Here we only
      // start a granted sharing session; Profile remains the manual re-enable path.
      if (permission.granted) void startLocationSharing()
    }).catch(() => undefined)
  }, [session, authLoading, accessChecking, accountBlocked, startLocationSharing])
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') {
        locationSubscription.current?.remove(); locationSubscription.current = null
        if (locationHeartbeat.current) clearInterval(locationHeartbeat.current)
        locationHeartbeat.current = null
      } else if (locationSharing && session?.user.id) {
        void startLocationSharing()
      }
    })
    return () => subscription.remove()
  }, [locationSharing, session?.user.id, startLocationSharing])

  // Online presence is separate from location sharing. A signed-in job seeker
  // gets a 30-second foreground heartbeat whether or not they grant GPS access.
  // Going to background or signing out marks the row offline immediately.
  useEffect(() => {
    const userId = session?.user.id
    if (!userId || isAdministratorSession(session) || authLoading || accessChecking || accountBlocked) return
    const writePresence = (isOnline: boolean) => {
      void supabase.from('user_app_presence').upsert({
        user_id: userId, is_online: isOnline, last_seen_at: new Date().toISOString(),
      }, { onConflict: 'user_id' }).then(({ error }) => {
        if (error) console.warn('App presence heartbeat failed.', error)
      })
    }
    writePresence(AppState.currentState === 'active')
    const heartbeat = setInterval(() => {
      if (AppState.currentState === 'active') writePresence(true)
    }, 30_000)
    const appStateSubscription = AppState.addEventListener('change', (nextState) => writePresence(nextState === 'active'))
    return () => {
      clearInterval(heartbeat)
      appStateSubscription.remove()
      writePresence(false)
    }
  }, [session?.user.id, session?.user.app_metadata?.role, session?.user.app_metadata?.is_admin, authLoading, accessChecking, accountBlocked])

  const verifyAccountAccess = useCallback(async (nextSession: Session | null) => {
    if (!nextSession || nextSession.user.app_metadata?.role === 'admin') {
      setAccessChecking(false)
      return
    }
    setAccessChecking(true)
    try {
      const { data, error } = await supabase.rpc('get_my_account_access')
      if (error) throw error
      const access = data && typeof data === 'object' ? data as { isBlocked?: boolean; blockedReason?: string | null } : {}
      if (access.isBlocked) {
        accountBlockedRef.current = true
        setAccountBlocked({ reason: access.blockedReason || 'This account is blocked. Contact support for assistance.' , checked: true })
        setSession(null)
        await supabase.auth.signOut({ scope: 'local' })
      } else {
        accountBlockedRef.current = false
        setAccountBlocked(null)
      }
    } catch (cause) {
      // Fail closed on an unavailable access check; retry automatically on app resume.
      console.warn('Could not verify account access:', cause)
      accountBlockedRef.current = true
      setAccountBlocked({ reason: 'We could not verify this account’s access right now. Please reconnect and try again, or contact support.', checked: false })
    } finally { setAccessChecking(false) }
  }, [])

  useEffect(() => {
    let mounted = true
    const applySession = (nextSession: Session | null) => {
      if (!mounted) return
      if (!nextSession && accountBlockedRef.current) return
      // Admin sessions are never restored into the console. The only entry is
      // the six-logo-tap gate on the sign-in screen; the portal authenticates
      // through its own credential flow.
      const safeSession = isAdministratorSession(nextSession) ? null : nextSession
      const previous = sessionSnapshotRef.current
      if (!sameSessionPrincipal(previous, safeSession)) {
        sessionSnapshotRef.current = safeSession
        setSession(safeSession)
        if (safeSession) void verifyAccountAccess(safeSession)
        else setAccessChecking(false)
      }
      setAuthLoading(false)
    }
    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted || event === 'INITIAL_SESSION') return
      if (!authHydratedRef.current) {
        pendingAuthEvent.current = { event, session: nextSession }
        return
      }
      // Access-token refreshes preserve the user object in app state; Supabase
      // holds the refreshed token internally, so no navigation reset is needed.
      const current = nextSession
      const safeSession = isAdministratorSession(current) ? null : current
      const previous = sessionSnapshotRef.current
      if (!sameSessionPrincipal(previous, safeSession)) {
        sessionSnapshotRef.current = safeSession
        setSession(safeSession)
        if (safeSession) void verifyAccountAccess(safeSession)
        else setAccessChecking(false)
      }
      if (current && isAdministratorSession(current) && !adminEntryAllowedRef.current) void supabase.auth.signOut({ scope: 'local' })
      setAuthLoading(false)
    })
    void supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return
      authHydratedRef.current = true
      setAuthHydrated(true)
      const queued = pendingAuthEvent.current
      pendingAuthEvent.current = null
      applySession(queued && queued.event !== 'INITIAL_SESSION' ? queued.session : data.session)
      if (isAdministratorSession(queued?.session ?? data.session)) void supabase.auth.signOut({ scope: 'local' })
    }).catch((error) => {
      console.warn('Could not restore auth session:', error)
      if (mounted) { authHydratedRef.current = true; setAuthHydrated(true); setAuthLoading(false) }
    })
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void supabase.auth.getSession().then(({ data }) => {
        if (mounted && data.session && !isAdministratorSession(data.session)) { void verifyAccountAccess(data.session); void refreshJobs() }
      })
    })
    return () => { mounted = false; listener.subscription.unsubscribe(); appState.remove() }
  }, [verifyAccountAccess, refreshJobs])

  useEffect(() => {
    const userId = session?.user.id
    return () => {
      locationSubscription.current?.remove(); locationSubscription.current = null
      if (locationHeartbeat.current) clearInterval(locationHeartbeat.current)
      locationHeartbeat.current = null
      if (userId) void supabase.from('user_live_locations').update({ sharing_enabled: false, latitude: null, longitude: null, accuracy_m: null, last_seen_at: new Date(0).toISOString(), location_updated_at: null }).eq('user_id', userId)
    }
  }, [session?.user.id])

  useEffect(() => {
    if (!session || session.user.app_metadata?.role === 'admin') {
      setSavedJobIds(new Set())
      return
    }
    let active = true
    void listSavedVacancyIds().then((ids) => { if (active) setSavedJobIds(ids) }).catch((error) => console.warn('Could not load saved vacancies.', error))
    return () => { active = false }
  }, [session?.user.id])

  useEffect(() => {
    if (!session) { setJobs([]); return }
    void refreshJobs()
    void loadProfile()
    // Plan catalog is fetched on demand when the Plans panel opens; avoid an
    // extra catalog request during sign-in and duplicate loading on navigation.
    void loadEntitlement()
    void loadResumes()
  }, [session?.user.id, refreshJobs])

  async function loadProfile() {
    if (!session?.user.id) return
    const { data, error } = await supabase.from('job_profiles').select('data').eq('user_id', session.user.id).maybeSingle()
    if (error) { Alert.alert('Profile unavailable', error.message); return }
    const saved = data?.data && typeof data.data === 'object' ? data.data as Record<string, unknown> : {}
    const text = (key: string) => typeof saved[key] === 'string' ? saved[key] as string : Array.isArray(saved[key]) ? (saved[key] as unknown[]).filter((v): v is string => typeof v === 'string').join(', ') : ''
    const valueText = (value: unknown) => typeof value === 'string' ? value : ''
    const savedEducation = Array.isArray(saved.education) ? saved.education : []
    const educationEntries: EducationEntry[] = savedEducation.map((item, index) => {
      const row = item && typeof item === 'object' ? item as Record<string, unknown> : {}
      return { id: valueText(row.id) || `education-${index}-${Crypto.randomUUID()}`, level: valueText(row.level) || valueText(row.degree), course: valueText(row.course) || valueText(row.field), institution: valueText(row.institution), year: valueText(row.year) || valueText(row.passoutYear) }
    })
    if (!educationEntries.length && typeof saved.education === 'string') {
      educationEntries.push(...(saved.education as string).split(/\n/).filter(Boolean).map((line, index) => {
        const [level = '', course = '', institution = '', year = ''] = line.split('·').map((part) => part.trim())
        return { id: `education-legacy-${index}`, level, course, institution, year }
      }))
    }
    const savedExperience = Array.isArray(saved.experience) ? saved.experience : []
    const experienceRows: CompanyEntry[] = savedExperience.map((item, index) => {
      const row = item && typeof item === 'object' ? item as Record<string, unknown> : {}
      return { id: valueText(row.id) || `experience-${index}-${Crypto.randomUUID()}`, companyName: valueText(row.companyName) || valueText(row.company), role: valueText(row.role) || valueText(row.title), hq: valueText(row.hq) || valueText(row.location), startDate: valueText(row.startDate), endDate: valueText(row.endDate), duration: valueText(row.duration), description: valueText(row.description), isCurrent: row.isCurrent === true || row.current === true }
    })
    const savedCurrent = saved.currentCompany && typeof saved.currentCompany === 'object' ? saved.currentCompany as Record<string, unknown> : null
    const embeddedCurrent = experienceRows.find((item) => item.isCurrent)
    const currentCompany: CompanyEntry = savedCurrent || embeddedCurrent ? {
      id: valueText(savedCurrent?.id) || embeddedCurrent?.id || Crypto.randomUUID(),
      companyName: valueText(savedCurrent?.companyName) || embeddedCurrent?.companyName || '',
      role: valueText(savedCurrent?.role) || embeddedCurrent?.role || '',
      hq: valueText(savedCurrent?.hq) || embeddedCurrent?.hq || '',
      startDate: valueText(savedCurrent?.startDate) || embeddedCurrent?.startDate || '',
      endDate: 'Present', duration: valueText(savedCurrent?.duration) || embeddedCurrent?.duration,
      description: valueText(savedCurrent?.description) || embeddedCurrent?.description, isCurrent: true,
    } : emptyCompany()
    const previousCompanies = experienceRows.filter((item) => item !== embeddedCurrent && !item.isCurrent)
    const workStatus: 'fresher' | 'experienced' = saved.workStatus === 'fresher' || saved.workStatus === 'experienced'
      ? saved.workStatus : experienceRows.length || savedCurrent ? 'experienced' : 'fresher'
    const derivedRole = text('currentRole') || (workStatus === 'fresher' ? 'Fresher' : currentCompany.role)
    const derivedEducation = educationSummary(educationEntries) || (typeof saved.education === 'string' ? saved.education : '')
    const derivedExperience = experienceSummary(workStatus, currentCompany, previousCompanies)
    setProfile({
      ...Object.fromEntries(['full_name','phone','city','state','address','dob','gender','languages','skills','preferredRoles','currentHq','preferredHq','ctc','noticePeriod','bio'].map((key) => [key, text(key)])),
      currentRole: derivedRole, currentHq: text('currentHq') || currentCompany.hq,
      education: derivedEducation, experience: derivedExperience,
      educationEntries, workStatus, currentCompany, previousCompanies, _sourceData: saved,
    })
    const path = typeof saved.photoPath === 'string' ? saved.photoPath : ''
    setPhotoUrl(null)
    if (path) {
      const { data: photo } = await supabase.storage.from('profile-photos').createSignedUrl(path, 3600)
      setPhotoUrl(photo?.signedUrl ?? null)
    }
  }

  async function loadPlans() {
    setPlansLoading(true); setPlansError('')
    try {
      const { data, error } = await supabase.from('billing_plans').select('id,title,days,amount_paise,tagline,popular,play_product_id').eq('active', true).order('days')
      if (error) throw error
      setPlans(Array.isArray(data) ? (data as Plan[]).filter((plan) => typeof plan.id === 'string' && typeof plan.title === 'string' && Number.isFinite(Number(plan.days)) && Number(plan.days) > 0 && Number.isFinite(Number(plan.amount_paise)) && Number(plan.amount_paise) >= 0) : [])
    } catch (error) { setPlansError(error instanceof Error ? error.message : 'Plan pricing could not be loaded.') }
    finally { setPlansLoading(false) }
  }

  async function loadEntitlement() {
    if (!session?.user.id) return
    setEntitlementLoading(true); setEntitlementError('')
    try {
      const { data, error } = await supabase.from('user_accounts').select('subscribed_until').eq('user_id', session.user.id).maybeSingle()
      if (error) throw error
      setSubscribedUntil(data?.subscribed_until && new Date(data.subscribed_until).getTime() > Date.now() ? data.subscribed_until : null)
    } catch (error) { setEntitlementError(error instanceof Error ? error.message : 'Pass status could not be synced.') }
    finally { setEntitlementLoading(false) }
  }

  async function submitAuth() {
    setAuthBusy(true); setAuthError('')
    try {
      if (authMode === 'reset') {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: 'https://medrepconnect.in/' })
        if (error) throw error
        setAuthError('If this email belongs to an account, a password reset link has been sent.')
      } else {
        const result = authMode === 'signin'
          ? await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password })
          : await supabase.auth.signUp({ email: email.trim().toLowerCase(), password, options: { data: { name: fullName.trim() } } })
        if (result.error) throw result.error
        if (authMode === 'signin' && isAdministratorSession(result.data.session)) {
          await supabase.auth.signOut({ scope: 'local' })
          throw new Error('Invalid email or password.')
        }
        if (authMode === 'signup' && !result.data.session) setAuthError('Check your email to confirm your account, then sign in.')
      }
    } catch (error) { setAuthError(error instanceof Error ? error.message : 'Sign-in failed. Please try again.') }
    finally { setAuthBusy(false) }
  }

  async function pickProfilePhoto() {
    if (!session?.user.id) return
    const selected = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1,1], quality: 0.86 })
    if (selected.canceled || !selected.assets?.[0]) return
    const asset = selected.assets[0]
    const mime = asset.mimeType || 'image/jpeg'
    const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg'
    if (!['image/jpeg','image/png','image/webp'].includes(mime) || (asset.fileSize ?? 0) > 5*1024*1024) { Alert.alert('Photo not supported','Choose a JPG, PNG or WEBP image under 5 MB.'); return }
    const path = `${session.user.id}/${Crypto.randomUUID()}.${ext}`
    setPhotoBusy(true)
    try {
      const bytes = await new File(asset.uri).arrayBuffer()
      const { error } = await supabase.storage.from('profile-photos').upload(path, bytes, { contentType: mime, upsert: false, cacheControl: '3600' })
      if (error) throw error
      const { data, error: urlError } = await supabase.storage.from('profile-photos').createSignedUrl(path, 3600)
      if (urlError || !data?.signedUrl) { await supabase.storage.from('profile-photos').remove([path]); throw urlError ?? new Error('Photo preview could not be created.') }
      setPhotoUrl(data.signedUrl)
      setProfile((current)=>({...current,photoPath:path}))
      Alert.alert('Photo ready','Save your profile to keep this photo. The previous photo is removed after the profile save succeeds.')
    } catch (error) { Alert.alert('Photo upload failed',error instanceof Error?error.message:'Please try again.') }
    finally { setPhotoBusy(false) }
  }

  async function loadResumes() {
    const { data, error } = await supabase.from('resume_documents').select('id,file_name,mime_type,size_bytes,storage_path,uploaded_at,expires_at').order('uploaded_at', { ascending: false }).limit(20)
    if (error) Alert.alert('Resumes unavailable', error.message)
    else setResumes(Array.isArray(data) ? data as ResumeRecord[] : [])
  }

  async function pickResume() {
    if (!session?.user.id) return
    const result = await DocumentPicker.getDocumentAsync({ type: ['application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document'], copyToCacheDirectory: true, multiple: false })
    if (result.canceled || !result.assets?.[0]) return
    const asset = result.assets[0]
    const extension = asset.name.split('.').pop()?.toLowerCase()
    if (!['pdf','doc','docx'].includes(extension ?? '')) { Alert.alert('Unsupported file','Choose a PDF, DOC or DOCX resume.'); return }
    if ((asset.size ?? 0) > 2_097_152) { Alert.alert('File is too large','Resume uploads must be under 2 MB.'); return }
    const mime = extension === 'pdf' ? 'application/pdf' : extension === 'doc' ? 'application/msword' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    const id = Crypto.randomUUID()
    const path = `${session.user.id}/${id}`
    setResumeBusy(true)
    try {
      const bytes = await new File(asset.uri).arrayBuffer()
      const { error: uploadError } = await supabase.storage.from('resumes').upload(path, bytes, { contentType: mime, upsert: false, cacheControl: 'no-store' })
      if (uploadError) throw uploadError
      const { error: rowError } = await supabase.from('resume_documents').insert({ id, user_id: session.user.id, file_name: asset.name.slice(0,160), mime_type: mime, size_bytes: asset.size ?? bytes.byteLength, storage_path: path })
      if (rowError) { await supabase.storage.from('resumes').remove([path]); throw rowError }
      await loadResumes()
      Alert.alert('Resume uploaded','Your resume is stored privately and only you can open it.')
    } catch (error) { Alert.alert('Resume upload failed',error instanceof Error?error.message:'Please try again.') }
    finally { setResumeBusy(false) }
  }

  async function openResume(resume: ResumeRecord) {
    const { data, error } = await supabase.storage.from('resumes').createSignedUrl(resume.storage_path, 300, { download: resume.file_name })
    if (error || !data?.signedUrl) { Alert.alert('Resume unavailable',error?.message ?? 'A private download link could not be created.'); return }
    try { await Linking.openURL(data.signedUrl) }
    catch { Alert.alert('Could not open resume', 'Install a compatible document viewer and try again.') }
  }

  async function removeResume(resume: ResumeRecord) {
    Alert.alert('Delete resume',`Remove ${resume.file_name} from your private profile?`,[{text:'Cancel',style:'cancel'},{text:'Delete',style:'destructive',onPress:()=>{void (async()=>{
      setResumeBusy(true)
      const { error } = await supabase.from('resume_documents').delete().eq('id',resume.id)
      if (error) Alert.alert('Could not delete',error.message)
      else { await supabase.storage.from('resumes').remove([resume.storage_path]); setResumes((rows)=>rows.filter((item)=>item.id!==resume.id)) }
      setResumeBusy(false)
    })()}}])
  }

  async function saveProfile() {
    if (!session?.user.id) return
    setProfileBusy(true)
    const { _sourceData, education: _education, experience: _experience, educationEntries = [], workStatus = 'fresher', currentCompany = emptyCompany(), previousCompanies = [], ...fields } = profile
    const educationValue = educationEntries.filter((entry) => entry.level || entry.course || entry.institution || entry.year).map((entry) => ({
      id: entry.id, degree: entry.level, level: entry.level, field: entry.course, course: entry.course, institution: entry.institution, year: entry.year,
    }))
    const hasCurrentCompany = Boolean(currentCompany.companyName || currentCompany.role || currentCompany.hq || currentCompany.startDate)
    const currentValue = workStatus === 'experienced' && hasCurrentCompany ? {
      id: currentCompany.id, title: currentCompany.role, role: currentCompany.role, company: currentCompany.companyName,
      companyName: currentCompany.companyName, hq: currentCompany.hq, startDate: currentCompany.startDate, endDate: 'Present',
      duration: companyDurationMonths(currentCompany, true) === null ? currentCompany.duration ?? '' : formatDuration(resolvedCompanyMonths(currentCompany, true)), description: currentCompany.description ?? '', isCurrent: true,
    } : null
    const previousValues = workStatus === 'experienced' ? previousCompanies.filter((entry) => entry.companyName || entry.role || entry.hq || entry.startDate || entry.endDate).map((entry) => ({
      id: entry.id, title: entry.role, role: entry.role, company: entry.companyName, companyName: entry.companyName,
      hq: entry.hq, startDate: entry.startDate, endDate: entry.endDate,
      duration: resolvedCompanyMonths(entry) === null ? entry.duration ?? '' : formatDuration(resolvedCompanyMonths(entry)),
      description: entry.description ?? '', isCurrent: false,
    })) : []
    const experienceValue = [...(currentValue ? [currentValue] : []), ...previousValues]
    const roleForSave = workStatus === 'fresher' ? 'Fresher' : currentCompany.role.trim() || fields.currentRole || ''
    const educationText = educationSummary(educationEntries)
    const experienceText = experienceSummary(workStatus, currentCompany, previousCompanies)
    const savedData: Record<string, unknown> = {
      ...(_sourceData ?? {}), ...fields, email: session.user.email ?? '', tagline: 'Job Seeker',
      languages: (profile.languages ?? '').split(/[,;\n]/).map((v) => v.trim()).filter(Boolean),
      skills: (profile.skills ?? '').split(/[,;\n]/).map((v) => v.trim()).filter(Boolean),
      preferredRoles: (profile.preferredRoles ?? '').split(/[,;\n]/).map((v) => v.trim()).filter(Boolean),
      currentRole: roleForSave, currentHq: workStatus === 'experienced' ? currentCompany.hq.trim() : '',
      workStatus, currentCompany: currentValue ? { ...currentCompany, endDate: 'Present', isCurrent: true } : null,
      education: educationValue, experience: experienceValue,
    }
    const { error } = await supabase.from('job_profiles').upsert({
      user_id: session.user.id, email: session.user.email ?? '', data: savedData, updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' })
    setProfileBusy(false)
    if (!error) {
      if (typeof _sourceData?.photoPath === 'string' && _sourceData.photoPath && _sourceData.photoPath !== profile.photoPath) await supabase.storage.from('profile-photos').remove([_sourceData.photoPath])
      setProfile((current)=>({...current,currentRole:roleForSave,currentHq:workStatus === 'experienced' ? currentCompany.hq.trim() : '',education:educationText,experience:experienceText,_sourceData:savedData}))
    }
    Alert.alert(error ? 'Profile not saved' : 'Saved', error?.message ?? 'Your profile is saved to your account.')
  }


  async function watchContactUnlock(job: Vacancy) {
    if (!session?.user.id || rewardBusyJobId) return
    // Re-check the live paid entitlement before ever opening a rewarded video.
    const { data: account, error: entitlementCheckError } = await supabase.from('user_accounts')
      .select('subscribed_until').eq('user_id', session.user.id).maybeSingle()
    if (entitlementCheckError) { Alert.alert('Access could not be checked', 'Reconnect and try again.'); return }
    if (account?.subscribed_until && new Date(account.subscribed_until).getTime() > Date.now()) {
      try {
        const fresh = await loadVacancies()
        setJobs(fresh)
        setSelectedJob(fresh.find((item) => item.id === job.id) ?? job)
      } catch { Alert.alert('Contacts unavailable', 'Your pass is active, but contact details could not be refreshed. Try again shortly.') }
      return
    }
    setRewardBusyJobId(job.id)
    const outcome = await watchRewardedUnlock(session.user.id, job.id)
    if (!outcome.ok) { setRewardBusyJobId(null); Alert.alert('Video unavailable', outcome.error ?? 'No rewarded video is available.'); return }
    Alert.alert('Checking unlock', 'The video finished. Waiting for the server to verify the reward…')
    let confirmed = false
    for (let attempt = 0; attempt < 8; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1500))
      try {
        const fresh = await loadVacancies()
        setJobs(fresh)
        const updated = fresh.find((item) => item.id === job.id)
        if (updated?.contactUnlocked) { confirmed = true; setSelectedJob(updated); break }
      } catch { /* retry while the server-side reward callback settles */ }
    }
    setRewardBusyJobId(null)
    Alert.alert(confirmed ? 'Contacts unlocked' : 'Still verifying', confirmed ? 'Hiring contact details are unlocked.' : 'The reward has not appeared yet. Reopen this job in a moment; do not watch another video for the same reward.')
  }

  async function toggleSavedJob(job: Vacancy) {
    const saving = !savedJobIds.has(job.id)
    try {
      await setVacancySaved(job.id, saving)
      setSavedJobIds((current) => {
        const next = new Set(current)
        if (saving) next.add(job.id)
        else next.delete(job.id)
        return next
      })
      Alert.alert(saving ? 'Job saved' : 'Job removed', saving ? 'This vacancy is saved to your account.' : 'This vacancy was removed from saved jobs.')
    } catch (error) {
      Alert.alert('Could not update saved jobs', error instanceof Error ? error.message : 'Please try again.')
    }
  }

  async function openApplications() {
    setPanelBusy(true)
    const { data, error } = await supabase.rpc('list_my_applications')
    setPanelBusy(false)
    if (error) Alert.alert('Applications unavailable', error.message)
    else setApplications(Array.isArray(data) ? data as NativeApplication[] : [])
  }

  async function openAppliedJob(application: NativeApplication) {
    const matchJob = (items: Vacancy[]) => items.find((job) => {
      if (application.jobId) return job.id === application.jobId
      const sameTitle = job.title.trim().toLowerCase() === application.jobTitle.trim().toLowerCase()
      const sameCompany = !application.company || !job.company || job.company.trim().toLowerCase() === application.company.trim().toLowerCase()
      return sameTitle && sameCompany
    })
    let match = matchJob(jobs)
    if (!match) {
      try {
        const refreshed = await loadVacancies()
        setJobs(refreshed)
        match = matchJob(refreshed)
      } catch {
        Alert.alert('Job unavailable', 'Could not load this vacancy right now. Try again shortly.')
        return
      }
    }
    if (!match) {
      Alert.alert('Job unavailable', 'This vacancy is no longer active or visible in the job feed.')
      return
    }
    setSelectedJob(match)
  }

  async function openRequests() {
    setPanelBusy(true)
    const { data, error } = await supabase.from('support_requests').select('id,kind,subject,message,details,status,admin_reply,created_at').order('created_at', { ascending: false }).limit(100)
    setPanelBusy(false)
    if (error) Alert.alert('Tickets unavailable', error.message)
    else setRequests(Array.isArray(data) ? data as NativeRequest[] : [])
  }

  async function openNotifications() {
    setAccountPanel('notifications'); setPanelBusy(true)
    const [{ data, error }, { data: auth }] = await Promise.all([
      supabase.rpc('list_visible_notifications'), supabase.auth.getUser(),
    ])
    if (!error && Array.isArray(data)) setNotifications(data.filter((row): row is Record<string, unknown> => Boolean(row && typeof row === 'object')).map((row) => ({
      id: String(row.id ?? ''), title: String(row.title ?? 'Update'), body: String(row.body ?? ''),
      type: String(row.type ?? 'update'), createdAt: typeof row.createdAt === 'number' ? row.createdAt : 0,
      from: String(row.from ?? 'MedRep Connect Pro'),
    })))
    if (auth.user) await supabase.from('notification_state').upsert({ user_id: auth.user.id, read_since: Date.now(), updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
    setPanelBusy(false)
    if (error) Alert.alert('Notifications unavailable', error.message)
  }

  async function refreshCurrentView() {
    setRefreshing(true)
    try {
      if (accountPanel === 'notifications') await openNotifications()
      else if (tab === 'applications') await openApplications()
      else if (accountPanel === 'support') await openRequests()
      else if (accountPanel === 'plans') await Promise.all([loadPlans(), loadEntitlement()])
      else if (accountPanel === 'profile') await Promise.all([loadProfile(), loadResumes()])
      else if (tab === 'account') { await Promise.all([loadProfile(), loadResumes(), loadEntitlement()]) }
      else await refreshJobs()
    } finally { setRefreshing(false) }
  }

  async function submitSupportTicket(subject: string, category: string, message: string) {
    const { data: auth } = await supabase.auth.getUser()
    if (!auth.user) { Alert.alert('Sign in required', 'Sign in to submit a support ticket.'); return false }
    if (subject.trim().length < 3 || message.trim().length < 10) { Alert.alert('Check ticket details', 'Enter a subject (at least 3 characters) and description (at least 10 characters).'); return false }
    const { error } = await supabase.rpc('create_support_request', {
      p_kind: 'support', p_subject: subject.trim().slice(0,160),
      p_message: message.trim().slice(0,4000), p_reason_code: null, p_payment_id: null,
      p_details: { category, name: profile.full_name || auth.user.user_metadata?.name || '', accountEmail: auth.user.email ?? '', phone: profile.phone ?? '', city: profile.city ?? '', client: 'MedRep Connect Pro' },
    })
    if (error) { Alert.alert('Ticket submission failed', error.message); return false }
    await openRequests()
    Alert.alert('Ticket raised', 'Your request is saved. Track its status and admin replies in Support.')
    return true
  }

  async function submitSuggestion() {
    if (!session) return
    const category = isVacancyCategory(suggest.category) ? suggest.category : VACANCY_CATEGORIES[0]
    const fields = CATEGORY_FIELDS[category]
    const values = suggest.values
    const errors: Record<string, string> = {}
    for (const field of [...UNIVERSAL_REQUIRED, ...fields.required]) {
      const value = (values[field.key] ?? '').trim()
      if (!value) errors[field.key] = `Enter ${field.label.toLowerCase()}.`
      if (field.key === 'phone' && value && !/^[6-9]\d{9}$/.test(formatMobile(value))) errors.phone = 'Enter a valid 10-digit Indian mobile.'
    }
    for (const field of [...UNIVERSAL_OPTIONAL, ...fields.optional]) {
      if (field.kind === 'email' && values[field.key]?.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values[field.key].trim())) errors[field.key] = 'Enter a valid email.'
    }
    setSuggestErrors(errors)
    if (Object.keys(errors).length) return
    setSuggestBusy(true)
    const cleaned = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, key === 'phone' ? formatMobile(value) : value.trim()]))
    const { error } = await supabase.rpc('submit_public_vacancy', { p_fields: { category, ...cleaned } })
    setSuggestBusy(false)
    if (error) Alert.alert('Could not submit', error.message)
    else {
      setSuggestOpen(false)
      setSuggest({ category: VACANCY_CATEGORIES[0], values: {} })
      setSuggestErrors({})
      Alert.alert('Vacancy published', 'Your vacancy is now live and visible to job seekers.')
    }
  }

  async function startApplication(job: Vacancy, destination: string, channel: 'whatsapp' | 'email' | 'call', contactName: string) {
    // A visible contact row is not authorization: re-read the Supabase RPC at
    // tap time so an expired unlock cannot open a message composer.
    const { data: liveJobs, error: accessError } = await supabase.rpc('list_visible_jobs')
    const liveJob = Array.isArray(liveJobs) ? (liveJobs as Vacancy[]).find((item) => item.id === job.id) : undefined
    if (accessError || !liveJob?.contactUnlocked) {
      if (liveJob) { setJobs((current) => current.map((item) => item.id === liveJob.id ? liveJob : item)); setSelectedJob(liveJob) }
      else if (accessError) setSelectedJob(null)
      Alert.alert('Contacts locked', accessError ? 'Contact access could not be checked. Reconnect and try again.' : 'Unlock this job’s contact details before applying.')
      return
    }
    if (channel === 'call') {
      const digits = formatMobile(destination)
      if (!/^[6-9]\d{9}$/.test(digits)) { Alert.alert('Invalid contact', 'This hiring contact number cannot be dialed.'); return }
      try { await Linking.openURL(`tel:+91${digits}`) }
      catch { Alert.alert('Could not open phone', 'Allow the phone app to open and try again.'); return }
      const { error } = await supabase.rpc('record_application', { p_payload: {
        jobId: job.id, jobTitle: job.title, company: job.company, manager: contactName,
        channel: 'call', to: `+91${digits}`, applicantName: profile.full_name || 'Job seeker',
        subject: `Call regarding ${job.title}`, body: 'Call initiated from MedRep Connect Pro.',
        location: job.location, hq: job.hq, salary: job.salary, experience: job.experience,
      } })
      if (error) Alert.alert('Call opened', 'The phone dialer opened, but this call could not be added to application history.')
      return
    }
    const educationComplete = (profile.educationEntries ?? []).some((entry) => Boolean(entry.level.trim() && entry.course.trim() && entry.institution.trim() && entry.year.trim())) || (profile.education ?? '').split('\n').some((line) => line.split('·').slice(0,3).every((part) => part.trim().length > 0))
    const missing = [
      !profile.full_name?.trim() && 'full name',
      !/^[6-9]\d{9}$/.test(formatMobile(profile.phone)) && 'a valid mobile number',
      !profile.city?.trim() && 'city', !profile.state?.trim() && 'state',
      !profile.languages?.split(/[,;\n]/).some((item) => item.trim()) && 'at least one language',
      !profile.skills?.split(/[,;\n]/).some((item) => item.trim()) && 'at least one skill',
      !profile.preferredRoles?.split(/[,;\n]/).some((item) => item.trim()) && 'a preferred role',
      !profile.currentRole?.trim() && 'a current role or fresher status',
      !educationComplete && 'education (degree · institution · year)',
      (profile.bio?.trim().length ?? 0) < 20 && 'a profile summary of at least 20 characters',
    ].filter(Boolean)
    if (missing.length) { setTab('account'); setAccountPanel('profile'); Alert.alert('Complete your profile', `Add ${missing.join(', ')} before applying.`); return }
    const subject = `Application for ${job.title} at ${job.company || 'the advertised company'} – ${profile.full_name}`
    const latestResume = resumes[0]
    let resumeLink = ''
    if (latestResume) {
      const { data: signed, error: resumeError } = await supabase.storage.from('resumes').createSignedUrl(latestResume.storage_path, 3600)
      if (!resumeError && signed?.signedUrl) resumeLink = signed.signedUrl
      else Alert.alert('Resume link unavailable', 'Your application will open without a resume link. You can still attach your resume manually.')
    }
    const totalExperience = profile.experience?.trim() || 'Not specified'
    const roleStatus = profile.currentRole?.trim() || (/fresher/i.test(totalExperience) ? 'Fresher' : 'Not specified')
    const appLink = 'https://play.google.com/store/apps/details?id=in.medrepconnect.app'
    const body = [
      'Dear Sir/Madam,', '',
      `I am applying for ${job.title} at ${job.company || 'your organization'}.`,
      `Location: ${job.location || 'Not specified'} · HQ: ${job.hq || profile.preferredHq || 'Not specified'}`,
      `Salary: ${job.salary || 'Not specified'} · Experience: ${job.experience || totalExperience}`,
      job.description ? `
Job description: ${job.description}` : '', '',
      'Candidate profile',
      `Full Name: ${profile.full_name}`,
      `Phone: +91 ${formatMobile(profile.phone)}`,
      `Email: ${session?.user.email ?? ''}`,
      `Current Role / Status: ${roleStatus}`,
      `Total Experience: ${totalExperience}`,
      `Current HQ: ${profile.currentHq?.trim() || 'Not specified'}`,
      `Preferred HQ: ${profile.preferredHq?.trim() || job.hq || profile.city || 'Not specified'}`,
      `Education: ${profile.education?.trim() || 'Not specified'}`,
      resumeLink ? `Resume link: ${resumeLink}` : '',
      '', 'Thank you for your time and consideration.', `Regards, ${profile.full_name}`,
      '', `MedRep Connect Pro app: ${appLink}`,
      'Founder: M Divakar Reddy',
    ].filter(Boolean).join('\n')
    const to = channel === 'whatsapp' ? whatsappNumber(destination) : destination.trim()
    if (!to) { Alert.alert('Invalid contact','This hiring contact is not available for the selected channel.'); return }
    const href = channel === 'whatsapp'
      ? `https://api.whatsapp.com/send?phone=${to}&text=${encodeURIComponent(body)}`
      : `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
    try { await Linking.openURL(href) }
    catch { Alert.alert('Could not open app','Install WhatsApp or an email app, then try again.'); return }
    const { error } = await supabase.rpc('record_application', { p_payload: {
      jobId: job.id, jobTitle: job.title, company: job.company, manager: contactName, channel, to, location: job.location, hq: job.hq, salary: job.salary, experience: job.experience, description: job.description,
      applicantName: profile.full_name, applicantEmail: session?.user.email ?? '', subject, body,
      resumeDocumentId: resumes[0]?.id, resumeFileName: resumes[0]?.file_name, sentAt: Date.now(),
    } })
    if (error) Alert.alert('Application opened', 'Your email or WhatsApp composer is ready, but this attempt could not be added to application history yet.')
  }

  const headerTitle = accountPanel === 'notifications' ? 'Notifications'
    : accountPanel === 'profile' ? 'Your profile'
    : accountPanel === 'support' ? 'Support'
    : accountPanel === 'plans' ? 'Passes & pricing'
    : accountPanel === 'myVacancies' ? 'My vacancies'
    : accountPanel === 'savedJobs' ? 'Saved jobs'
    : accountPanel === 'privacy' ? 'Privacy Policy'
    : accountPanel === 'terms' ? 'Terms & Conditions'
    : tab === 'priority' ? 'Priority jobs'
    : tab === 'applications' ? 'Applied jobs'
    : tab === 'account' ? 'Account'
    : 'Find jobs'

  const visibleJobs = useMemo(() => {
    const query = search.trim().toLowerCase()
    return jobs.filter((job) => (tab !== 'priority' || job.pinned)
      && (!query || [job.title, job.rolePosition, job.company, job.location, job.hq, job.division].some((value) => value?.toLowerCase().includes(query)))
      && matchesJobFilters(job, jobFilters))
  }, [jobs, search, jobFilters, tab])

  // Restore the local session before rendering, but do not hold the whole app
  // behind a second network round-trip. Account-access verification continues
  // in the background; a blocked or unverifiable account still switches to the
  // restricted screen, and server RPC/RLS checks remain authoritative.
  if (!authHydrated || authLoading) return <SafeAreaProvider><SafeAreaView style={s.center} edges={['top','bottom','left','right']}><ActivityIndicator size="large" color={C.brand} /><Text style={s.muted}>Restoring your session…</Text></SafeAreaView></SafeAreaProvider>
  if (accountBlocked) return <SafeAreaProvider><ExpoStatusBar style="dark"/><SafeAreaView style={[s.authPage, { padding: 24 }]} edges={['top','bottom','left','right']}><View style={[s.jobCard, { width: '100%', maxWidth: 480, alignSelf: 'center', gap: 14 }]}><Ionicons name="lock-closed" size={38} color={C.brand}/><Text style={s.screenTitle}>Account access restricted</Text><Text style={s.bodyText}>{accountBlocked.reason}</Text><Text style={s.muted}>If you believe this is a mistake, contact MedRep Connect support.</Text><Pressable onPress={() => void Linking.openURL('mailto:akhildivakara@gmail.com?subject=Account%20access%20support')} style={s.primaryButton}><Text style={s.primaryButtonText}>Contact support</Text></Pressable><Pressable onPress={() => { accountBlockedRef.current = false; setAccountBlocked(null); setSession(null); void supabase.auth.signOut({ scope: 'local' }) }} style={{ alignItems: 'center', paddingVertical: 12, borderWidth: 1, borderColor: C.line, borderRadius: 13 }}><Text style={{ color: C.ink, fontWeight: '800' }}>Sign out</Text></Pressable></View></SafeAreaView></SafeAreaProvider>
  if (adminPortal) return <SafeAreaProvider><ExpoStatusBar style="dark"/><AdminPortal onClose={() => { adminEntryAllowedRef.current = false; setAdminPortal(false) }}/></SafeAreaProvider>
  if (!session) return <SafeAreaProvider><ExpoStatusBar style="dark" /><AuthScreen {...{ authMode, setAuthMode, email, setEmail, password, setPassword, fullName, setFullName, authBusy, authError, submitAuth }} onOpenAdmin={() => { adminEntryAllowedRef.current = true; setAdminPortal(true) }} /></SafeAreaProvider>

  return <SafeAreaProvider>
    <ExpoStatusBar style="dark" />
    <SafeAreaView style={s.app} edges={['top', 'bottom', 'left', 'right']}>
      <View style={s.header}>
        {accountPanel !== 'main' ? <Pressable onPress={() => setAccountPanel('main')} style={s.iconButton} accessibilityLabel="Back"><Ionicons name="arrow-back" size={20} color={C.ink} /></Pressable> : null}
        <Image source={require('./assets/icon.png')} style={s.brandMark} accessibilityLabel="MedRep Connect Pro logo" />
        <View style={{ flex: 1, minWidth: 0 }}><Text style={s.brandName} numberOfLines={1}>{headerTitle}</Text></View>
        {accountPanel === 'main' && tab === 'home' && <Pressable onPress={() => setSuggestOpen(true)} style={s.headerAction}><Ionicons name="add" size={19} color={C.brand} /><Text style={s.headerActionText}>Post vacancy</Text></Pressable>}
        {accountPanel === 'main' && <Pressable onPress={() => void openNotifications()} style={s.iconButton} accessibilityLabel="Notifications"><Ionicons name="notifications-outline" size={20} color={C.ink} /></Pressable>}
        {<Pressable disabled={refreshing || jobsLoading} onPress={() => void refreshCurrentView()} style={s.iconButton} accessibilityLabel="Refresh current screen">{refreshing || jobsLoading ? <ActivityIndicator size="small" color={C.brand} /> : <Ionicons name="refresh" size={20} color={C.ink} />}</Pressable>}
      </View>
      <View style={[s.content, { maxWidth: contentMax }]}>
        {accountPanel === 'notifications' && <NotificationsScreen rows={notifications} loading={panelBusy} onRefresh={() => void openNotifications()} />}
        {accountPanel === 'main' && (tab === 'home' || tab === 'priority') ? <JobsScreen {...{ tab, jobs, visibleJobs, savedJobIds, onToggleSaved: toggleSavedJob, jobsLoading, jobsError, refreshing, search, setSearch, jobFilters, setJobFilters, setRefreshing, refreshJobs, onSelect: setSelectedJob }} /> : null}
        {accountPanel === 'main' && tab === 'applications' && <ApplicationsPanel rows={applications} loading={panelBusy} onRefresh={() => void openApplications()} onOpenJob={(application) => { void openAppliedJob(application) }} />}
        {accountPanel === 'main' && tab === 'account' && <AccountHub email={session.user.email ?? ''} name={profile.full_name || ''} photoUrl={photoUrl} subscribedUntil={subscribedUntil} onProfile={() => setAccountPanel('profile')} onMyVacancies={() => setAccountPanel('myVacancies')} onSavedJobs={() => setAccountPanel('savedJobs')} onSupport={() => { setAccountPanel('support'); void openRequests() }} onPlans={() => { setAccountPanel('plans'); void Promise.all([loadPlans(), loadEntitlement()]) }} onPrivacy={() => setAccountPanel('privacy')} onTerms={() => setAccountPanel('terms')} onSignOut={() => { void supabase.auth.signOut() }} />}
        {accountPanel === 'myVacancies' && tab === 'account' && <MyPostedVacanciesScreen onChanged={() => { void refreshJobs() }} />}
        {accountPanel === 'savedJobs' && tab === 'account' && <SavedJobsPanel jobs={jobs} savedJobIds={savedJobIds} onToggleSaved={toggleSavedJob} onSelect={setSelectedJob} />}
        {accountPanel === 'profile' && tab === 'account' && <AccountScreen {...{ profile, setProfile, saveProfile, profileBusy, onSignOut: () => { void supabase.auth.signOut() }, email: session.user.email ?? '', resumes, resumeBusy, photoUrl, photoBusy, onPickPhoto: pickProfilePhoto, onUploadResume: pickResume, onOpenResume: openResume, onRemoveResume: removeResume, locationSharing, locationShareBusy, sharedCoordinates, onStartLocationSharing: () => { void startLocationSharing() }, onStopLocationSharing: () => { void stopLocationSharing() } }} />}
        {accountPanel === 'support' && tab === 'account' && <SupportScreen rows={requests} loading={panelBusy} onRefresh={() => void openRequests()} onCreate={submitSupportTicket} />}
        {accountPanel === 'plans' && tab === 'account' && <PlansScreen plans={plans} loading={plansLoading || entitlementLoading} error={plansError} entitlementError={entitlementError} userId={session.user.id} subscribedUntil={subscribedUntil} onActivated={() => { void refreshJobs(); void loadEntitlement() }} />}
        {accountPanel === 'privacy' && tab === 'account' && <LegalPage kind="privacy" />}
        {accountPanel === 'terms' && tab === 'account' && <LegalPage kind="terms" />}
      </View>
      <NativeContentAds enabled={accountPanel === 'main' && ['home','priority','applications','account'].includes(tab)} />
      <View style={s.tabBar}>{TABS.map((item) => <Pressable key={item.id} onPress={() => { setAccountPanel('main'); setTab(item.id); if (item.id === 'applications') void openApplications() }} style={s.tabItem}><Ionicons name={item.icon} size={20} color={tab === item.id ? C.brand : C.muted} /><Text style={[s.tabText, tab === item.id && s.tabTextActive]}>{item.label}</Text></Pressable>)}</View>
    </SafeAreaView>
    <JobSheet job={selectedJob} onClose={() => setSelectedJob(null)} onApply={startApplication} onWatchAd={watchContactUnlock} adBusy={Boolean(selectedJob && rewardBusyJobId === selectedJob.id)} onViewPlans={() => { setSelectedJob(null); setTab('account'); setAccountPanel('plans'); void Promise.all([loadPlans(), loadEntitlement()]) }}  />
    <SuggestionSheet open={suggestOpen} data={suggest} setData={setSuggest} errors={suggestErrors} busy={suggestBusy} onClose={() => setSuggestOpen(false)} onSubmit={submitSuggestion} />
  </SafeAreaProvider>
}

function AuthScreen(props: {
  authMode: AuthMode; setAuthMode: (value: AuthMode) => void; email: string; setEmail: (value: string) => void;
  password: string; setPassword: (value: string) => void; fullName: string; setFullName: (value: string) => void;
  authBusy: boolean; authError: string; submitAuth: () => void; onOpenAdmin: () => void
}) {
  const logoTapCount = useRef(0)
  const logoTapTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    logoTapCount.current = 0
    if (logoTapTimer.current) clearTimeout(logoTapTimer.current)
    logoTapTimer.current = null
  }, [props.authMode])
  useEffect(() => () => { if (logoTapTimer.current) clearTimeout(logoTapTimer.current) }, [])
  function onLogoTap() {
    if (props.authMode !== 'signin') return
    logoTapCount.current += 1
    if (logoTapTimer.current) clearTimeout(logoTapTimer.current)
    if (logoTapCount.current > 5) {
      logoTapCount.current = 0
      logoTapTimer.current = null
      props.onOpenAdmin()
      return
    }
    // Give mobile users enough time to make six deliberate taps without
    // the hidden admin gesture timing out between taps.
    logoTapTimer.current = setTimeout(() => { logoTapCount.current = 0; logoTapTimer.current = null }, 5000)
  }
  return <SafeAreaView style={s.authPage} edges={['top','bottom','left','right']}><KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.authWrap}>
    <ScrollView contentContainerStyle={s.authScroll} keyboardShouldPersistTaps="handled">
      <View style={s.authHero}><Pressable onPress={onLogoTap} hitSlop={18} pressRetentionOffset={18} accessibilityRole="button" accessibilityLabel="MedRep Connect Pro logo"><Image source={require('./assets/icon.png')} style={s.heroLogo} accessibilityLabel="MedRep Connect Pro logo" /></Pressable><Text style={s.heroTitle}>MedRep Connect Pro</Text><Text style={s.heroText}>Discover trusted opportunities, connect with hiring teams and keep your profile ready to apply.</Text></View>
      <View style={s.authCard}>{props.authMode !== 'reset' ? <View style={s.authToggle}><Pressable onPress={() => props.setAuthMode('signin')} style={[s.toggleItem, props.authMode === 'signin' && s.toggleActive]}><Text style={[s.toggleText, props.authMode === 'signin' && s.toggleTextActive]}>Sign in</Text></Pressable><Pressable onPress={() => props.setAuthMode('signup')} style={[s.toggleItem, props.authMode === 'signup' && s.toggleActive]}><Text style={[s.toggleText, props.authMode === 'signup' && s.toggleTextActive]}>Create account</Text></Pressable></View> : <Text style={s.cardTitle}>Reset your password</Text>}
        {props.authMode === 'signup' && <Field label="Your name" value={props.fullName} onChangeText={props.setFullName} placeholder="Full name" />}
        <Field label="Email address" value={props.email} onChangeText={props.setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" />
        {props.authMode !== 'reset' && <Field label="Password" value={props.password} onChangeText={props.setPassword} placeholder="At least 6 characters" secureTextEntry />}
        {props.authError ? <Text style={s.errorText}>{props.authError}</Text> : null}
        <PrimaryButton title={props.authBusy ? 'Please wait…' : props.authMode === 'signin' ? 'Sign in' : props.authMode === 'signup' ? 'Create account' : 'Send reset link'} onPress={props.submitAuth} disabled={props.authBusy} />
        {props.authMode === 'signin' ? <Pressable onPress={() => props.setAuthMode('reset')}><Text style={s.linkText}>Forgot password?</Text></Pressable> : <Pressable onPress={() => props.setAuthMode('signin')}><Text style={s.linkText}>Back to sign in</Text></Pressable>}
        <Text style={s.smallCenter}>Your profile and application history stay linked to your account.</Text>
      </View>
      <Text style={s.authFoot}>MEDREP CONNECT PRO  ·  JOBS THAT MOVE YOU FORWARD</Text>
      <Text style={[s.smallCenter, { marginTop: -8 }]}>Founded by M DIVAKAR REDDY</Text>
      <Text accessibilityLabel={`App version ${APP_VERSION_LABEL}`} style={[s.smallCenter, { marginTop: 4 }]}>{APP_VERSION_LABEL}</Text>
    </ScrollView>
  </KeyboardAvoidingView></SafeAreaView>
}

function JobsScreen(props: {
  tab: TabKey; jobs: Vacancy[]; visibleJobs: Vacancy[]; savedJobIds: ReadonlySet<string>; onToggleSaved: (job: Vacancy) => void; jobsLoading: boolean; jobsError: string; refreshing: boolean; search: string; setSearch: (v: string) => void;
  jobFilters: JobFilterSelection; setJobFilters: React.Dispatch<React.SetStateAction<JobFilterSelection>>; setRefreshing: (v: boolean) => void; refreshJobs: () => void; onSelect: (job: Vacancy) => void
}) {
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [draftFilters, setDraftFilters] = useState<JobFilterSelection>(props.jobFilters)
  function openFilters() { setDraftFilters(props.jobFilters); setFiltersOpen(true) }
  function applyFilters() { props.setJobFilters(draftFilters); setFiltersOpen(false) }
  function resetFilters() { setDraftFilters(EMPTY_JOB_FILTERS); props.setJobFilters(EMPTY_JOB_FILTERS); setFiltersOpen(false) }
  return <View style={{ flex: 1, minHeight: 0 }}>
    <View style={[s.titleRow,{marginBottom:8,paddingTop:4,minHeight:28}]}><View><Text style={s.screenSub}>{props.visibleJobs.length} verified opening{props.visibleJobs.length === 1 ? '' : 's'}</Text></View><View style={s.livePill}><View style={s.liveDot} /><Text style={s.liveText}>LIVE</Text></View></View>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View style={[s.searchBox, { flex: 1, minWidth: 0 }]}><Ionicons name="search" size={19} color={C.muted} /><TextInput value={props.search} onChangeText={props.setSearch} placeholder="Search roles, companies, cities" placeholderTextColor="#94a3b8" style={s.searchInput} returnKeyType="search" />{props.search ? <Pressable onPress={() => props.setSearch('')}><Ionicons name="close-circle" size={18} color={C.muted} /></Pressable> : null}</View>
      <Pressable onPress={openFilters} accessibilityRole="button" accessibilityLabel="Open job filters" style={{ minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 11, borderRadius: 14, borderWidth: 1, borderColor: C.brand, backgroundColor: C.white }}><Ionicons name="options-outline" size={17} color={C.brand}/><Text style={{ color: C.brand, fontSize: 12, fontWeight: '800' }}>Filter</Text></Pressable>
    </View>
    <ScrollView horizontal style={{ flexGrow: 0, flexShrink: 0, height: 48 }} showsHorizontalScrollIndicator={false} contentContainerStyle={{ alignItems: 'center', gap: 8, paddingHorizontal: 2 }}>
      {JOB_CATEGORY_FILTERS.map((item, index) => <FilterChip key={`${item.label}-${index}`} label={item.label} active={item.label === 'All' ? props.jobFilters.category.length === 0 : props.jobFilters.category.includes(item.label)} onPress={() => props.setJobFilters((current) => ({ ...current, category: item.label === 'All' ? [] : current.category.includes(item.label) ? current.category.filter((value) => value !== item.label) : [...current.category, item.label] }))} />)}
    </ScrollView>
    {props.jobsLoading && !props.jobs.length ? <View style={s.center}><ActivityIndicator size="large" color={C.brand} /><Text style={s.muted}>Loading verified vacancies…</Text></View> : null}
    {props.jobsError ? <View style={s.errorCard}><Ionicons name="cloud-offline-outline" size={24} color={C.red} /><Text style={s.errorTitle}>Couldn’t load vacancies</Text><Text style={s.muted}>{props.jobsError}</Text><PrimaryButton title="Try again" onPress={props.refreshJobs} /></View> : null}
    {!props.jobsLoading && !props.jobsError && props.visibleJobs.length === 0 ? <View style={s.empty}><View style={s.emptyIcon}><Ionicons name="briefcase-outline" size={26} color={C.brand} /></View><Text style={s.emptyTitle}>No matching vacancies yet</Text><Text style={s.muted}>Try changing filters or refresh the live feed.</Text><Pressable onPress={props.refreshJobs} style={s.textLink}><Text style={s.linkText}>Refresh vacancies</Text></Pressable></View> : null}
    <FlatList style={{ flex: 1, minHeight: 0 }} data={props.visibleJobs} keyExtractor={(job) => job.id} contentContainerStyle={{ gap: 12, paddingBottom: 18 }} refreshControl={<RefreshControl refreshing={props.refreshing} onRefresh={() => { props.setRefreshing(true); props.refreshJobs() }} tintColor={C.brand} />} renderItem={({ item }) => <JobCard job={item} saved={props.savedJobIds.has(item.id)} onToggleSaved={props.onToggleSaved} onPress={() => props.onSelect(item)} />} />
    <JobFiltersSheet visible={filtersOpen} jobs={props.jobs} value={draftFilters} onChange={setDraftFilters} onClose={() => setFiltersOpen(false)} onApply={applyFilters} onReset={resetFilters} />
  </View>
}

function JobFiltersSheet({ visible, jobs, value, onChange, onClose, onApply, onReset }: { visible: boolean; jobs: Vacancy[]; value: JobFilterSelection; onChange: React.Dispatch<React.SetStateAction<JobFilterSelection>>; onClose: () => void; onApply: () => void; onReset: () => void }) {
  type SectionKey = 'category' | 'location' | 'hq' | 'experience' | 'jobType'
  const insets = useSafeAreaInsets()
  const [expandedSections, setExpandedSections] = useState<Record<SectionKey, boolean>>({ category: false, location: false, hq: false, experience: false, jobType: false })
  const toggleSection = (key: SectionKey) => setExpandedSections((current) => ({ ...current, [key]: !current[key] }))
  const hqOptions = [...new Set(jobs.flatMap((job) => (job.hq ?? '').split(/\r?\n/).map((hq) => hq.trim()).filter(Boolean)))].sort((a, b) => a.localeCompare(b))
  const update = <K extends keyof JobFilterSelection>(key: K, next: JobFilterSelection[K]) => onChange((current) => ({ ...current, [key]: next }))
  const experienceOptions: JobFilterSelection['experienceLevel'][] = ['Any', 'Fresher', 'Experienced']
  const jobTypes = JOB_TYPE_OPTIONS
  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
    <View style={s.modalShade}>
      <View style={[s.sheet, { maxHeight: '90%', paddingBottom: Math.max(14, insets.bottom + 10) }]}>
        <View style={s.sheetHandle}/>
        <View style={s.sheetHeader}><View style={{ flex: 1 }}><Text style={s.sheetTitle}>Job filters</Text><Text style={s.screenSub}>Choose the details you want to see</Text></View><Pressable onPress={onClose} accessibilityLabel="Close filters" style={s.iconButton}><Ionicons name="close" size={20} color={C.ink}/></Pressable></View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 9, paddingBottom: 12 }}>
          <FilterAccordion title="Category" summary={value.category.length ? `${value.category.length} selected` : 'Any category'} expanded={expandedSections.category} onPress={() => toggleSection('category')}>
            <View style={{ gap: 7 }}>{JOB_CATEGORY_FILTERS.filter((item) => item.label !== 'All').map((item) => {
              const checked = value.category.includes(item.label)
              return <Pressable key={item.label} accessibilityRole="checkbox" accessibilityState={{ checked }} onPress={() => update('category', checked ? value.category.filter((category) => category !== item.label) : [...value.category, item.label])} style={s.filterChoice}><View style={[s.filterCheckbox,checked&&s.filterCheckboxChecked]}>{checked ? <Ionicons name="checkmark" size={14} color={C.white}/> : null}</View><Text style={s.filterChoiceText}>{item.label}</Text></Pressable>
            })}</View>
          </FilterAccordion>
          <FilterAccordion title="Location" summary={value.location.trim() || 'Any city'} expanded={expandedSections.location} onPress={() => toggleSection('location')}>
            <TextInput value={value.location} onChangeText={(text) => update('location', text)} placeholder="Any city" placeholderTextColor="#94a3b8" style={s.input}/>
          </FilterAccordion>
          <FilterAccordion title="HQ / Headquarter" summary={value.hq.length ? `${value.hq.length} selected` : hqOptions.length ? 'Any HQ' : 'No HQ values yet'} expanded={expandedSections.hq} onPress={() => toggleSection('hq')}>
            {hqOptions.length ? <View style={{ gap: 7 }}>{hqOptions.map((hq) => {
              const checked = value.hq.includes(hq)
              return <Pressable key={hq} accessibilityRole="checkbox" accessibilityState={{ checked }} onPress={() => update('hq', checked ? value.hq.filter((item) => item !== hq) : [...value.hq, hq])} style={s.filterChoice}><View style={[s.filterCheckbox,checked&&s.filterCheckboxChecked]}>{checked ? <Ionicons name="checkmark" size={14} color={C.white}/> : null}</View><Text style={s.filterChoiceText}>{hq}</Text></Pressable>
            })}</View> : <Text style={s.muted}>HQ filters will appear when active listings include HQ details.</Text>}
          </FilterAccordion>
          <FilterAccordion title="Experience level" summary={value.experienceLevel} expanded={expandedSections.experience} onPress={() => toggleSection('experience')}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>{experienceOptions.map((item) => <FilterChip key={item} label={item} active={value.experienceLevel === item} onPress={() => update('experienceLevel', item)}/>)}</View>
          </FilterAccordion>
          <FilterAccordion title="Job type" summary={value.jobType.length ? `${value.jobType.length} selected` : 'Any type'} expanded={expandedSections.jobType} onPress={() => toggleSection('jobType')}>
            <View style={{ gap: 7 }}>{jobTypes.map((item) => {
              const checked = value.jobType.includes(item)
              return <Pressable key={item} accessibilityRole="checkbox" accessibilityState={{ checked }} onPress={() => update('jobType', checked ? value.jobType.filter((type) => type !== item) : [...value.jobType, item])} style={s.filterChoice}><View style={[s.filterCheckbox,checked&&s.filterCheckboxChecked]}>{checked ? <Ionicons name="checkmark" size={14} color={C.white}/> : null}</View><Text style={s.filterChoiceText}>{item}</Text></Pressable>
            })}</View>
          </FilterAccordion>
        </ScrollView>
        <View style={{ flexDirection: 'row', gap: 9, paddingTop: 10 }}>
          <Pressable onPress={onReset} style={{ flex: 1, minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.white }}><Text style={{ color: C.ink, fontSize: 13, fontWeight: '800' }}>Reset</Text></Pressable>
          <Pressable onPress={onApply} style={{ flex: 1.4, minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: '#1D4ED8' }}><Text style={{ color: C.white, fontSize: 13, fontWeight: '900' }}>Apply Filter</Text></Pressable>
        </View>
      </View>
    </View>
  </Modal>
}

function FilterAccordion({ title, summary, expanded, onPress, children }: { title: string; summary: string; expanded: boolean; onPress: () => void; children: React.ReactNode }) {
  return <View style={s.filterAccordion}>
    <Pressable accessibilityRole="button" accessibilityLabel={`${title}, ${expanded ? 'expanded' : 'collapsed'}`} accessibilityState={{ expanded }} onPress={onPress} style={s.filterAccordionHeader}>
      <View style={{ flex: 1, minWidth: 0 }}><Text style={s.filterAccordionTitle}>{title}</Text><Text numberOfLines={1} style={s.filterAccordionSummary}>{summary}</Text></View>
      <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={C.brand}/>
    </Pressable>
    {expanded ? <View style={s.filterAccordionBody}>{children}</View> : null}
  </View>
}

function formatPostedDate(timestamp?: number): string {
  if (!timestamp || !Number.isFinite(timestamp)) return 'Date not available'
  return new Date(timestamp).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}

const JobCard = memo(function JobCard({ job, onPress, saved = false, onToggleSaved }: { job: Vacancy; onPress: () => void; saved?: boolean; onToggleSaved: (job: Vacancy) => void }) {
  const companyVisible = Boolean(job.company)
  const shareText = formatJobShare(job)
  const metaText = (key: string) => typeof job.meta?.[key] === 'string' ? String(job.meta[key]).trim() : ''
  const city = job.city?.trim() || metaText('city')
  const state = job.state?.trim() || metaText('state')
  const location = job.location?.trim() || ''
  const cityState = city && state ? `${city}, ${state}` : state && location ? (location.toLowerCase().includes(state.toLowerCase()) ? location : `${location}, ${state}`) : city || location || state
  const categoryDetails = visibleCategoryFields(job)
  const summary = [`Role: ${job.rolePosition?.trim() || job.category}`, ...categoryDetails.slice(0, 2).map((field) => field.value)].filter(Boolean).join(' • ')
  const descriptionPreview = cleanJobDescription(job).replace(/\s+/g, ' ').trim()
  return <View style={s.jobCard}>
    <View style={s.jobTop}>
      <View style={s.companyMark}>{companyVisible ? <Text style={s.companyMarkText}>{job.company.slice(0, 1).toUpperCase()}</Text> : <Ionicons name="briefcase-outline" size={15} color={C.brand} />}</View>
      <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
        <Text style={s.companyText} numberOfLines={1}>{companyVisible ? job.company : 'Confidential company'}</Text>
        {companyVisible ? <Ionicons name="checkmark-circle" size={16} color={C.green} accessibilityLabel="Verified listing" /> : null}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={saved ? `Remove ${job.title} from saved jobs` : `Save ${job.title}`} accessibilityState={{ selected: saved }} onPress={() => onToggleSaved(job)} style={[s.cardIconButton, saved && { backgroundColor: C.pale }]}><Ionicons name={saved ? 'bookmark' : 'bookmark-outline'} size={18} color={saved ? C.brand : C.muted} /></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={`Share ${job.title}`} onPress={() => { void Share.share({ title: job.title, message: shareText }).catch(() => Alert.alert('Sharing unavailable', 'Try sharing this vacancy again from your device.')) }} style={s.cardIconButton}><Ionicons name="share-social-outline" size={18} color={C.muted} /></Pressable>
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel={`View job details for ${job.title}`} onPress={onPress} style={({ pressed }) => [pressed && { opacity: 0.92 }]}>
      <Text style={s.jobTitle} numberOfLines={2}>{job.title}</Text>
      <View style={s.chipRow}>
        {job.salary?.trim() ? <Tag icon="cash-outline" label={`Salary: ${job.salary.trim()}`} tone="salary" /> : null}
        {job.experience?.trim() ? <Tag icon="briefcase-outline" label={job.experience.trim()} tone="experience" /> : null}
        {cityState ? <Tag icon="location-outline" label={`City / State: ${cityState}`} tone="location" /> : null}
        {job.hq?.trim() ? <Tag icon="business-outline" label={`HQ: ${job.hq.trim()}`} tone="location" /> : null}
        {job.division?.trim() ? <Tag icon="people-outline" label={`Division: ${job.division.trim()}`} tone="extra" /> : null}
        {job.pinned ? <Tag icon="star" label="Priority" tone="extra" /> : null}
        {categoryDetails.slice(0, 2).map((field) => <Tag key={field.label} icon="information-circle-outline" label={`${field.label}: ${field.value}`} tone="extra" />)}
      </View>
      {summary ? <Text style={s.cardSummary} numberOfLines={1}>{summary}</Text> : null}
      {descriptionPreview ? <Text style={s.cardDescription} numberOfLines={2}>{descriptionPreview}</Text> : null}
    </Pressable>
    <View style={s.jobBottom}>
      <Text style={s.postedDate} numberOfLines={1}>Posted {formatPostedDate(job.postedAt)}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Apply now for ${job.title}; opens job details and application options`} onPress={onPress} style={s.applyNowButton}><Text style={s.applyNowText}>Apply Now</Text></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`View details for ${job.title}`} onPress={onPress} style={s.detailsButton}><Text style={s.detailsButtonText}>View Details</Text><Ionicons name="arrow-forward" size={15} color={C.brand} /></Pressable>
      </View>
    </View>
  </View>
})

function JobSheet({ job, onClose, onApply, onWatchAd, adBusy, onViewPlans, }: { job: Vacancy | null; onClose: () => void; onApply: (job: Vacancy, to: string, channel: 'email'|'whatsapp'|'call', name: string) => void; onWatchAd: (job: Vacancy) => void; adBusy: boolean; onViewPlans: () => void }) {
  const insets = useSafeAreaInsets()
  const { height: windowHeight } = useWindowDimensions()
  const sheetOffset = useRef(new Animated.Value(0)).current
  useEffect(() => { sheetOffset.setValue(0) }, [job?.id, sheetOffset])
  const dismissPan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_event, gesture) => gesture.dy > 7 && gesture.dy > Math.abs(gesture.dx) * 1.2,
    onPanResponderMove: (_event, gesture) => sheetOffset.setValue(Math.max(0, gesture.dy)),
    onPanResponderRelease: (_event, gesture) => {
      if (gesture.dy > 90 || gesture.vy > 0.85) {
        Animated.timing(sheetOffset, { toValue: windowHeight, duration: 180, useNativeDriver: true }).start(({ finished }) => {
          if (finished) onClose()
        })
      } else {
        Animated.spring(sheetOffset, { toValue: 0, useNativeDriver: true, speed: 22, bounciness: 3 }).start()
      }
    },
    onPanResponderTerminate: () => Animated.spring(sheetOffset, { toValue: 0, useNativeDriver: true, speed: 22, bounciness: 3 }).start(),
    onPanResponderTerminationRequest: () => false,
  }), [onClose, sheetOffset, windowHeight])
  async function shareJobDetails(selected: Vacancy) {
    try {
      const { data, error } = await supabase.rpc('list_visible_jobs')
      const current = !error && Array.isArray(data) ? (data as Vacancy[]).find((item) => item.id === selected.id) : undefined
      const shareable = current ?? selected
      await Share.share({ title: cleanJobTitle(shareable.title), message: formatJobShare(shareable, Boolean(current && isContactUnlocked(current))) })
    } catch { Alert.alert('Sharing unavailable', 'Try sharing this vacancy again from your device.') }
  }
  const unlocked = Boolean(job && isContactUnlocked(job))
  const metaValue = (...keys: string[]) => {
    for (const key of keys) {
      const value = job?.meta?.[key]
      if (typeof value === 'string' && value.trim()) return value.trim()
    }
    return ''
  }
  const roleBadge = job?.category.split(/[ /]/)[0] || ''
  const employmentType = metaValue('employment_type', 'employmentType', 'job_type', 'jobType')
  const salesFunction = metaValue('job_function', 'function', 'sales_type', 'field_type', 'department_unit')
  const detailPills = [
    employmentType && job?.location ? `${employmentType} · ${cleanJobField('Location', job.location)}` : employmentType || job?.location,
    salesFunction,
    job?.company,
  ].filter((value): value is string => Boolean(value))
  return <Modal visible={Boolean(job)} animationType="slide" transparent onRequestClose={onClose}>
    <View style={s.modalShade}><Animated.View style={[s.sheet,{paddingBottom:Math.max(18,insets.bottom+10),transform:[{translateY:sheetOffset}]}]}>
      <View {...dismissPan.panHandlers} accessible accessibilityLabel="Swipe down to close job details" style={s.sheetDragHandle}><View style={[s.sheetHandle,{marginBottom:0}]}/></View><View style={s.sheetHeader}><Text style={s.sheetTitle} numberOfLines={2}>{job ? cleanJobTitle(job.title) : ''}</Text>{job && roleBadge ? <View style={s.roleBadge}><Text style={s.roleBadgeText}>{roleBadge}</Text></View> : null}{job ? <Pressable accessibilityRole="button" accessibilityLabel={`Share ${job.title}`} onPress={() => { void shareJobDetails(job) }} style={s.iconButton}><Ionicons name="share-social-outline" size={19} color={C.brand}/></Pressable>:null}<Pressable accessibilityRole="button" accessibilityLabel="Close job details" onPress={onClose} style={s.iconButton}><Ionicons name="close" size={22} color={C.ink} /></Pressable></View>
      {job ? <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24, gap: 14 }}>
        <View style={s.detailPillRow}>{detailPills.map((label,index)=><View key={`${label}-${index}`} style={[s.detailPill,index === detailPills.length - 1 && label === job.company ? s.companyPill : null]}>{label === job.company ? <Ionicons name="checkmark-circle" size={14} color={C.brand}/> : label === salesFunction ? <Ionicons name="people-outline" size={13} color={C.muted}/> : employmentType && label.startsWith(employmentType) ? <Ionicons name="time-outline" size={13} color={C.muted}/> : <Ionicons name="location-outline" size={13} color={C.muted}/>}<Text numberOfLines={1} style={s.detailPillText}>{label}</Text></View>)}</View>
        <View style={s.detailGrid}>{jobDetails(job).map(({label,value})=><View key={label} style={s.detailCell}><View style={s.overviewLabelRow}><Ionicons name={label === 'Division' ? 'briefcase-outline' : label === 'HQ / Area' ? 'location-outline' : 'information-circle-outline'} size={16} color="#23877d"/><Text style={s.overviewLabel}>{label}</Text></View><Text style={s.detailValue}>{value}</Text></View>)}</View>
        {cleanJobDescription(job)?<View style={[s.descriptionCard,s.detailCard]}><View style={s.detailSectionHeading}><Ionicons name="reader-outline" size={18} color={C.brand}/><Text style={s.cardTitle}>About this role</Text></View>{cleanJobDescription(job).split(/\n+/).filter(Boolean).map((line,index)=>{const label=line.match(/^([^:]{2,48}:)(.*)$/);return <Text key={`description-${index}`} style={s.bodyText}>{label?<><Text style={{fontWeight:'900',color:C.ink}}>{label[1]}</Text>{label[2]}</>:line}</Text>})}<View style={s.detailInfoCallout}><Ionicons name="information-circle" size={19} color={C.brand}/><Text style={[s.bodyText,{flex:1,color:C.ink}]}>Apply through <Text style={{fontWeight:'900'}}>MedRep Connect Pro</Text> if this opportunity matches your profile.</Text></View></View>:null}
        <HiringContactCard job={job} adBusy={adBusy} onWatchAd={onWatchAd} onViewPlans={onViewPlans} onApply={onApply}/>
      </ScrollView> : null}
    </Animated.View></View>
  </Modal>
}

function AccountScreen(props: { profile: Profile; setProfile: React.Dispatch<React.SetStateAction<Profile>>; saveProfile: () => void; profileBusy: boolean; onSignOut: () => void; email: string; resumes: ResumeRecord[]; resumeBusy: boolean; photoUrl: string | null; photoBusy: boolean; onPickPhoto: () => void; onUploadResume: () => void; onOpenResume: (resume: ResumeRecord) => void; onRemoveResume: (resume: ResumeRecord) => void; locationSharing: boolean; locationShareBusy: boolean; sharedCoordinates: string | null; onStartLocationSharing: () => void; onStopLocationSharing: () => void }) {
  const [deleteRequestReason, setDeleteRequestReason] = useState('')
  const [deleteRequestStatus, setDeleteRequestStatus] = useState('')
  const [deleteRequestBusy, setDeleteRequestBusy] = useState(false)
  const [expandedSections, setExpandedSections] = useState<Record<'personal' | 'career' | 'education' | 'deletion', boolean>>({ personal: true, career: true, education: true, deletion: false })
  const [editing, setEditing] = useState(false)
  const education = props.profile.educationEntries ?? []
  const currentCompany = props.profile.currentCompany ?? emptyCompany()
  const previousCompanies = props.profile.previousCompanies ?? []
  const workStatus = props.profile.workStatus ?? 'fresher'
  const field = (key: ProfileField, label: string, placeholder: string, keyboardType?: 'default' | 'email-address' | 'phone-pad') => <Field key={key} label={label} value={String(props.profile[key] ?? '')} onChangeText={(value) => props.setProfile((current) => ({ ...current, [key]: value }))} placeholder={placeholder} keyboardType={keyboardType} editable={editing}/>
  const updateEducation = (id: string, patch: Partial<EducationEntry>) => props.setProfile((current) => ({ ...current, educationEntries: (current.educationEntries ?? []).map((entry) => entry.id === id ? { ...entry, ...patch } : entry) }))
  const updateCurrent = (patch: Partial<CompanyEntry>) => props.setProfile((current) => ({ ...current, currentCompany: { ...(current.currentCompany ?? emptyCompany()), ...patch }, currentRole: patch.role ?? current.currentCompany?.role ?? current.currentRole, currentHq: patch.hq ?? current.currentCompany?.hq ?? current.currentHq }))
  const updatePrevious = (id: string, patch: Partial<CompanyEntry>) => props.setProfile((current) => ({ ...current, previousCompanies: (current.previousCompanies ?? []).map((entry) => entry.id === id ? { ...entry, ...patch } : entry) }))
  const setWorkStatus = (status: 'fresher' | 'experienced') => props.setProfile((current) => ({ ...current, workStatus: status, currentRole: status === 'fresher' ? 'Fresher' : current.currentCompany?.role ?? '', experience: experienceSummary(status, current.currentCompany ?? emptyCompany(), current.previousCompanies ?? []) }))
  const addEducation = () => { const entry = emptyEducation(); props.setProfile((current) => ({ ...current, educationEntries: [...(current.educationEntries ?? []), entry] })) }
  const deleteEducation = (id: string) => Alert.alert('Delete education', 'Remove this education entry from your profile?', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => props.setProfile((current) => ({ ...current, educationEntries: (current.educationEntries ?? []).filter((entry) => entry.id !== id) })) }])
  const addPrevious = () => { const entry = emptyCompany(); props.setProfile((current) => ({ ...current, previousCompanies: [...(current.previousCompanies ?? []), entry] })) }
  const deletePrevious = (id: string) => Alert.alert('Delete company', 'Remove this previous company entry?', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => props.setProfile((current) => ({ ...current, previousCompanies: (current.previousCompanies ?? []).filter((entry) => entry.id !== id) })) }])
  const totalExperience = experienceSummary(workStatus, currentCompany, previousCompanies)
  const profileValue = (label: string, value?: string | null) => <View style={{ flex: 1, minWidth: 0, gap: 2 }}><Text style={{ color: C.muted, fontSize: 9 }}>{label}</Text><Text style={{ color: C.ink, fontSize: 11, fontWeight: '700' }} numberOfLines={2}>{value?.trim() || 'Not added'}</Text></View>
  useEffect(() => {
    let active = true
    void supabase.from('account_delete_requests').select('status').order('requested_at', { ascending: false }).limit(1).maybeSingle()
      .then(({ data, error }) => { if (active && !error && data) setDeleteRequestStatus(data.status) })
    return () => { active = false }
  }, [])
  function submitDeletionRequest() {
    const reason = deleteRequestReason.trim()
    if (reason.length < 5 || reason.length > 1000) { Alert.alert('Add a reason', 'Please enter a reason between 5 and 1000 characters.'); return }
    Alert.alert('Request account deletion', 'An administrator must review this request. Your account will not be deleted until it is approved.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Submit request', onPress: () => {
        setDeleteRequestBusy(true)
        void (async () => {
          try {
            const { error } = await supabase.rpc('request_account_deletion', { p_reason: reason })
            if (error) Alert.alert('Request not submitted', error.message)
            else { setDeleteRequestStatus('pending'); setDeleteRequestReason(''); Alert.alert('Request submitted', 'Your account deletion request is now pending admin review.') }
          } catch { Alert.alert('Request not submitted', 'Please check your connection and try again.') }
          finally { setDeleteRequestBusy(false) }
        })()
      } },
    ])
  }
  const educationLevels = ['10th', '12th', 'Diploma', 'Graduation', 'Post-Graduation', 'Other']
  const companyFields = (entry: CompanyEntry, update: (patch: Partial<CompanyEntry>) => void, previous = false) => <View style={{ gap: 10 }}>
    <Field label="Company Name" value={entry.companyName} onChangeText={(companyName) => update({ companyName })} placeholder="Enter company name" editable={editing}/>
    <Field label="Role / Designation" value={entry.role} onChangeText={(role) => update({ role })} placeholder="Enter role or designation" editable={editing}/>
    <Field label="HQ / Location" value={entry.hq} onChangeText={(hq) => update({ hq })} placeholder="Enter HQ or location" editable={editing}/>
    <Field label="Start Date" value={entry.startDate} onChangeText={(startDate) => update({ startDate })} placeholder="MM/YYYY" editable={editing}/>
    {previous ? <Field label="End Date" value={entry.endDate} onChangeText={(endDate) => update({ endDate })} placeholder="MM/YYYY" editable={editing}/> : <View style={{ alignSelf: 'flex-start', backgroundColor: C.greenPale, borderRadius: 15, paddingHorizontal: 10, paddingVertical: 6 }}><Text style={{ color: C.green, fontSize: 11, fontWeight: '900' }}>End Date · Present</Text></View>}
  </View>
  const personalComplete = Boolean(props.profile.full_name?.trim() && props.profile.phone?.trim() && props.profile.city?.trim() && props.profile.state?.trim())
  const careerComplete = Boolean(props.profile.skills?.trim() || props.profile.preferredRoles?.trim() || (workStatus === 'experienced' && currentCompany.role.trim()))
  const educationComplete = education.length > 0
  const completedSections = [personalComplete, careerComplete, educationComplete].filter(Boolean).length
  const remainingSections = 3 - completedSections
  const progress = Math.round(completedSections / 3 * 100)
  const accordion = (key: 'personal' | 'career' | 'education' | 'deletion', title: string, summary: string, content: React.ReactNode) => {
    const expanded = expandedSections[key]
    return <View style={{ borderRadius: 15, borderWidth: 1, borderColor: '#e0e5eb', backgroundColor: C.white, overflow: 'hidden' }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpandedSections((current) => ({ ...current, [key]: !expanded }))} style={{ minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 12, paddingVertical: 9 }}>
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}><Text style={{ color: C.ink, fontSize: 12, fontWeight: '800' }}>{title}</Text><Text numberOfLines={1} style={{ color: C.muted, fontSize: 9 }}>{summary}</Text></View>
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={17} color={C.muted}/>
      </Pressable>
      {expanded ? <View style={{ gap: 10, paddingHorizontal: 12, paddingBottom: 13, paddingTop: 2 }}>{content}</View> : null}
    </View>
  }
  return <View style={{ flex: 1, minHeight: 0, gap: 0 }}>
    <ScrollView contentContainerStyle={{ gap: 9, paddingTop: 2, paddingBottom: 12 }} keyboardShouldPersistTaps="handled">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, padding: 10, borderRadius: 13, backgroundColor: '#fff7e5', borderWidth: 1, borderColor: '#f2dfad' }}>
        <Ionicons name="sparkles-outline" size={16} color="#9a6700"/>
        <View style={{ flex: 1, gap: 2 }}><Text style={{ color: '#805700', fontSize: 10, fontWeight: '800' }}>{remainingSections ? `Complete ${remainingSections} more section${remainingSections === 1 ? '' : 's'} for 5x visibility` : 'Your profile sections are complete'}</Text><Text style={{ color: '#866c3d', fontSize: 9 }}>Profile completion: {progress}%</Text></View>
        <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#cfb76f' }}><Text style={{ color: '#805700', fontSize: 8, fontWeight: '900' }}>{progress}%</Text></View>
      </View>
      <View style={{ minHeight: 78, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 11, borderRadius: 15, backgroundColor: C.white, borderWidth: 1, borderColor: '#e0e5eb' }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Change profile photo" onPress={props.onPickPhoto} disabled={!editing || props.photoBusy} style={{ width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: C.pale, opacity: !editing || props.photoBusy ? 0.72 : 1 }}>
          {props.photoUrl ? <Image source={{ uri: props.photoUrl }} style={{ width: 52, height: 52, borderRadius: 26 }}/> : <Ionicons name="person" size={25} color={C.brand}/>}
        </Pressable>
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}><Text style={{ color: C.ink, fontSize: 14, fontWeight: '900' }} numberOfLines={1}>{props.profile.full_name || 'Your profile'}</Text><Text style={s.muted} numberOfLines={1}>{props.email}</Text></View>
        <Pressable accessibilityRole="button" accessibilityLabel={editing ? 'Profile editing enabled' : 'Edit profile'} onPress={() => setEditing((value) => !value)} style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: editing ? '#e8f7ef' : C.white }}><Ionicons name={editing ? 'checkmark-outline' : 'create-outline'} size={18} color={editing ? C.green : C.ink}/></Pressable>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, padding: 10, borderRadius: 14, backgroundColor: C.white, borderWidth: 1, borderColor: '#e0e5eb' }}>
        <Ionicons name="location-outline" size={19} color={props.locationSharing ? C.green : C.muted}/>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}><Text style={{ color: C.ink, fontSize: 10, fontWeight: '800' }}>Live location sharing</Text><Text style={{ color: C.muted, fontSize: 9 }}>{props.locationSharing ? `Shared with admins while app is open · ${props.sharedCoordinates ?? 'Locating…'}` : 'Off · optional and foreground-only'}</Text></View>
        <Pressable accessibilityRole="button" disabled={props.locationShareBusy} onPress={props.locationSharing ? props.onStopLocationSharing : props.onStartLocationSharing} style={{ paddingHorizontal: 9, paddingVertical: 7, borderRadius: 9, backgroundColor: props.locationSharing ? '#fff1f0' : C.pale, opacity: props.locationShareBusy ? 0.55 : 1 }}><Text style={{ color: props.locationSharing ? C.red : C.brand, fontSize: 9, fontWeight: '800' }}>{props.locationShareBusy ? 'Working…' : props.locationSharing ? 'Stop' : 'Share'}</Text></Pressable>
      </View>
      <View style={{ gap: 8, padding: 10, borderRadius: 14, backgroundColor: C.white, borderWidth: 1, borderColor: '#e0e5eb' }}>
        <Text style={{ color: C.ink, fontSize: 12, fontWeight: '800' }}>Resume &amp; Documents</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}><View style={s.resumeIcon}><Ionicons name="document-text-outline" size={19} color={C.brand}/></View><View style={{ flex: 1, minWidth: 0 }}><Text style={{ color: C.ink, fontSize: 11, fontWeight: '800' }}>Private Resume</Text><Text style={{ color: C.muted, fontSize: 9 }}>PDF, DOC or DOCX · {props.resumes.length ? `Expires in ${Math.max(0, Math.ceil((new Date(props.resumes[0].expires_at).getTime() - Date.now()) / 86400000))} days` : 'Expires after 30 days'}</Text></View><Pressable accessibilityRole="button" onPress={props.onUploadResume} disabled={props.resumeBusy} style={[s.compactAction, { paddingVertical: 6, paddingHorizontal: 8 }]}><Ionicons name="cloud-upload-outline" size={14} color={C.brand}/><Text style={s.compactActionText}>{props.resumeBusy ? 'Working…' : 'Upload'}</Text></Pressable></View>
        {props.resumes.map((resume) => <View key={resume.id} style={[s.resumeRow, { padding: 7 }]}><View style={{ flex: 1, minWidth: 0 }}><Text style={s.contactName} numberOfLines={1}>{resume.file_name}</Text><Text style={s.caption}>Expires {new Date(resume.expires_at).toLocaleDateString('en-IN')}</Text></View><Pressable onPress={() => props.onOpenResume(resume)} accessibilityLabel="Open resume" style={s.iconButtonSmall}><Ionicons name="open-outline" size={16} color={C.brand}/></Pressable><Pressable onPress={() => props.onRemoveResume(resume)} accessibilityLabel="Delete resume" style={s.iconButtonSmall}><Ionicons name="trash-outline" size={16} color={C.red}/></Pressable></View>)}
      </View>
      {accordion('personal', 'Personal Details', [props.profile.full_name, props.profile.city, props.profile.state].filter(Boolean).join(' · ') || 'Add your contact and location details', !editing ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 10, columnGap: 8 }}>{profileValue('Full Name', props.profile.full_name)}{profileValue('Mobile', props.profile.phone)}{profileValue('City', props.profile.city)}{profileValue('State', props.profile.state)}</View> : <>
        {field('full_name', 'Full name', 'Your name')}{field('phone', 'Mobile number', '10-digit Indian mobile', 'phone-pad')}
        <View style={{ flexDirection: 'row', gap: 8 }}><View style={{ flex: 1, minWidth: 0 }}>{field('city', 'City', 'e.g. Bengaluru')}</View><View style={{ flex: 1, minWidth: 0 }}>{field('state', 'State', 'e.g. Karnataka')}</View></View>
        {field('address', 'Address', 'Full address')}
        <View style={{ flexDirection: 'row', gap: 8 }}><View style={{ flex: 1, minWidth: 0 }}>{field('dob', 'Date of birth', 'DD/MM/YYYY')}</View><View style={{ flex: 1, minWidth: 0 }}>{field('gender', 'Gender', 'Select gender')}</View></View>
        {field('preferredHq', 'Preferred HQ', 'Preferred headquarter or city')}
      </>)}
      {accordion('career', 'Career & Skills', [props.profile.currentRole, props.profile.preferredRoles, props.profile.skills].filter(Boolean).join(' · ') || 'Add skills and role preferences', !editing ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{[...(props.profile.skills ?? '').split(/[,;\n]/), ...(props.profile.preferredRoles ?? '').split(/[,;\n]/)].map((item) => item.trim()).filter(Boolean).map((item, index) => <View key={`${item}-${index}`} style={{ paddingHorizontal: 8, paddingVertical: 5, borderRadius: 9, borderWidth: 1, borderColor: C.line, backgroundColor: '#f8fafc' }}><Text style={{ color: C.ink, fontSize: 9, fontWeight: '700' }}>{item}</Text></View>)}{props.profile.ctc?.trim() ? <View style={{ paddingHorizontal: 8, paddingVertical: 5, borderRadius: 9, borderWidth: 1, borderColor: C.line, backgroundColor: '#f8fafc' }}><Text style={{ color: C.ink, fontSize: 9, fontWeight: '700' }}>Expected CTC · {props.profile.ctc}</Text></View> : null}{props.profile.noticePeriod?.trim() ? <View style={{ paddingHorizontal: 8, paddingVertical: 5, borderRadius: 9, borderWidth: 1, borderColor: C.line, backgroundColor: '#f8fafc' }}><Text style={{ color: C.ink, fontSize: 9, fontWeight: '700' }}>Notice Period · {props.profile.noticePeriod}</Text></View> : null}{!props.profile.skills?.trim() && !props.profile.preferredRoles?.trim() && !props.profile.ctc?.trim() && !props.profile.noticePeriod?.trim() ? <Text style={{ color: C.muted, fontSize: 10 }}>Add skills and role preferences</Text> : null}</View> : <>
        {field('currentRole', 'Current role', 'Your current or target role')}{field('preferredRoles', 'Preferred roles', 'Comma-separated role titles')}
        {field('skills', 'Skills', 'Comma-separated skills')}{field('languages', 'Languages', 'Comma-separated languages')}
        <View style={{ flexDirection: 'row', gap: 8 }}><View style={{ flex: 1, minWidth: 0 }}>{field('ctc', 'Expected CTC', 'Salary expectation')}</View><View style={{ flex: 1, minWidth: 0 }}>{field('noticePeriod', 'Notice period', 'e.g. 30 days')}</View></View>
        {field('bio', 'Profile summary', 'At least 20 characters')}
      </>)}
      {accordion('education', 'Education & Experience', `${education.length} education · ${workStatus === 'fresher' ? 'Fresher' : `${previousCompanies.length + (currentCompany.companyName ? 1 : 0)} work entries`}`, !editing ? <View style={{ gap: 8 }}>
        <View style={s.sectionHeadingRow}><Text style={s.cardTitle}>Education</Text><Pressable disabled style={[s.addButton, { minHeight: 31, paddingHorizontal: 8, opacity: 0.55 }]}><Ionicons name="add" size={15} color={C.brand}/><Text style={s.addButtonText}>Add Education</Text></Pressable></View>
        {!education.length ? <Text style={s.muted}>No education added yet.</Text> : education.map((entry) => <View key={entry.id} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}><Text style={{ color: C.ink, fontSize: 10, fontWeight: '800' }}>{entry.level || 'Education'}</Text><Text style={{ color: C.muted, fontSize: 10 }}>{[entry.course, entry.institution, entry.year].filter(Boolean).join(' · ')}</Text></View>)}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, paddingTop: 7, borderTopWidth: 1, borderTopColor: C.line }}><View style={{ paddingHorizontal: 9, paddingVertical: 5, borderRadius: 10, backgroundColor: C.pale }}><Text style={{ color: C.brand, fontSize: 10, fontWeight: '800' }}>{workStatus === 'fresher' ? 'Fresher' : 'Experienced'}</Text></View><Text style={{ flex: 1, color: C.muted, fontSize: 10 }}>{workStatus === 'fresher' ? 'Ready to start your career' : `${totalExperience} total experience`}</Text></View>
      </View> : <>
        <View style={s.sectionHeadingRow}><View style={{ flex: 1 }}><Text style={s.cardTitle}>Education</Text><Text style={s.muted}>Add your school, diploma, and degree details.</Text></View><Pressable disabled={!editing} onPress={addEducation} style={[s.addButton, { minHeight: 31, paddingHorizontal: 8, opacity: editing ? 1 : 0.45 }]}><Ionicons name="add" size={15} color={C.brand}/><Text style={s.addButtonText}>Add</Text></Pressable></View>
        {!education.length ? <Text style={s.muted}>No education added yet.</Text> : education.map((entry) => <View key={entry.id} style={[s.entryCard, { gap: 8 }]}>
          <View style={s.sectionHeadingRow}><Text style={s.contactName}>{entry.level || 'Education details'}</Text><Pressable accessibilityRole="button" accessibilityLabel={`Delete ${entry.level || 'education'} entry`} disabled={!editing} onPress={() => deleteEducation(entry.id)} style={s.iconButtonSmall}><Ionicons name="trash-outline" size={15} color={C.red}/></Pressable></View>
          <Text style={s.fieldLabel}>Education Level</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{educationLevels.map((level) => <FilterChip key={level} label={level} active={entry.level === level} onPress={() => updateEducation(entry.id, { level })} disabled={!editing}/>)}</View>
          {entry.level === 'Other' || !educationLevels.includes(entry.level) ? <Field label="Education Level" value={entry.level} onChangeText={(level) => updateEducation(entry.id, { level })} placeholder="Enter education level" editable={editing}/> : null}
          <Field label="Course / Class / Stream" value={entry.course} onChangeText={(course) => updateEducation(entry.id, { course })} placeholder="e.g. Science, B.Com, B.Pharm" editable={editing}/>
          <Field label="University / College / School Name" value={entry.institution} onChangeText={(institution) => updateEducation(entry.id, { institution })} placeholder="Enter institution name" editable={editing}/>
          <Field label="Passout Year" value={entry.year} onChangeText={(year) => updateEducation(entry.id, { year })} placeholder="e.g. 2024" keyboardType="phone-pad" editable={editing}/>
        </View>)}
        <View style={{ gap: 8, paddingTop: 5, borderTopWidth: 1, borderTopColor: C.line }}>
          <Text style={s.cardTitle}>Work Experience</Text><Text style={s.muted}>Choose your current work status.</Text>
          <View style={s.segmentedControl}>{(['fresher', 'experienced'] as const).map((status) => <Pressable key={status} onPress={() => setWorkStatus(status)} disabled={!editing} style={[s.segmentOption, workStatus === status && s.segmentOptionActive, !editing && { opacity: 0.55 }]}><Text style={[s.segmentText, workStatus === status && s.segmentTextActive]}>{status === 'fresher' ? 'Fresher' : 'Experienced'}</Text></Pressable>)}</View>
          {workStatus === 'fresher' ? <View style={s.infoCallout}><Ionicons name="sparkles-outline" size={17} color={C.brand}/><Text style={[s.bodyText, { flex: 1, fontSize: 11 }]}>No company details are needed. Your profile will show Fresher status.</Text></View> : <>
            <View style={s.entryCard}><View style={s.sectionHeadingRow}><Text style={s.cardTitle}>Currently Working Company</Text><Text style={s.presentBadge}>Present</Text></View>{companyFields(currentCompany, (patch) => updateCurrent(patch))}<Text style={s.muted}>Current company duration · {formatDuration(resolvedCompanyMonths(currentCompany, true))}</Text></View>
            <View style={s.sectionHeadingRow}><View style={{ flex: 1 }}><Text style={s.cardTitle}>Previous Company Details</Text><Text style={s.muted}>Total experience · {totalExperience}</Text></View><Pressable disabled={!editing} onPress={addPrevious} style={[s.addButton, { minHeight: 31, paddingHorizontal: 8, opacity: editing ? 1 : 0.45 }]}><Ionicons name="add" size={15} color={C.brand}/><Text style={s.addButtonText}>Add Company</Text></Pressable></View>
            {!previousCompanies.length ? <Text style={s.muted}>No previous companies added.</Text> : previousCompanies.map((entry) => <View key={entry.id} style={[s.entryCard, { gap: 8 }]}><View style={s.sectionHeadingRow}><Text style={s.contactName}>{entry.companyName || 'Previous company details'}</Text><Pressable accessibilityRole="button" accessibilityLabel={`Delete ${entry.companyName || 'previous company'} entry`} disabled={!editing} onPress={() => deletePrevious(entry.id)} style={s.iconButtonSmall}><Ionicons name="trash-outline" size={15} color={C.red}/></Pressable></View>{companyFields(entry, (patch) => updatePrevious(entry.id, patch), true)}<Text style={s.muted}>Company duration · {formatDuration(resolvedCompanyMonths(entry))}</Text></View>)}
            <View style={s.totalExperienceCard}><Ionicons name="time-outline" size={17} color={C.brand}/><Text style={[s.bodyText, { flex: 1, fontSize: 11 }]}>Total calculated experience · {totalExperience}</Text></View>
          </>}
        </View>
      </>)}
      {accordion('deletion', 'Account Deletion', deleteRequestStatus === 'pending' ? 'Request pending admin review' : 'Request permanent removal of your account', <>
        <Text style={s.muted}>{deleteRequestStatus === 'pending' ? 'Your account deletion request is pending administrator review.' : deleteRequestStatus === 'rejected' ? 'Your latest account deletion request was rejected. You may submit a new request.' : 'An administrator will review your request before any deletion occurs.'}</Text>
        {deleteRequestStatus !== 'pending' ? <><Field label="Reason for deletion" value={deleteRequestReason} onChangeText={setDeleteRequestReason} placeholder="Tell us why you want to delete your account"/><Pressable accessibilityRole="button" accessibilityLabel="Request account deletion" disabled={deleteRequestBusy} onPress={submitDeletionRequest} style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: '#fecaca', backgroundColor: '#fff7f7', opacity: deleteRequestBusy ? 0.6 : 1 }}><Ionicons name="trash-outline" size={14} color={C.red}/><Text style={{ color: C.red, fontSize: 11, fontWeight: '800' }}>{deleteRequestBusy ? 'Submitting…' : 'Request deletion'}</Text></Pressable></> : null}
      </>)}
    </ScrollView>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 8, paddingBottom: 3, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.canvas }}>
      <View style={{ flex: 1 }}><PrimaryButton title={props.profileBusy ? 'Saving…' : 'Save Profile'} onPress={props.saveProfile} disabled={!editing || props.profileBusy}/></View>
      <Pressable accessibilityRole="button" onPress={props.onSignOut} style={{ minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 11, borderRadius: 11, borderWidth: 1, borderColor: '#f0caca', backgroundColor: '#fff1f1' }}><Ionicons name="log-out-outline" size={15} color={C.red}/><Text style={{ color: C.red, fontSize: 10, fontWeight: '800' }}>Sign out</Text></Pressable>
    </View>
  </View>
}

function PlansScreen({ plans, loading, error, entitlementError, userId, subscribedUntil, onActivated }: { plans: Plan[]; loading: boolean; error: string; entitlementError: string; userId: string; subscribedUntil: string | null; onActivated: () => void }) {
  const bestValuePlanId = [...plans].filter((plan) => plan.days > 0 && plan.amount_paise > 0).sort((a, b) => a.amount_paise / a.days - b.amount_paise / b.days)[0]?.id
  return <ScrollView contentContainerStyle={{ gap: 9, paddingBottom: 24 }}>
    <View><Text style={s.screenSub}>Unlock contact details with verified access.</Text></View>
    {loading && plans.length === 0 ? <ActivityIndicator color={C.brand}/> : null}
    {error ? <Text style={s.errorText}>{error}</Text> : null}
    {entitlementError ? <Text style={s.errorText}>Pass status could not be synced: {entitlementError}</Text> : null}
    {subscribedUntil ? <View style={[s.planNote, { padding: 10 }]}><Ionicons name="checkmark-circle" size={18} color={C.green}/><Text style={[s.bodyText, { flex: 1, fontSize: 11 }]}>Your pass is active until {new Date(subscribedUntil).toLocaleString('en-IN')}.</Text></View> : null}
    <View style={[s.planNote, { padding: 10 }]}><Ionicons name="shield-checkmark-outline" size={18} color={C.green}/><Text style={[s.bodyText, { flex: 1, fontSize: 11 }]}>Pass status and contact details are verified by the server. A rewarded video can unlock hiring contacts.</Text></View>
    {plans.map((plan) => {
      const badge = /trial/i.test(plan.title) ? 'TRIAL' : plan.popular ? 'MOST CHOSEN' : plan.id === bestValuePlanId ? 'BEST VALUE' : ''
      return <View key={plan.id} style={[s.planCardMobile, { padding: 11, gap: 8 }]}>
        <View style={s.planHeadingRow}>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            {badge ? <View style={{ alignSelf: 'flex-start', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 12, backgroundColor: badge === 'MOST CHOSEN' ? '#eaf0ff' : badge === 'BEST VALUE' ? '#fff3d5' : '#eaf0ff' }}><Text style={{ color: badge === 'BEST VALUE' ? '#936100' : C.brand, fontSize: 8, fontWeight: '900' }}>{badge}</Text></View> : null}
            <Text style={[s.planTitle, { fontSize: 13 }]} numberOfLines={1}>{plan.title}</Text>
            <Text style={s.planDesc} numberOfLines={2}>{plan.tagline || `${plan.days} days of full contact access`}</Text>
          </View>
          <Text style={[s.planPrice, { fontSize: 17 }]}>₹{Math.round(plan.amount_paise / 100)}</Text>
        </View>
        <Text style={[s.planDuration, { fontSize: 9 }]}>{plan.days} days · full hiring-contact access while active</Text>
        <View style={{ height: 1, backgroundColor: '#edf0f4' }}/>
        <PlanCheckout plan={plan} userId={userId} onActivated={onActivated}/>
      </View>
    })}
    {!loading && plans.length === 0 ? <View style={s.empty}><Text style={s.emptyTitle}>{error ? 'Plans unavailable' : 'No plans are available'}</Text><Text style={s.muted}>{error || 'Check back soon for available passes.'}</Text></View> : null}
  </ScrollView>
}

function SavedJobsPanel({ jobs, savedJobIds, onToggleSaved, onSelect }: { jobs: Vacancy[]; savedJobIds: ReadonlySet<string>; onToggleSaved: (job: Vacancy) => void; onSelect: (job: Vacancy) => void }) {
  const rows = jobs.filter((job) => savedJobIds.has(job.id))
  return <View style={{ flex: 1, minHeight: 0, gap: 10 }}><View style={s.titleRow}><View><Text style={s.screenSub}>{rows.length} saved job{rows.length === 1 ? '' : 's'}</Text></View></View>{rows.length === 0 ? <View style={s.empty}><Ionicons name="bookmark-outline" size={28} color={C.brand}/><Text style={s.emptyTitle}>No saved jobs yet</Text><Text style={s.muted}>Tap the bookmark on any vacancy to keep it here.</Text></View> : <FlatList data={rows} keyExtractor={(job) => job.id} contentContainerStyle={{ gap: 12, paddingBottom: 18 }} renderItem={({ item }) => <JobCard job={item} saved onToggleSaved={onToggleSaved} onPress={() => onSelect(item)}/>} />}</View>
}

function ApplicationsPanel({ rows, loading, onRefresh, onOpenJob }: { rows: NativeApplication[]; loading: boolean; onRefresh: () => void; onOpenJob: (application: NativeApplication) => void }) {
  return <ScrollView contentContainerStyle={{gap:12,paddingBottom:24}}><View style={s.titleRow}><View><Text style={s.screenSub}>Application history linked to your account</Text></View><Pressable onPress={onRefresh} style={s.iconButton}><Ionicons name="refresh" size={18} color={C.ink}/></Pressable></View>{loading?<ActivityIndicator color={C.brand}/>:null}{!loading&&rows.length===0?<View style={s.empty}><Ionicons name="document-text-outline" size={28} color={C.brand}/><Text style={s.emptyTitle}>No applications yet</Text><Text style={s.muted}>Open a vacancy and choose a hiring contact to apply.</Text></View>:rows.map((row)=><Pressable key={row.id} accessibilityRole="button" accessibilityLabel={`View job details for ${row.jobTitle}`} onPress={()=>onOpenJob(row)} style={({pressed})=>[s.jobCard,pressed&&{opacity:.78}]}><View style={{flexDirection:'row',alignItems:'flex-start',gap:10}}><View style={{flex:1,gap:5}}><Text style={s.jobTitle}>{row.jobTitle}</Text><Text style={s.bodyText}>{row.company||'Company confidential'} · {row.channel||'Application'}</Text><Text style={s.muted}>To {row.manager||row.to||'Hiring contact'}{row.to?` · ${row.to}`:''}</Text><Text style={s.caption}>{row.sentAt?new Date(row.sentAt).toLocaleString('en-IN'):'Sent'}</Text><Text style={{fontSize:11,fontWeight:'800',color:C.brand}}>View job details →</Text></View><Ionicons name="chevron-forward" size={18} color={C.brand}/></View></Pressable>)}</ScrollView>
}

const SUPPORT_FAQS = [
  { question: 'How do I apply for a job?', answer: 'Open a vacancy, tap Apply Now, and choose an available application option.' },
  { question: 'Where can I check my pass?', answer: 'Open Account → Passes & pricing to see your current access status.' },
  { question: 'How do I update my profile?', answer: 'Open Account → View Profile to edit your details.' },
  { question: 'Where are my saved jobs?', answer: 'Open Account → Saved jobs to see the vacancies you bookmarked.' },
]

function SupportScreen({ rows, loading, onRefresh, onCreate }: { rows: NativeRequest[]; loading: boolean; onRefresh: () => void; onCreate: (subject: string, category: string, message: string) => Promise<boolean> }) {
  const [subject, setSubject] = useState('')
  const [category, setCategory] = useState('Account')
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)
  const [expandedTicketId, setExpandedTicketId] = useState<string | null>(null)
  const [faqSearch, setFaqSearch] = useState('')
  const [supportTab, setSupportTab] = useState<'new' | 'tickets'>('new')
  const [ticketFilter, setTicketFilter] = useState<'All' | 'Open' | 'Resolved'>('All')
  const scrollRef = useRef<ScrollViewInstance>(null)
  const trackingY = useRef(0)
  async function submit() {
    if (subject.trim().length < 3 || description.trim().length < 10) { Alert.alert('Complete the ticket', 'Add a subject (at least 3 characters) and description (at least 10 characters).'); return }
    setBusy(true)
    try { if (await onCreate(subject, category, description)) { setSubject(''); setCategory('Account'); setDescription(''); setSupportTab('tickets') } }
    finally { setBusy(false) }
  }
  const categories = ['Account', 'Application', 'Payment', 'Technical', 'Other']
  const openCount = rows.filter((row) => row.status.toLowerCase() !== 'resolved').length
  const resolvedCount = rows.length - openCount
  const ticketRows = rows.filter((row) => ticketFilter === 'All' || (ticketFilter === 'Resolved' ? row.status.toLowerCase() === 'resolved' : row.status.toLowerCase() !== 'resolved'))
  const faqResults = faqSearch.trim() ? SUPPORT_FAQS.filter((item) => `${item.question} ${item.answer}`.toLowerCase().includes(faqSearch.trim().toLowerCase())) : []
  function showTickets() {
    setSupportTab('tickets')
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ y: trackingY.current, animated: true }))
  }
  function showNewTicket() {
    setSupportTab('new')
    scrollRef.current?.scrollTo({ y: 0, animated: true })
  }
  function formatTicketDate(value: string) {
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return value
    const time = date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
    return date.toDateString() === new Date().toDateString() ? `Today, ${time}` : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
  }
  return <ScrollView ref={scrollRef} contentContainerStyle={{ gap: 12, paddingBottom: 28 }} keyboardShouldPersistTaps="handled">
    <View style={{ marginHorizontal: -8, marginTop: -10, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 15, gap: 12, backgroundColor: '#eef4ff' }}>
      <Text style={{ color: C.ink, fontSize: 18, fontWeight: '900' }}>How can we help you?</Text>
      <View style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: '#cbd5e1', backgroundColor: C.white }}>
        <Ionicons name="search" size={18} color="#8490a0" />
        <TextInput value={faqSearch} onChangeText={setFaqSearch} placeholder="Search FAQs or articles…" placeholderTextColor="#8490a0" style={{ flex: 1, color: C.ink, fontSize: 12 }} returnKeyType="search" />
        {faqSearch ? <Pressable accessibilityLabel="Clear FAQ search" onPress={() => setFaqSearch('')}><Ionicons name="close-circle" size={17} color={C.muted}/></Pressable> : null}
      </View>
      {faqSearch.trim() ? <View style={{ gap: 7, padding: 10, borderRadius: 12, backgroundColor: C.white, borderWidth: 1, borderColor: C.line }}>{faqResults.length ? faqResults.map((item) => <View key={item.question} style={{ gap: 2 }}><Text style={{ color: C.ink, fontSize: 11, fontWeight: '800' }}>{item.question}</Text><Text style={{ color: C.muted, fontSize: 10, lineHeight: 14 }}>{item.answer}</Text></View>) : <Text style={{ color: C.muted, fontSize: 10 }}>No matching article. You can raise a support ticket below.</Text>}</View> : null}
    </View>
    <View style={{ flexDirection: 'row', gap: 4, padding: 4, borderRadius: 13, backgroundColor: '#edf1f7' }}>
      <Pressable accessibilityRole="button" accessibilityState={{ selected: supportTab === 'new' }} onPress={showNewTicket} style={{ minHeight: 34, flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: supportTab === 'new' ? C.brand : 'transparent' }}><Text style={{ color: supportTab === 'new' ? C.white : '#475467', fontSize: 11, fontWeight: '800' }}>New Ticket</Text></Pressable>
      <Pressable accessibilityRole="button" accessibilityState={{ selected: supportTab === 'tickets' }} onPress={showTickets} style={{ minHeight: 34, flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: supportTab === 'tickets' ? C.brand : 'transparent' }}><Text style={{ color: supportTab === 'tickets' ? C.white : '#475467', fontSize: 11, fontWeight: '800' }}>My Tickets ({rows.length})</Text></Pressable>
    </View>
    <View style={[s.descriptionCard, { gap: 11, backgroundColor: C.white, borderWidth: 1, borderColor: '#e2e6ec', shadowColor: '#14284c', shadowOpacity: 0.05, shadowRadius: 6, elevation: 1 }]}>
      <View style={{ gap: 2 }}><Text style={s.cardTitle}>Raise a ticket</Text><Text style={s.muted}>Issue details</Text></View>
      <Field label="Subject" value={subject} onChangeText={setSubject} placeholder="What do you need help with?" />
      <View style={{ gap: 6 }}><Text style={s.fieldLabel}>Category</Text><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexDirection: 'row', gap: 7 }}>{categories.map((item) => <FilterChip key={item} label={item} active={category === item} onPress={() => setCategory(item)} />)}</ScrollView></View>
      <View style={{ gap: 6 }}><Text style={s.fieldLabel}>Description</Text><TextInput value={description} onChangeText={setDescription} placeholder="Describe the issue (10-4000 characters)" placeholderTextColor="#8490a0" multiline maxLength={4000} textAlignVertical="top" style={[s.input, { minHeight: 104 }]} /><Text style={{ color: C.muted, fontSize: 9, textAlign: 'right' }}>{description.length} / 4000</Text></View>
      <PrimaryButton title={busy ? 'Submitting…' : '➤  Submit support ticket'} onPress={() => void submit()} disabled={busy} />
    </View>
    <View onLayout={(event) => { trackingY.current = event.nativeEvent.layout.y }} style={{ gap: 9 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Text style={s.cardTitle}>Ticket tracking</Text><View style={{ paddingHorizontal: 9, paddingVertical: 4, borderRadius: 14, backgroundColor: '#edf1f7' }}><Text style={{ color: '#475467', fontSize: 10, fontWeight: '700' }}>{rows.length} ticket{rows.length === 1 ? '' : 's'}</Text></View><Pressable accessibilityRole="button" accessibilityLabel="Refresh support tickets" onPress={onRefresh} style={{ marginLeft: 'auto', padding: 6 }}><Ionicons name="refresh" size={16} color={C.muted}/></Pressable></View>
      <View style={{ flexDirection: 'row', gap: 7 }}>
        {(['All', 'Open', 'Resolved'] as const).map((item) => {
          const count = item === 'All' ? rows.length : item === 'Open' ? openCount : resolvedCount
          return <Pressable key={item} accessibilityRole="button" accessibilityState={{ selected: ticketFilter === item }} onPress={() => setTicketFilter(item)} style={{ paddingHorizontal: 11, paddingVertical: 7, borderRadius: 16, backgroundColor: ticketFilter === item ? '#eaf0ff' : C.white, borderWidth: 1, borderColor: ticketFilter === item ? '#d5e0fa' : C.line }}><Text style={{ color: ticketFilter === item ? C.brand : '#475467', fontSize: 10, fontWeight: ticketFilter === item ? '800' : '600' }}>{item}{item === 'All' ? '' : ` (${count})`}</Text></Pressable>
        })}
      </View>
      {loading ? <ActivityIndicator color={C.brand}/> : ticketRows.length === 0 ? <View style={s.empty}><Ionicons name="chatbubbles-outline" size={28} color={C.brand}/><Text style={s.emptyTitle}>{rows.length ? 'No tickets in this filter' : 'No tickets yet'}</Text><Text style={s.muted}>Submitted tickets and admin updates will appear here.</Text></View> : ticketRows.map((row) => {
        const status = row.status.toLowerCase()
        const statusLabel = status === 'in_progress' ? 'In Progress' : status === 'resolved' ? 'Resolved' : 'Open'
        const statusColor = status === 'resolved' ? C.green : status === 'in_progress' ? '#a76800' : C.brand
        const ticketCategory = typeof row.details?.category === 'string' ? row.details.category : row.kind
        const expanded = expandedTicketId === row.id
        return <Pressable key={row.id} accessibilityRole="button" accessibilityLabel={`${expanded ? 'Hide' : 'View'} ticket ${row.subject}, status ${statusLabel}`} accessibilityState={{ expanded }} onPress={() => setExpandedTicketId(expanded ? null : row.id)} style={({ pressed }) => [s.jobCard, { padding: 12, gap: 4 }, pressed && { opacity: 0.82 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ flex: 1, minWidth: 0, gap: 4 }}><Text numberOfLines={2} style={{ color: C.ink, fontSize: 12, fontWeight: '800' }}>{row.subject}</Text><Text numberOfLines={1} style={{ color: C.muted, fontSize: 9 }}>ID: {row.id}</Text></View>
            <View style={{ alignItems: 'flex-end', gap: 5 }}><View style={{ backgroundColor: status === 'resolved' ? C.greenPale : status === 'in_progress' ? '#fff5d9' : C.pale, borderRadius: 14, paddingHorizontal: 8, paddingVertical: 4 }}><Text style={{ color: statusColor, fontSize: 9, fontWeight: '800' }}>{statusLabel}</Text></View><Text style={{ color: C.muted, fontSize: 9 }}>{formatTicketDate(row.created_at)}</Text></View>
            <Ionicons name={expanded ? 'chevron-up' : 'chevron-forward'} size={16} color={C.muted}/>
          </View>
          {!expanded ? <Text style={{ color: C.brand, fontSize: 10, fontWeight: '700', marginTop: 3 }}>Tap to view ticket details</Text> : <View style={{ gap: 8, marginTop: 8, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 8 }}><Text style={s.bodyText}>{ticketCategory} · {formatTicketDate(row.created_at)}</Text>{row.message ? <Text style={s.bodyText}>{row.message}</Text> : null}{row.admin_reply ? <View style={s.planNote}><Ionicons name="chatbubble-ellipses-outline" size={18} color={C.brand}/><Text style={[s.bodyText, { flex: 1 }]}>Admin update: {row.admin_reply}</Text></View> : <Text style={s.muted}>Waiting for an administrator update.</Text>}</View>}
        </Pressable>
      })}
    </View>
  </ScrollView>
}
function NotificationsScreen({ rows, loading, onRefresh }: { rows: Array<{id:string;title:string;body:string;type:string;createdAt:number;from:string}>; loading: boolean; onRefresh: () => void }) {
  return <ScrollView contentContainerStyle={{gap:12,paddingBottom:24}}><View style={s.titleRow}><View><Text style={s.screenSub}>Updates for your account</Text></View><Pressable onPress={onRefresh} style={s.iconButton}><Ionicons name="refresh" size={18} color={C.ink}/></Pressable></View>{loading?<ActivityIndicator color={C.brand}/>:null}{!loading&&rows.length===0?<View style={s.empty}><Ionicons name="notifications-off-outline" size={28} color={C.brand}/><Text style={s.emptyTitle}>You’re all caught up</Text><Text style={s.muted}>New job and account updates will appear here.</Text></View>:rows.map((row)=><View key={row.id} style={s.jobCard}><Text style={s.jobTitle}>{row.title}</Text><Text style={s.bodyText}>{row.body}</Text><Text style={s.caption}>{row.from}{row.createdAt?` · ${new Date(row.createdAt).toLocaleString('en-IN')}`:''}</Text></View>)}</ScrollView>
}

function InfoScreen({ title, subtitle, icon, items }: { title:string; subtitle:string; icon:keyof typeof Ionicons.glyphMap; items:string[] }) { return <ScrollView contentContainerStyle={{gap:16,paddingBottom:24}}><View style={s.infoHero}><Ionicons name={icon} size={28} color={C.brand}/><Text style={s.screenTitle}>{title}</Text><Text style={s.screenSub}>{subtitle}</Text></View>{items.map((item,index)=><View key={index} style={s.infoItem}><Ionicons name="checkmark-circle" size={19} color={C.green}/><Text style={[s.bodyText,{flex:1}]}>{item}</Text></View>)}</ScrollView> }

function SuggestionSheet({ open,data,setData,errors,busy,onClose,onSubmit }:{open:boolean;data:{category:VacancyCategory;values:Record<string,string>};setData:React.Dispatch<React.SetStateAction<{category:VacancyCategory;values:Record<string,string>}>>;errors:Record<string,string>;busy:boolean;onClose:()=>void;onSubmit:()=>void}) {
  const insets = useSafeAreaInsets()
  const [categoryOpen,setCategoryOpen]=useState(false)
  const [optionalOpen,setOptionalOpen]=useState(false)
  const category = isVacancyCategory(data.category) ? data.category : VACANCY_CATEGORIES[0]
  const config = CATEGORY_FIELDS[category]
  const universalKeys = new Set([...UNIVERSAL_REQUIRED,...UNIVERSAL_OPTIONAL].map((field)=>field.key))
  const optional = [...new Map(config.optional.map((field)=>[field.key,field])).values()].filter((field)=>!universalKeys.has(field.key))
  const setValue=(key:string,value:string)=>setData((current)=>({...current,values:{...current.values,[key]:value}}))
  const renderField=(field:typeof UNIVERSAL_REQUIRED[number],required:boolean)=>{
    const value=data.values[field.key]??''
    if(field.kind==='select'||field.kind==='multi'){
      const selected=value.split(',').map((item)=>item.trim()).filter(Boolean)
      return <View key={`${field.key}-${required}`} style={{gap:7}}><Text style={s.fieldLabel}>{field.label}{required?<Text style={{color:C.red}}> *</Text>:null}</Text><View style={{flexDirection:'row',flexWrap:'wrap',gap:7}}>{(field.options??[]).map((option)=><FilterChip key={option} label={option} active={selected.includes(option)} onPress={()=>{
        const next=field.kind==='multi'?(selected.includes(option)?selected.filter((item)=>item!==option):[...selected,option]):[option]
        setValue(field.key,next.join(', '))
      }}/>)}</View>{errors[field.key]?<Text style={s.errorText}>⚠ {errors[field.key]}</Text>:null}</View>
    }
    return <Field key={`${field.key}-${required}`} required={required} error={errors[field.key]} label={field.label} value={value} onChangeText={(next)=>setValue(field.key,next)} placeholder={field.placeholder??field.label} keyboardType={field.kind==='email'?'email-address':field.kind==='tel'?'phone-pad':'default'} autoCapitalize={field.kind==='email'?'none':'sentences'} multiline={field.kind==='textarea'}/>
  }
  return <Modal visible={open} animationType="slide" transparent onRequestClose={onClose}><View style={s.modalShade}><View style={[s.sheet,{maxHeight:'94%',paddingBottom:Math.max(18,insets.bottom+10)}]}><View style={s.sheetHandle}/><View style={s.sheetHeader}><Text style={s.sheetTitle}>Post new vacancy</Text><Pressable onPress={onClose}><Ionicons name="close" size={22} color={C.ink}/></Pressable></View><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{gap:12,paddingBottom:20}}>
    <Text style={s.fieldLabel}>Category <Text style={{color:C.red}}>*</Text></Text>
    <Pressable onPress={()=>setCategoryOpen((value)=>!value)} style={[s.input,{minHeight:48,flexDirection:'row',alignItems:'center',justifyContent:'space-between'}]}><Text style={{color:C.ink,fontSize:13,flex:1}}>{category}</Text><Ionicons name={categoryOpen?'chevron-up':'chevron-down'} size={17} color={C.brand}/></Pressable>
    {categoryOpen?<View style={{maxHeight:180,borderWidth:1,borderColor:C.line,borderRadius:12,overflow:'hidden'}}><ScrollView nestedScrollEnabled>{VACANCY_CATEGORIES.map((item)=><Pressable key={item} onPress={()=>{setData((current)=>({category:item,values:Object.fromEntries([...UNIVERSAL_REQUIRED,...UNIVERSAL_OPTIONAL].map((field)=>[field.key,current.values[field.key]??'']))}));setCategoryOpen(false)}} style={{padding:11,borderBottomWidth:1,borderBottomColor:C.line,backgroundColor:item===category?C.pale:C.white}}><Text style={{fontSize:12,fontWeight:'700',color:C.ink}}>{item}</Text></Pressable>)}</ScrollView></View>:null}
    {UNIVERSAL_REQUIRED.map((field)=>renderField(field,true))}
    {UNIVERSAL_OPTIONAL.map((field)=>renderField(field,false))}
    {config.required.map((field)=>renderField(field,true))}
    <Pressable onPress={()=>setOptionalOpen((value)=>!value)} style={s.addButton}><Text style={s.addButtonText}>{optionalOpen?'▾':'▸'} Add More Details (Optional)</Text></Pressable>
    {optionalOpen?<View style={{gap:12,padding:12,borderRadius:14,backgroundColor:C.canvas,borderWidth:1,borderColor:C.line}}>{optional.map((field)=>renderField(field,false))}</View>:null}
    <PrimaryButton title={busy?'Submitting…':'Submit vacancy'} onPress={onSubmit} disabled={busy}/>
  </ScrollView></View></View></Modal>
}

function Field(props: { label:string; value:string; onChangeText:(value:string)=>void; placeholder?:string; keyboardType?:'default'|'email-address'|'phone-pad'; autoCapitalize?:'none'|'sentences'|'words'; secureTextEntry?:boolean; required?:boolean; error?:string; multiline?:boolean; editable?:boolean }) {
  const editable = props.editable ?? true
  return <View style={{gap:6}}><Text style={s.fieldLabel}>{props.label}{props.required?<Text style={{color:C.red}}> *</Text>:null}</Text><TextInput editable={editable} value={props.value} onChangeText={props.onChangeText} placeholder={props.placeholder} placeholderTextColor="#94a3b8" keyboardType={props.keyboardType ?? 'default'} autoCapitalize={props.autoCapitalize ?? 'sentences'} secureTextEntry={props.secureTextEntry} multiline={props.multiline} textAlignVertical={props.multiline?'top':'auto'} style={[s.input,!editable&&{backgroundColor:'#f1f5f9',color:C.muted},props.multiline&&{minHeight:92},props.error?{borderColor:C.red,backgroundColor:'#fff1f0'}:null]}/>{props.error?<Text accessibilityRole="alert" style={s.errorText}>⚠ {props.error}</Text>:null}</View>
}
function PrimaryButton({ title,onPress,disabled=false }:{title:string;onPress:()=>void;disabled?:boolean}) { return <Pressable onPress={onPress} disabled={disabled} style={[s.primaryButton,disabled&&{opacity:.6}]}><Text style={s.primaryButtonText}>{title}</Text></Pressable> }
function FilterChip({ label,active,onPress,disabled=false }:{label:string;active:boolean;onPress:()=>void;disabled?:boolean}) { return <Pressable disabled={disabled} onPress={onPress} style={[s.filterChip,active&&s.filterChipActive,disabled&&{opacity:0.55}]}><Text numberOfLines={1} style={[s.filterText,active&&s.filterTextActive]}>{label}</Text></Pressable> }
function Tag({ icon, label, tone = 'default' }: { icon: keyof typeof Ionicons.glyphMap; label: string; tone?: 'default' | 'salary' | 'experience' | 'location' | 'extra' }) {
  const colors = tone === 'salary' ? { backgroundColor: '#e6f1ff', icon: '#d18a00', text: '#173b6c' }
    : tone === 'experience' ? { backgroundColor: '#f2eaff', icon: '#7442a8', text: '#4d3271' }
      : tone === 'location' ? { backgroundColor: '#e0f6e9', icon: '#197a51', text: '#18583e' }
        : tone === 'extra' ? { backgroundColor: '#fff2cd', icon: '#9b6900', text: '#72500c' }
          : { backgroundColor: '#f4f7ff', icon: C.brand, text: '#42516e' }
  return <View style={[s.tag, { backgroundColor: colors.backgroundColor }]}><Ionicons name={icon} size={12} color={colors.icon}/><Text numberOfLines={1} style={[s.tagText, { color: colors.text }]}>{label}</Text></View>
}

const s = StyleSheet.create({
  app:{flex:1,backgroundColor:C.canvas}, center:{flex:1,alignItems:'center',justifyContent:'center',gap:12,backgroundColor:C.canvas}, muted:{fontSize:13,color:C.muted,lineHeight:19},
  authPage:{flex:1,backgroundColor:'#eff4ff'},authWrap:{flex:1},authScroll:{flexGrow:1,justifyContent:'center',alignItems:'center',padding:22,gap:22},authHero:{width:'100%',maxWidth:450,alignItems:'center',gap:12,paddingVertical:10},heroLogo:{width:56,height:56,borderRadius:18,backgroundColor:C.brand,alignItems:'center',justifyContent:'center',shadowColor:C.brand,shadowOpacity:.2,shadowRadius:14},heroLogoText:{fontSize:28,fontWeight:'900',color:C.white},heroTitle:{fontSize:27,lineHeight:34,fontWeight:'900',color:C.ink,textAlign:'center',maxWidth:420},heroText:{fontSize:14,lineHeight:21,color:C.muted,textAlign:'center',maxWidth:420},authCard:{width:'100%',maxWidth:450,backgroundColor:C.white,borderRadius:24,padding:20,gap:16,borderWidth:1,borderColor:C.line,shadowColor:'#18315e',shadowOpacity:.08,shadowRadius:18,elevation:2},authToggle:{flexDirection:'row',backgroundColor:'#f1f5f9',borderRadius:12,padding:4},toggleItem:{flex:1,paddingVertical:10,alignItems:'center',borderRadius:9},toggleActive:{backgroundColor:C.white,shadowColor:'#000',shadowOpacity:.08,shadowRadius:4,elevation:1},toggleText:{fontSize:13,fontWeight:'700',color:C.muted},toggleTextActive:{color:C.ink},smallCenter:{fontSize:11,color:C.muted,textAlign:'center'},authFoot:{fontSize:9,fontWeight:'800',letterSpacing:1.5,color:'#8794a9'},
  header:{height:52,paddingHorizontal:12,flexDirection:'row',alignItems:'center',gap:10,borderBottomWidth:1,borderBottomColor:C.line,backgroundColor:C.white},brandMark:{width:32,height:32,borderRadius:13,backgroundColor:C.brand,alignItems:'center',justifyContent:'center'},brandMarkText:{color:C.white,fontSize:21,fontWeight:'900'},brandName:{fontSize:15,fontWeight:'900',color:C.ink},brandSub:{fontSize:10,color:C.muted,marginTop:2},headerAction:{flexDirection:'row',alignItems:'center',gap:2,paddingHorizontal:8,paddingVertical:8,borderRadius:10,backgroundColor:C.pale},headerActionText:{fontSize:11,fontWeight:'800',color:C.brand},iconButton:{width:38,height:38,borderRadius:12,backgroundColor:'#f8fafc',alignItems:'center',justifyContent:'center'},content:{flex:1,width:'100%',alignSelf:'center',paddingHorizontal:8,paddingTop:10},tabBar:{flexDirection:'row',justifyContent:'space-around',alignItems:'center',paddingTop:9,paddingBottom:Platform.OS==='web'?9:8,borderTopWidth:1,borderTopColor:C.line,backgroundColor:C.white},tabItem:{alignItems:'center',justifyContent:'center',gap:2,minWidth:48},tabText:{fontSize:9,fontWeight:'700',color:C.muted},tabTextActive:{color:C.brand},
  titleRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:14},screenTitle:{fontSize:22,fontWeight:'900',color:C.ink},screenSub:{fontSize:12,color:C.muted,marginTop:4},livePill:{paddingHorizontal:9,paddingVertical:5,backgroundColor:C.greenPale,borderRadius:20,flexDirection:'row',alignItems:'center',gap:5},liveDot:{width:6,height:6,borderRadius:4,backgroundColor:C.green},liveText:{fontSize:9,fontWeight:'900',letterSpacing:.8,color:C.green},searchBox:{height:46,paddingHorizontal:12,borderRadius:14,backgroundColor:C.white,borderWidth:1,borderColor:C.line,flexDirection:'row',alignItems:'center',gap:8},searchInput:{flex:1,fontSize:13,color:C.ink},filters:{gap:7,paddingVertical:12,paddingRight:10},filterChip:{flexShrink:0,borderWidth:1,borderColor:C.line,borderRadius:20,backgroundColor:C.white,paddingHorizontal:12,paddingVertical:7},filterChipActive:{backgroundColor:C.brand,borderColor:C.brand},filterText:{fontSize:11,fontWeight:'700',color:C.muted},filterTextActive:{color:C.white},filterAccordion:{backgroundColor:C.white,borderWidth:1,borderColor:C.line,borderRadius:13,overflow:'hidden'},filterAccordionHeader:{minHeight:54,flexDirection:'row',alignItems:'center',gap:10,paddingHorizontal:13,paddingVertical:8},filterAccordionTitle:{fontSize:13,fontWeight:'900',color:C.ink},filterAccordionSummary:{fontSize:10,color:C.muted,marginTop:2},filterAccordionBody:{paddingHorizontal:12,paddingBottom:12,gap:8},filterChoice:{minHeight:42,flexDirection:'row',alignItems:'center',gap:10,borderRadius:10,borderWidth:1,borderColor:C.line,backgroundColor:C.white,paddingHorizontal:10},filterCheckbox:{width:19,height:19,borderRadius:5,borderWidth:1.5,borderColor:'#94a3b8',backgroundColor:C.white,alignItems:'center',justifyContent:'center'},filterCheckboxChecked:{borderColor:C.brand,backgroundColor:C.brand},filterChoiceText:{flex:1,color:C.ink,fontSize:12,fontWeight:'700'},
  jobCard:{backgroundColor:C.white,borderRadius:16,padding:12,borderWidth:1,borderColor:'#d7dee9',shadowColor:'#14284c',shadowOpacity:.04,shadowRadius:8,elevation:1,gap:8},jobTop:{flexDirection:'row',alignItems:'center',gap:7},companyMark:{width:34,height:34,borderRadius:9,backgroundColor:C.pale,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:C.line},companyMarkText:{fontSize:13,fontWeight:'900',color:C.brand},jobTitle:{fontSize:15,fontWeight:'900',color:C.ink,lineHeight:20,marginTop:1},companyText:{fontSize:12,fontWeight:'700',color:C.ink},postedDate:{fontSize:10,color:C.muted},cardIconButton:{width:30,height:30,borderRadius:9,alignItems:'center',justifyContent:'center'},cardSummary:{fontSize:10,color:C.ink,lineHeight:15},cardDescription:{fontSize:10,color:'#334155',lineHeight:15},blurredCompany:{filter:'blur(3px)'},priorityBadge:{flexDirection:'row',gap:3,alignItems:'center',borderRadius:20,backgroundColor:'#fff5d9',paddingHorizontal:7,paddingVertical:4},priorityText:{fontSize:8,fontWeight:'900',color:'#946200'},chipRow:{flexDirection:'row',flexWrap:'wrap',gap:5},tag:{flexDirection:'row',alignItems:'center',gap:4,borderRadius:10,paddingHorizontal:7,paddingVertical:4},tagText:{fontSize:10,fontWeight:'700',color:'#42516e',maxWidth:190},jobBottom:{borderTopWidth:1,borderTopColor:'#edf0f4',paddingTop:6,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:6},caption:{fontSize:8,fontWeight:'900',letterSpacing:1,color:'#8793a8'},jobSalary:{fontSize:11,fontWeight:'800',color:C.ink,marginTop:3},applyNowButton:{minHeight:34,minWidth:86,flexDirection:'row',alignItems:'center',justifyContent:'center',paddingHorizontal:10,borderRadius:9,backgroundColor:C.brand},applyNowText:{fontSize:11,fontWeight:'900',color:C.white},detailsButton:{minHeight:34,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:3,paddingHorizontal:3},detailsButtonText:{fontSize:11,fontWeight:'800',color:C.brand},
  centerCard:{flex:1,alignItems:'center',justifyContent:'center',gap:10},empty:{flex:1,alignItems:'center',justifyContent:'center',padding:30,gap:8},emptyIcon:{width:52,height:52,borderRadius:16,backgroundColor:C.pale,alignItems:'center',justifyContent:'center'},emptyTitle:{fontSize:16,fontWeight:'900',color:C.ink},textLink:{padding:8},linkText:{fontSize:12,fontWeight:'800',color:C.brand},errorCard:{alignItems:'center',gap:10,padding:20,backgroundColor:C.white,borderRadius:18,borderWidth:1,borderColor:'#fecaca'},errorTitle:{fontSize:15,fontWeight:'900',color:C.ink},primaryButton:{alignItems:'center',justifyContent:'center',paddingVertical:13,paddingHorizontal:18,backgroundColor:C.brand,borderRadius:13,marginTop:2},primaryButtonText:{fontSize:13,fontWeight:'900',color:C.white},input:{minHeight:46,borderWidth:1,borderColor:C.line,borderRadius:12,paddingHorizontal:12,paddingVertical:10,backgroundColor:C.white,color:C.ink,fontSize:13},fieldLabel:{fontSize:11,fontWeight:'800',color:'#334155'},errorText:{fontSize:12,color:C.red,lineHeight:18},
  modalShade:{flex:1,justifyContent:'flex-end',backgroundColor:'rgba(8,20,50,.42)'},sheet:{maxHeight:'94%',width:'100%',maxWidth:760,alignSelf:'center',backgroundColor:C.white,borderTopLeftRadius:24,borderTopRightRadius:24,padding:16,paddingTop:10},sheetDragHandle:{height:24,alignItems:'center',justifyContent:'center',marginBottom:4},sheetHandle:{width:40,height:4,borderRadius:3,backgroundColor:'#cbd5e1',alignSelf:'center',marginBottom:13},sheetHeader:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12,paddingBottom:12,borderBottomWidth:1,borderBottomColor:C.line,marginBottom:14},sheetTitle:{flex:1,fontSize:19,fontWeight:'900',color:C.ink},sheetHero:{flexDirection:'row',alignItems:'center',gap:12},companyMarkLarge:{width:50,height:50,borderRadius:16,backgroundColor:C.pale,alignItems:'center',justifyContent:'center'},companyMarkLargeText:{fontSize:16,fontWeight:'900',color:C.brand},sheetCompany:{fontSize:14,fontWeight:'900',color:C.ink,marginBottom:4},detailBlock:{gap:9},detailSectionHeading:{flexDirection:'row',alignItems:'center',gap:7},detailGrid:{flexDirection:'row',flexWrap:'wrap',gap:9},detailCell:{minWidth:'46%',flex:1,backgroundColor:C.white,padding:13,borderRadius:15,borderWidth:1,borderColor:C.line,shadowColor:'#14284c',shadowOpacity:.06,shadowRadius:6,elevation:1},overviewLabelRow:{flexDirection:'row',alignItems:'center',gap:7},overviewLabel:{fontSize:11,color:C.muted},detailValue:{fontSize:13,fontWeight:'800',color:C.ink,marginTop:6,lineHeight:18},detailPillRow:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:7},detailPill:{minHeight:31,maxWidth:'100%',flexDirection:'row',alignItems:'center',gap:6,paddingHorizontal:10,paddingVertical:6,borderRadius:20,borderWidth:1,borderColor:C.line,backgroundColor:'#f8fafc'},companyPill:{backgroundColor:'#edf4ff',borderColor:'#c9d9ff'},detailPillText:{fontSize:10,color:'#475569',fontWeight:'600',maxWidth:190},roleBadge:{paddingHorizontal:9,paddingVertical:6,borderRadius:18,backgroundColor:'#e6f7f3',borderWidth:1,borderColor:'#b7e3da'},roleBadgeText:{fontSize:11,fontWeight:'900',color:'#23877d'},descriptionCard:{padding:14,borderRadius:16,backgroundColor:C.canvas,borderWidth:1,borderColor:C.line,gap:9},detailCard:{backgroundColor:C.white,shadowColor:'#14284c',shadowOpacity:.07,shadowRadius:10,elevation:2},detailInfoCallout:{flexDirection:'row',alignItems:'flex-start',gap:8,padding:11,borderRadius:12,backgroundColor:'#eef7fb',borderWidth:1,borderColor:'#c7e5ee'},contactPrivacyNotice:{flexDirection:'row',alignItems:'flex-start',gap:8,padding:11,borderRadius:12,backgroundColor:'#fff7e3',borderWidth:1,borderColor:'#f1d99e'},privateContactPreview:{paddingHorizontal:12,paddingVertical:5,borderRadius:14,backgroundColor:'#f4f7fa',borderWidth:1,borderColor:C.line},privateContactRow:{minHeight:61,flexDirection:'row',alignItems:'center',gap:10,paddingVertical:9,borderBottomWidth:1,borderBottomColor:'#e6ebf1'},privateContactLabel:{fontSize:11,color:C.muted,marginBottom:4},privateContactValue:{fontSize:11,fontWeight:'700',color:'#8290a3'},unlockContactButton:{minHeight:52,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:9,paddingHorizontal:12,borderRadius:13,backgroundColor:C.brand,shadowColor:C.brand,shadowOpacity:.2,shadowRadius:8,elevation:3},unlockContactText:{fontSize:13,fontWeight:'900',color:C.white},viewPassesButton:{minHeight:48,alignItems:'center',justifyContent:'center',borderRadius:13,borderWidth:1,borderColor:'#cbd5e1',backgroundColor:C.white},viewPassesText:{fontSize:13,fontWeight:'800',color:C.ink},cardTitle:{fontSize:14,fontWeight:'900',color:C.ink},bodyText:{fontSize:12,lineHeight:19,color:'#475569'},contactLine:{paddingVertical:9,borderTopWidth:1,borderTopColor:C.line,gap:3},contactName:{fontSize:12,fontWeight:'800',color:C.ink},contactDetail:{fontSize:12,color:C.muted},contactOptionCard:{padding:11,borderWidth:1,borderColor:C.line,borderRadius:14,backgroundColor:C.white,gap:9},applyChannelRow:{flexDirection:'row',gap:8},channelButton:{minHeight:42,flex:1,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:7,paddingHorizontal:10,borderRadius:12,borderWidth:1},channelButtonText:{fontSize:11,fontWeight:'900'},applyContactSub:{fontSize:10,color:C.muted,marginTop:2},profileCard:{padding:16,borderRadius:18,backgroundColor:C.white,borderWidth:1,borderColor:C.line,alignItems:'center',gap:5},profileSection:{padding:14,borderRadius:16,backgroundColor:C.white,borderWidth:1,borderColor:C.line,gap:11},sectionHeadingRow:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:9},entryCard:{padding:11,borderRadius:13,borderWidth:1,borderColor:C.line,backgroundColor:'#fbfdff'},addButton:{minHeight:38,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:4,paddingHorizontal:10,borderRadius:11,borderWidth:1,borderColor:'#bfceff',backgroundColor:'#f2f6ff'},addButtonText:{fontSize:11,fontWeight:'800',color:C.brand},smallAction:{minHeight:34,alignItems:'center',justifyContent:'center',paddingHorizontal:11,borderRadius:10,backgroundColor:'#edf3ff'},smallActionText:{fontSize:11,fontWeight:'800',color:C.brand},smallDanger:{minHeight:34,alignItems:'center',justifyContent:'center',paddingHorizontal:10,borderRadius:10,backgroundColor:'#fff1f0'},smallDangerText:{fontSize:11,fontWeight:'800',color:C.red},segmentedControl:{flexDirection:'row',padding:4,borderRadius:13,backgroundColor:'#eef2ff'},segmentOption:{flex:1,minHeight:42,alignItems:'center',justifyContent:'center',borderRadius:10},segmentOptionActive:{backgroundColor:C.brand},segmentText:{fontSize:12,fontWeight:'800',color:C.muted},segmentTextActive:{color:C.white},presentBadge:{overflow:'hidden',paddingHorizontal:10,paddingVertical:6,borderRadius:16,backgroundColor:C.greenPale,color:C.green,fontSize:10,fontWeight:'900'},infoCallout:{flexDirection:'row',alignItems:'flex-start',gap:8,padding:11,borderRadius:12,backgroundColor:C.pale},totalExperienceCard:{flexDirection:'row',alignItems:'center',gap:8,padding:12,borderRadius:12,backgroundColor:C.pale},compactProfileCard:{minWidth:0,flexDirection:'row',alignItems:'center',gap:10,padding:12,borderRadius:16,backgroundColor:C.white,borderWidth:1,borderColor:C.line},profileAvatar:{width:46,height:46,borderRadius:16,backgroundColor:C.pale,alignItems:'center',justifyContent:'center',overflow:'hidden'},resumeIcon:{width:40,height:40,borderRadius:13,backgroundColor:C.pale,alignItems:'center',justifyContent:'center'},compactAction:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:4,borderWidth:1,borderColor:C.line,borderRadius:10,paddingHorizontal:9,paddingVertical:8},compactActionText:{fontSize:10,fontWeight:'800',color:C.brand},resumeRow:{flexDirection:'row',alignItems:'center',gap:8,padding:11,borderRadius:13,backgroundColor:C.white,borderWidth:1,borderColor:C.line},iconButtonSmall:{width:34,height:34,borderRadius:10,backgroundColor:'#f8fafc',alignItems:'center',justifyContent:'center'},profileName:{fontSize:14,fontWeight:'900',color:C.ink},signOut:{minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:7},signOutText:{fontSize:12,fontWeight:'800',color:C.red},planNote:{flexDirection:'row',alignItems:'flex-start',gap:10,padding:13,backgroundColor:C.greenPale,borderRadius:15},singleUnlock:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10,padding:15,borderRadius:16,backgroundColor:C.pale,borderWidth:1,borderColor:'#cad8ff'},singleUnlockTitle:{fontSize:13,fontWeight:'900',color:C.ink},singleUnlockSub:{flex:1,fontSize:10,color:C.muted},planCard:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:10,padding:14,backgroundColor:C.white,borderRadius:16,borderWidth:1,borderColor:C.line},planCardMobile:{width:'100%',minWidth:0,alignItems:'flex-start',gap:11,padding:14,backgroundColor:C.white,borderRadius:16,borderWidth:1,borderColor:C.line},planHeadingRow:{width:'100%',minWidth:0,flexDirection:'row',alignItems:'flex-start',justifyContent:'space-between',gap:8},planTitle:{fontSize:14,fontWeight:'900',color:C.ink},planDesc:{fontSize:10,color:C.muted,marginTop:4},planPrice:{fontSize:19,fontWeight:'900',color:C.ink},planDuration:{fontSize:10,color:C.muted},outlineButton:{borderWidth:1,borderColor:C.brand,borderRadius:11,paddingHorizontal:12,paddingVertical:8},outlineText:{fontSize:11,fontWeight:'800',color:C.brand},infoHero:{alignItems:'center',padding:18,borderRadius:18,backgroundColor:C.pale,gap:8},infoItem:{padding:13,borderRadius:14,backgroundColor:C.white,borderWidth:1,borderColor:C.line,flexDirection:'row',alignItems:'center',gap:9}
})
