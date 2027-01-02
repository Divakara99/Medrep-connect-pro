import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, BackHandler, Image, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, RefreshControl, ScrollView, Switch, Text, TextInput, View } from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { strToU8, zipSync } from 'fflate'
import * as Location from 'expo-location'
import { supabase } from './src/supabase'
import { CATEGORY_FIELDS, UNIVERSAL_OPTIONAL, UNIVERSAL_REQUIRED, VACANCY_CATEGORIES, isVacancyCategory, type VacancyCategory, type VacancyField } from '../src/data/vacancyCategories'
const navy = '#172554', blue = '#1D4ED8', actionBlue = '#2563EB', muted = '#64748b', line = '#e2e8f0', red = '#b42318'
const inputStyle = { backgroundColor: '#fff', borderWidth: 1, borderColor: line, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 12, color: navy, fontSize: 15 } as const

export default function AdminPortal({ onClose }: { onClose: () => void }) {
  const [screen, setScreen] = useState<'login' | 'mfa' | 'dashboard'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [otp, setOtp] = useState('')
  const [factorId, setFactorId] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const title = 'Admin login'

  // Keep an already signed-in job seeker session available when leaving this
  // separate staff area; staff credentials never become candidate access.
  const [previousSession, setPreviousSession] = useState<{ access_token: string; refresh_token: string } | null>(null)
  useEffect(() => { void supabase.auth.getSession().then(({ data }) => { if (data.session && data.session.user.app_metadata?.role !== 'admin') setPreviousSession({ access_token: data.session.access_token, refresh_token: data.session.refresh_token }) }) }, [])
  const exit = useCallback(async () => {
    await supabase.auth.signOut({ scope: 'local' })
    if (previousSession) await supabase.auth.setSession(previousSession).catch(() => undefined)
    onClose()
  }, [onClose, previousSession])
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { void exit(); return true })
    return () => sub.remove()
  }, [exit])

  async function signIn() {
    setLoading(true); setError(''); setNotice('')
    try {
      const result = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password })
      if (result.error) throw result.error
      const user = result.data.user
      const isAdmin = user?.app_metadata?.role === 'admin' || user?.app_metadata?.is_admin === true
      if (!isAdmin) {
        await supabase.auth.signOut({ scope: 'local' })
        throw new Error('This account is not an administrator.')
      }
      {
        const { data: required, error: settingError } = await supabase.rpc('admin_mfa_required')
        const mustVerify = settingError ? true : required !== false
        if (mustVerify) {
          const { data: factors, error: factorError } = await supabase.auth.mfa.listFactors()
          if (factorError) throw factorError
          const verified = (factors?.totp ?? []).find((factor) => factor.status === 'verified')
          if (!verified) throw new Error('Admin authenticator is required. Set up a verified authenticator for this account before using the native admin console.')
          const { data: assurance, error: assuranceError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
          if (assuranceError) throw assuranceError
          if (assurance?.currentLevel !== 'aal2') { setFactorId(verified.id); setScreen('mfa'); return }
        }
      }
      setScreen('dashboard')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Sign-in failed. Please try again.') }
    finally { setLoading(false) }
  }

  async function verifyCode() {
    setLoading(true); setError('')
    try {
      const challenge = await supabase.auth.mfa.challenge({ factorId })
      if (challenge.error || !challenge.data?.id) throw challenge.error ?? new Error('Could not start the authenticator check.')
      const verified = await supabase.auth.mfa.verify({ factorId, challengeId: challenge.data.id, code: otp.replace(/\D/g, '') })
      if (verified.error) throw verified.error
      setScreen('dashboard')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'That authenticator code was not accepted.') }
    finally { setLoading(false) }
  }

  if (screen === 'dashboard') return <SafeAreaView style={{ flex: 1, backgroundColor: '#f4f7fb' }} edges={['top','bottom','left','right']}>
    <AdminDashboard email={email.trim().toLowerCase()} onExit={() => void exit()} />
  </SafeAreaView>

  return <SafeAreaView style={{ flex: 1, backgroundColor: '#f4f7fb' }} edges={['top','bottom','left','right']}><View style={{ flex: 1, backgroundColor: '#f4f7fb' }}>
    <View style={{ height: 58, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 10, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: line }}>
      <Pressable onPress={() => void exit()} style={{ padding: 8 }}><Text style={{ color: blue, fontWeight: '800' }}>Close</Text></Pressable>
      <Image source={require('./assets/icon.png')} style={{ width: 32, height: 32, borderRadius: 10 }} accessibilityLabel="MedRep Connect Pro logo" />
      <Text style={{ flex: 1, color: navy, fontWeight: '800' }}>{title}</Text>
    </View>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 22 }} keyboardShouldPersistTaps="handled">
        <View style={{ width: '100%', maxWidth: 460, alignSelf: 'center', gap: 15, backgroundColor: '#fff', borderRadius: 22, padding: 22, borderWidth: 1, borderColor: line }}>
          <Image source={require('./assets/icon.png')} style={{ width: 62, height: 62, borderRadius: 18, alignSelf: 'center' }} accessibilityLabel="MedRep Connect Pro logo" />
          <Text style={{ color: navy, fontWeight: '900', fontSize: 23, textAlign: 'center' }}>{screen === 'mfa' ? 'Authenticator check' : 'Restricted administrator access'}</Text>
          <Text style={{ color: muted, fontSize: 13, textAlign: 'center' }}>{screen === 'mfa' ? 'Enter the six-digit code from your authenticator app.' : 'Sign in with your administrator account.'}</Text>
          {screen === 'login' ? <>
            <Text style={label}>Login ID (email)</Text><TextInput value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="username" placeholder="Enter your email" style={inputStyle} />
            <Text style={label}>Password</Text><View style={{ position: 'relative', justifyContent: 'center' }}><TextInput value={password} onChangeText={setPassword} secureTextEntry={!showPassword} autoComplete="current-password" placeholder="Enter your password" style={[inputStyle, { paddingRight: 48 }]} onSubmitEditing={() => void signIn()} /><Pressable accessibilityRole="button" accessibilityLabel={showPassword ? 'Hide password' : 'Show password'} onPress={() => setShowPassword((visible) => !visible)} hitSlop={8} style={{ position: 'absolute', right: 12, width: 32, height: 40, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color={muted}/></Pressable></View>
            <Pressable disabled={!email.trim() || loading} onPress={() => { void supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: 'https://medrepconnect.in/' }).then(({ error: resetError }) => setNotice(resetError ? resetError.message : 'If this is an admin account, reset instructions have been sent.')) }}><Text style={{ color: blue, fontWeight: '700', textAlign: 'right' }}>Forgot password?</Text></Pressable>
          </> : <><TextInput value={otp} onChangeText={(value) => setOtp(value.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" maxLength={6} placeholder="Six-digit code" style={[inputStyle, { textAlign: 'center', letterSpacing: 8, fontSize: 21 }]} /></>}
          {!!error && <Text accessibilityRole="alert" style={{ color: red, backgroundColor: '#fff1f0', padding: 10, borderRadius: 10 }}>{error}</Text>}
          {!!notice && <Text style={{ color: '#137347', backgroundColor: '#e7f7ef', padding: 10, borderRadius: 10 }}>{notice}</Text>}
          <Pressable disabled={loading || (screen === 'mfa' && otp.length !== 6)} onPress={() => void (screen === 'mfa' ? verifyCode() : signIn())} style={{ backgroundColor: blue, padding: 14, borderRadius: 12, alignItems: 'center', opacity: loading ? 0.65 : 1 }}>
            {loading ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '800' }}>{screen === 'mfa' ? 'Verify and continue' : 'Enter admin panel'}</Text>}
          </Pressable>
          {screen === 'mfa' && <Pressable onPress={() => { setScreen('login'); setOtp(''); setError('') }}><Text style={{ color: blue, textAlign: 'center', fontWeight: '700' }}>Back to sign in</Text></Pressable>}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  </View></SafeAreaView>
}

type ConsoleTab = 'Overview' | 'Users' | 'Vacancies' | 'Plans' | 'Tickets' | 'Delete Requests' | 'Profile' | 'Settings'
type ConsoleUser = { id: string; name: string; email: string; phone: string; role: string; isBlocked: boolean; blockedReason: string; blockedAt: string; address: string; city: string; state: string; pinCode: string; hq: string; workStatus: string; education: string[]; experienceCount: number; experienceDetails: string[]; profileData: Record<string, unknown>; subscribed: boolean; subscribedUntil: string; planName: string; joinedAt: string }
type LiveLocation = { user_id: string; latitude: number; longitude: number; accuracy_m: number | null; last_seen_at: string; location_updated_at: string | null }
type ConsoleVacancy = { id: string; status: string; expires_at?: string; data: Record<string, any> }
type ConsolePlan = { id: string; title: string; days: number; amount_paise: number; tagline: string; popular: boolean; active: boolean; play_product_id?: string | null; features?: string[] }
type ConsoleTicket = { id: string; user_id: string; kind: string; subject: string; message: string; status: string; admin_reply?: string | null; created_at: string; user_accounts?: { name?: string; email?: string } }
type DeleteRequest = { id: string; user_id: string | null; user_name: string; email: string; phone: string; reason: string; status: string; requested_at: string }

function xmlEscape(value: unknown): string {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\"/g, '&quot;').replace(/'/g, '&apos;')
}
function excelColumn(index: number): string {
  let value = index + 1, label = ''
  while (value > 0) { const remainder = (value - 1) % 26; label = String.fromCharCode(65 + remainder) + label; value = Math.floor((value - 1) / 26) }
  return label
}
function userExperienceDetails(user: ConsoleUser): string[] {
  const details = Array.isArray(user.experienceDetails) ? user.experienceDetails.filter(Boolean) : []
  const rawExperience = Array.isArray(user.profileData?.experience) ? user.profileData.experience : []
  const normalized = rawExperience.map((item) => {
    if (typeof item === 'string') return item.trim()
    if (!item || typeof item !== 'object' || Array.isArray(item)) return ''
    const row = item as Record<string, unknown>
    const pick = (...keys: string[]) => keys.map((key) => row[key]).find((value) => typeof value === 'string' && value.trim()) as string | undefined
    return [pick('companyName', 'company_name', 'company', 'employer'), pick('role', 'jobTitle', 'job_title', 'designation', 'title', 'position'), pick('hq', 'headquarters', 'location'), pick('startDate', 'start_date', 'fromDate', 'from'), pick('endDate', 'end_date', 'toDate', 'to'), pick('description', 'responsibilities', 'details')].filter(Boolean).join(' · ')
  }).filter(Boolean)
  return [...new Set([...details, ...normalized])]
}
function buildUsersWorkbook(users: ConsoleUser[]): Uint8Array {
  const excludedProfileKeys = new Set(['photoPath', 'photo_path', 'photoUrl', 'photo_url', 'resume', 'resumePath', 'resume_path', 'password'])
  const profileKeys = [...new Set(users.flatMap((user) => Object.keys(user.profileData ?? {}).filter((key) => !excludedProfileKeys.has(key))))].sort()
  const headers = ['Name', 'Email', 'Phone', 'Role', 'Account status', 'Work status', 'Joined', 'Plan', 'Plan expiry', 'City', 'State', 'Address', 'PIN code', 'HQ', 'Education', 'Experience count', 'Experience details', ...profileKeys.map((key) => `Profile: ${key}`)]
  const rows: unknown[][] = [headers, ...users.map((user) => [
    user.name, user.email, user.phone, user.role, user.isBlocked ? 'Blocked' : 'Active', user.workStatus,
    user.joinedAt, user.planName, user.subscribedUntil, user.city, user.state, user.address, user.pinCode, user.hq,
    user.education.join(' | '), user.experienceCount || userExperienceDetails(user).length, userExperienceDetails(user).join(' | '),
    ...profileKeys.map((key) => { const value = user.profileData?.[key]; return typeof value === 'string' ? value : value == null ? '' : JSON.stringify(value) }),
  ])]
  const cell = (column: number, row: number, value: unknown) => `<c r=\"${excelColumn(column)}${row + 1}\" t=\"inlineStr\"><is><t xml:space=\"preserve\">${xmlEscape(value)}</t></is></c>`
  const lastColumn = excelColumn(headers.length - 1)
  const widths = headers.map((header, column) => {
    const max = Math.max(header.length, ...rows.slice(1).map((row) => String(row[column] ?? '').length))
    return `<col min=\"${column + 1}\" max=\"${column + 1}\" width=\"${Math.min(42, Math.max(13, Math.ceil(max * 0.9)))}\" customWidth=\"1\"/>`
  }).join('')
  const sheetRows = rows.map((row, rowIndex) => `<row r=\"${rowIndex + 1}\">${row.map((value, columnIndex) => cell(columnIndex, rowIndex, value)).join('')}</row>`).join('')
  const worksheet = `<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><dimension ref=\"A1:${lastColumn}${rows.length}\"/><sheetViews><sheetView workbookViewId=\"0\"/></sheetViews><cols>${widths}</cols><sheetData>${sheetRows}</sheetData></worksheet>`
  const contentTypes = `<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/><Override PartName=\"/xl/worksheets/sheet1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/></Types>`
  const rootRels = `<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>`
  const workbook = `<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets><sheet name=\"Users\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>`
  const workbookRels = `<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet1.xml\"/></Relationships>`
  return zipSync({
    '[Content_Types].xml': strToU8(contentTypes),
    '_rels/.rels': strToU8(rootRels),
    'xl/workbook.xml': strToU8(workbook),
    'xl/_rels/workbook.xml.rels': strToU8(workbookRels),
    'xl/worksheets/sheet1.xml': strToU8(worksheet),
  })
}

function AdminDashboard({ email, onExit }: { email: string; onExit: () => void }) {
  const insets = useSafeAreaInsets()
  const [tab, setTab] = useState<ConsoleTab>('Overview')
  const [menuOpen, setMenuOpen] = useState(false)
  const [stats, setStats] = useState<Record<string, any> | null>(null)
  const [adminIdentity, setAdminIdentity] = useState<{ name: string; joinedAt: string; mfaVerified: boolean | null }>({ name: '', joinedAt: '', mfaVerified: null })
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null)
  const [users, setUsers] = useState<ConsoleUser[]>([])
  const [liveLocations, setLiveLocations] = useState<Record<string, LiveLocation>>({})
  const [onlinePresence, setOnlinePresence] = useState<Record<string, string>>({})
  const [vacancies, setVacancies] = useState<ConsoleVacancy[]>([])
  const [plans, setPlans] = useState<ConsolePlan[]>([])
  const [tickets, setTickets] = useState<ConsoleTicket[]>([])
  const [deleteRequests, setDeleteRequests] = useState<DeleteRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('All')
  const [vacancyFilter, setVacancyFilter] = useState('All')
  const [ticketReply, setTicketReply] = useState<Record<string, string>>({})
  const [ticketFilter, setTicketFilter] = useState<'Pending' | 'Resolved' | 'All'>('Pending')
  const [planDraft, setPlanDraft] = useState<ConsolePlan | null>(null)
  const [vacancyDraft, setVacancyDraft] = useState<ConsoleVacancy | null>(null)
  const [vacancyFormErrors, setVacancyFormErrors] = useState<Record<string, string>>({})
  const [vacancySaving, setVacancySaving] = useState(false)
  const vacancySavingRef = useRef(false)
  const [vacancyOptionalOpen, setVacancyOptionalOpen] = useState(false)
  const [vacancyCategoryOpen, setVacancyCategoryOpen] = useState(false)
  const [selectedUser, setSelectedUser] = useState<ConsoleUser | null>(null)
  const [selectedVacancy, setSelectedVacancy] = useState<ConsoleVacancy | null>(null)
  const [selectedTicket, setSelectedTicket] = useState<ConsoleTicket | null>(null)
  const [autoRefresh, setAutoRefresh] = useState(true)
  const [darkMode, setDarkMode] = useState(false)
  const [pushPreference, setPushPreference] = useState(true)

  async function getReadableError(cause: unknown, fallback: string): Promise<string> {
    if (cause && typeof cause === 'object') {
      const context = (cause as { context?: unknown }).context
      if (context && typeof context === 'object' && 'clone' in context && typeof context.clone === 'function') {
        try {
          const payload = await (context as Response).clone().json() as { error?: unknown; message?: unknown }
          if (typeof payload.error === 'string' && payload.error.trim()) return payload.error
          if (typeof payload.message === 'string' && payload.message.trim()) return payload.message
        } catch { /* Keep the SDK message below when the response is not JSON. */ }
      }
    }
    return cause instanceof Error ? cause.message : fallback
  }

  const reload = useCallback(async () => {
    setLoading(true); setError(''); setNotice('')
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
      const session = sessionData.session
      if (sessionError || !session || (session.user.app_metadata?.role !== 'admin' && session.user.app_metadata?.is_admin !== true)) throw new Error('Administrator session required. Sign in again.')
      const metadata = session.user.user_metadata ?? {}
      const firstName = typeof metadata.first_name === 'string' ? metadata.first_name.trim() : ''
      const lastName = typeof metadata.last_name === 'string' ? metadata.last_name.trim() : ''
      const name = [metadata.full_name, metadata.name, `${firstName} ${lastName}`.trim()].find((value) => typeof value === 'string' && value.trim()) as string | undefined
      let mfaVerified: boolean | null = null
      try {
        const { data: assurance } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
        mfaVerified = assurance?.currentLevel === 'aal2'
      } catch { /* Keep account and data refresh working if assurance lookup is unavailable. */ }
      setAdminIdentity({ name: name?.trim() || email.split('@')[0] || 'Administrator', joinedAt: session.user.created_at ?? '', mfaVerified })
      const { data: overview, error: overviewError } = await supabase.functions.invoke('admin-mobile-console', { body: { action: 'overview' } })
      if (overviewError) throw overviewError
      if (overview?.error) throw new Error(String(overview.error))
      const [{ data: userData, error: usersError }, vacancyResult, planResult, ticketResult, resolvedTicketsResult, deleteResult] = await Promise.all([
        supabase.functions.invoke('admin-mobile-console', { body: { action: 'users' } }),
        supabase.from('vacancies').select('id,status,expires_at,data').order('synced_at', { ascending: false }).limit(500),
        supabase.from('billing_plans').select('id,title,days,amount_paise,tagline,popular,active,play_product_id,features').order('days'),
        supabase.from('support_requests').select('id,user_id,kind,subject,message,status,admin_reply,created_at').order('created_at', { ascending: false }).limit(200),
        supabase.from('support_requests').select('id', { count: 'exact', head: true }).eq('status', 'resolved'),
        supabase.from('account_delete_requests').select('id,user_id,user_name,email,phone,reason,status,requested_at').eq('status', 'pending').order('requested_at', { ascending: true }),
      ])
      if (usersError) throw usersError
      if (userData?.error) throw new Error(String(userData.error))
      for (const result of [vacancyResult, planResult, ticketResult, resolvedTicketsResult, deleteResult]) if (result.error) throw result.error
      setStats({ ...(overview?.stats ?? {}), resolvedTickets: resolvedTicketsResult.count ?? 0 })
      setUsers(Array.isArray(userData?.users) ? userData.users as ConsoleUser[] : [])
      setVacancies(Array.isArray(vacancyResult.data) ? vacancyResult.data as ConsoleVacancy[] : [])
      setPlans(Array.isArray(planResult.data) ? planResult.data as ConsolePlan[] : [])
      setTickets(Array.isArray(ticketResult.data) ? ticketResult.data as ConsoleTicket[] : [])
      setDeleteRequests(Array.isArray(deleteResult.data) ? deleteResult.data as DeleteRequest[] : [])
      setLastSyncedAt(Date.now())
    } catch (cause) { setError(await getReadableError(cause, 'Admin dashboard could not be refreshed.')) }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void reload() }, [reload])
  const refreshLiveLocations = useCallback(async () => {
    const { data, error: presenceError } = await supabase.functions.invoke('admin-mobile-console', { body: { action: 'presence' } })
    if (presenceError || data?.error) return
    const online: Record<string, string> = {}
    for (const row of Array.isArray(data?.onlineUsers) ? data.onlineUsers : []) {
      if (typeof row?.user_id === 'string' && typeof row?.last_seen_at === 'string') online[row.user_id] = row.last_seen_at
    }
    const locations: Record<string, LiveLocation> = {}
    for (const row of Array.isArray(data?.locations) ? data.locations : []) {
      if (typeof row?.user_id === 'string' && Number.isFinite(Number(row.latitude)) && Number.isFinite(Number(row.longitude))) locations[row.user_id] = row as LiveLocation
    }
    setOnlinePresence(online)
    setLiveLocations(locations)
  }, [])
  useEffect(() => {
    if (tab !== 'Overview' && tab !== 'Users') return
    void refreshLiveLocations()
    const timer = setInterval(() => { void refreshLiveLocations() }, 15_000)
    return () => clearInterval(timer)
  }, [tab, refreshLiveLocations])
  useEffect(() => {
    if (!autoRefresh) return
    const timer = setInterval(() => { if (!loading && !busy) void reload() }, 60_000)
    return () => clearInterval(timer)
  }, [autoRefresh, loading, busy, reload])

  async function run(labelText: string, action: () => any, successText: string): Promise<boolean> {
    setBusy(true); setError(''); setNotice('')
    try { const result = await action(); if (result?.error) throw result.error; await reload(); setNotice(successText); return true }
    catch (cause) { setError(await getReadableError(cause, `${labelText} failed.`)); return false }
    finally { setBusy(false) }
  }
  function confirmDanger(title: string, message: string, action: () => void) {
    Alert.alert(title, `${message}\n\nThis action is permanent. Confirm once more to continue.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Review', onPress: () => Alert.alert(`Confirm ${title.toLowerCase()}`, message, [{ text: 'Cancel', style: 'cancel' }, { text: 'Confirm', style: 'destructive', onPress: action }]) },
    ])
  }
  const visibleUsers = users.filter((user) => {
    const text = `${user.name} ${user.email} ${user.phone}`.toLowerCase()
    if (query.trim() && !text.includes(query.trim().toLowerCase())) return false
    if (filter === 'Active') return !user.isBlocked
    if (filter === 'Blocked') return user.isBlocked
    if (filter === 'Fresher') return user.workStatus === 'Fresher'
    if (filter === 'Experienced') return user.workStatus === 'Experienced'
    if (filter === 'Subscribed') return user.subscribed
    return true
  })

  async function blockUser(user: ConsoleUser, blocked: boolean) {
    let reason = user.blockedReason
    if (blocked) {
      if (Platform.OS === 'ios') Alert.prompt('Block account', `Add an optional reason for ${user.name}.`, (value) => { reason = value ?? ''; confirmDanger('Block account', `Block ${user.email}?`, () => void run('Block account', () => supabase.rpc('admin_set_user_blocked', { p_user_id: user.id, p_blocked: true, p_reason: reason }), 'Account blocked.')) }, 'plain-text', user.blockedReason)
      else Alert.alert('Block account', `Block ${user.email}?`, [{ text: 'Cancel', style: 'cancel' }, { text: 'Block', style: 'destructive', onPress: () => confirmDanger('Block account', `Block ${user.email}?`, () => void run('Block account', () => supabase.rpc('admin_set_user_blocked', { p_user_id: user.id, p_blocked: true, p_reason: reason }), 'Account blocked.')) }])
    } else confirmDanger('Unblock account', `Restore sign-in and app access for ${user.email}?`, () => void run('Unblock account', () => supabase.rpc('admin_set_user_blocked', { p_user_id: user.id, p_blocked: false, p_reason: null }), 'Account unblocked.'))
  }
  async function removeUser(user: ConsoleUser, requestId?: string) {
    confirmDanger('Permanently delete account', `Delete ${user.email} and its profile, files, and account data?`, () => void run('Delete account', () => supabase.functions.invoke('admin-delete-user', { body: { userId: user.id, ...(requestId ? { requestId } : {}) } }), 'Account permanently deleted.'))
  }
  async function updateTicket(ticket: ConsoleTicket, status: 'open' | 'in_progress' | 'resolved') {
    const reply = (ticketReply[ticket.id] ?? ticket.admin_reply ?? '').trim()
    await run('Update ticket', () => supabase.rpc('admin_update_support_request', { p_id: ticket.id, p_status: status, p_reply: reply || null }), 'Ticket updated and reply saved.')
  }
  async function contactTicketUser(ticket: ConsoleTicket, channel: 'email' | 'call' | 'whatsapp') {
    const user = users.find((item) => item.id === ticket.user_id)
    if (!user) { setError('The ticket raiser could not be matched to a Supabase user record. Refresh and try again.'); return }
    const ticketNo = ticket.id.replace(/-/g, '').slice(-5).toUpperCase()
    const ticketTitle = ticket.subject.replace(/expo app/gi, 'MedRep Connect Pro app')
    const subject = `Re: ${ticketTitle} [Ticket #${ticketNo}]`
    const adminReply = (ticketReply[ticket.id] ?? ticket.admin_reply ?? '').trim()
    const body = `Hello ${user.name || 'there'},\n\nThank you for contacting MedRep Connect Pro support. We are following up on ticket #${ticketNo}.\nApp: MedRep Connect Pro\nTicket subject: ${ticketTitle}\nYour message: ${ticket.message}\nCurrent status: ${ticket.status.replace('_', ' ')}\nAdmin reply / note: ${adminReply || 'We have received your request and will follow up shortly.'}\n\nRegards,\nMedRep Connect Pro Support`
    const rawPhone = String(user.phone ?? '').trim()
    if ((channel === 'call' || channel === 'whatsapp') && !rawPhone) { setError('No phone number is available for this ticket raiser.'); return }
    if (channel === 'email' && !String(user.email ?? '').trim()) { setError('No email address is available for this ticket raiser.'); return }
    const phoneWithoutFormatting = rawPhone.replace(/[\s()-]/g, '')
    let digits = phoneWithoutFormatting.replace(/\D/g, '')
    if (digits.startsWith('00')) digits = digits.slice(2)
    if (digits.length === 10) digits = `91${digits}`
    const hasInternationalCountryCode = phoneWithoutFormatting.startsWith('+') || phoneWithoutFormatting.startsWith('00') || digits.startsWith('91')
    const validWhatsAppNumber = digits.length >= 11 && digits.length <= 15 && hasInternationalCountryCode
    const url = channel === 'email'
      ? `mailto:${encodeURIComponent(String(user.email ?? '').trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
      : channel === 'whatsapp'
        ? validWhatsAppNumber ? `https://wa.me/${digits}?text=${encodeURIComponent(body)}` : ''
        : `tel:${rawPhone.replace(/[^+\d]/g, '')}`
    if (!url) { setError('This phone number is not valid for WhatsApp. Use a 10-digit Indian number or a country-code number.'); return }
    try { await Linking.openURL(url) }
    catch { setError(channel === 'email' ? 'The email app could not be opened.' : channel === 'whatsapp' ? 'WhatsApp could not be opened.' : 'The phone dialer could not be opened.') }
  }
  async function savePlan() {
    if (!planDraft) return
    const plan = planDraft
    await run('Save plan', () => supabase.rpc('admin_save_billing_plan', {
      p_id: plan.id.trim(), p_title: plan.title.trim(), p_days: Number(plan.days), p_amount_paise: Number(plan.amount_paise),
      p_tagline: plan.tagline ?? '', p_popular: !!plan.popular, p_active: !!plan.active,
      p_play_product_id: plan.play_product_id ?? null, p_features: plan.features ?? [],
    }), 'Plan saved to Supabase.')
    setPlanDraft(null)
  }
  async function callVacancyContact(item: ConsoleVacancy) {
    const rawPhone = String(item.data?.phone ?? item.data?.contact ?? '').trim()
    const phone = rawPhone.split(/[;,]/, 1)[0].replace(/[^+\d]/g, '')
    if (!phone || phone.replace(/\D/g, '').length < 10) {
      setError('No valid hiring contact number is available for this vacancy.')
      return
    }
    try { await Linking.openURL(`tel:${phone}`) }
    catch { setError('The phone dialer could not be opened.') }
  }

  async function saveVacancy() {
    if (!vacancyDraft || vacancySavingRef.current || busy) return
    const item = vacancyDraft
    const raw = { ...item.data }
    const category: VacancyCategory = isVacancyCategory(String(raw.category ?? '')) ? String(raw.category) as VacancyCategory : VACANCY_CATEGORIES[0]
    const config = CATEGORY_FIELDS[category]
    const allCategoryFields = [...config.required, ...config.optional]
    const hqField = allCategoryFields.find((field) => ['hq', 'regional_hq', 'base_location'].includes(field.key))
    const storedHqValue = hqField ? raw[hqField.key] ?? (raw.meta as Record<string, unknown> | undefined)?.[hqField.key] : undefined
    const hqValues = hqField
      ? (Array.isArray(storedHqValue) ? storedHqValue : String(storedHqValue ?? '').split(/[\n,;]/))
          .map((value) => String(value ?? '').trim())
      : []
    const nextErrors: Record<string, string> = {}
    for (const field of [...UNIVERSAL_REQUIRED, ...config.required]) {
      if (field.key === hqField?.key) continue
      const value = String(raw[field.key] ?? (raw.meta as Record<string, unknown> | undefined)?.[field.key] ?? '').trim()
      if (!value) nextErrors[field.key] = `${field.label} is required.`
      if (field.key === 'phone' && !/^\+?[0-9 ()-]{10,18}$/.test(value)) nextErrors.phone = 'Enter a valid phone number.'
    }
    if (hqField && (!hqValues.length || hqValues.some((value) => !value))) nextErrors[hqField.key] = `${hqField.label} is required for every row. Remove blank HQ rows or enter a value.`
    const optional = [...new Map([...UNIVERSAL_OPTIONAL, ...config.optional].map((field) => [field.key, field])).values()]
    for (const field of optional) if (field.kind === 'email') {
      const value = String(raw[field.key] ?? (raw.meta as Record<string, unknown> | undefined)?.[field.key] ?? '').trim()
      if (value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) nextErrors[field.key] = 'Enter a valid email address.'
    }
    if (hqValues.some((value) => /[\n,;]/.test(value))) nextErrors[hqField?.key ?? 'hq'] = 'Enter each HQ as a separate row.'
    if (new Set(hqValues.map((value) => value.toLowerCase())).size !== hqValues.length) nextErrors[hqField?.key ?? 'hq'] = 'Remove duplicate HQ rows.'
    setVacancyFormErrors(nextErrors)
    if (Object.keys(nextErrors).length) { setError('Complete the highlighted required vacancy fields.'); return }
    vacancySavingRef.current = true
    setVacancySaving(true)
    try {
      const user = await supabase.auth.getUser()
      const userId = user.data.user?.id
      let posterName = email.split('@')[0] || 'Administrator'
      if (userId) {
        const { data: account } = await supabase.from('user_accounts').select('name').eq('user_id', userId).maybeSingle()
        if (typeof account?.name === 'string' && account.name.trim()) posterName = account.name.trim()
      }
      const allDynamic = [...config.required, ...config.optional]
      const meta = Object.fromEntries(allDynamic.map((field) => [field.key, field.key === hqField?.key ? hqValues[0] ?? '' : raw[field.key] ?? (raw.meta as Record<string, unknown> | undefined)?.[field.key] ?? '']))
      const core = Object.fromEntries(UNIVERSAL_REQUIRED.map((field) => [field.key, String(raw[field.key] ?? '').trim()]))
      const emailValue = String(raw.email ?? (raw.meta as Record<string, unknown> | undefined)?.email ?? '').trim().toLowerCase()
      const makeData = (hqValue?: string) => {
        const rowMeta = { ...meta, ...(hqField ? { [hqField.key]: hqValue ?? '' } : {}) }
        const location = String(rowMeta.city ?? rowMeta.base_location ?? rowMeta.location ?? '').trim()
        return {
          ...raw, ...core, ...(hqField ? { [hqField.key]: hqValue ?? '' } : {}), category, job_title: core.job_title, title: core.job_title,
          contact_name: core.contact_name, manager: core.contact_name, phone: core.phone, contact: core.phone,
          email: emailValue, managerEmail: emailValue,
          company: String(rowMeta.company_name ?? '').trim(), location, hq: String(rowMeta.hq ?? rowMeta.regional_hq ?? rowMeta.base_location ?? '').trim(),
          division: String(rowMeta.division ?? '').trim(), salary: String(rowMeta.salary ?? '').trim(),
          description: String(rowMeta.job_description ?? '').trim(), vacancyCount: String(rowMeta.no_of_vacancies ?? '').trim(),
          meta: rowMeta, postedBy: String(raw.postedBy ?? '').trim() || posterName, postedAt: raw.postedAt ?? Date.now(),
        }
      }
      if (item.id) {
        const data = makeData(hqValues.join(', '))
        const saved = await run('Save vacancy', () => supabase.from('vacancies').update({ data, status: item.status === 'pending_approval' ? 'active' : item.status || 'active', synced_at: new Date().toISOString() }).eq('id', item.id), 'Vacancy saved and active.')
        if (!saved) return
      } else {
        const hqs = hqField ? hqValues : ['']
        const rows = hqs.map((hq, index) => ({
          id: hqs.length === 1 ? `admin-${Date.now()}` : `admin-${Date.now()}-${index + 1}`,
          data: makeData(hq), status: 'active', expires_at: new Date(Date.now() + 90 * 86400000).toISOString(), synced_at: new Date().toISOString(),
        }))
        const saved = await run('Create vacancies', () => supabase.from('vacancies').insert(rows), `${rows.length} vacancy record${rows.length === 1 ? '' : 's'} created and active.`)
        if (!saved) return
      }
      setVacancyDraft(null); setVacancyFormErrors({}); setVacancyOptionalOpen(false)
    } finally { vacancySavingRef.current = false; setVacancySaving(false) }
  }

  async function setVacancyStatus(item: ConsoleVacancy, status: string) {
    await run('Update vacancy', () => supabase.from('vacancies').update({ status, synced_at: new Date().toISOString() }).eq('id', item.id), `Vacancy ${status === 'on_hold' ? 'put on hold' : 'updated'}.`)
  }
  async function archiveVacancy(item: ConsoleVacancy) {
    confirmDanger('Archive vacancy', `Soft-delete “${item.data?.title ?? item.id}”? It will be hidden from job seekers.`, () => void run('Archive vacancy', () => supabase.from('vacancies').update({ data: { ...item.data, deleted: true, deletedAt: Date.now() }, synced_at: new Date().toISOString() }).eq('id', item.id), 'Vacancy archived.'))
  }
  async function permanentlyDeleteVacancy(item: ConsoleVacancy) {
    confirmDanger('Permanently delete vacancy', `Permanently remove “${item.data?.title ?? item.id}”?`, () => confirmDanger('Final vacancy deletion', 'This cannot be undone.', () => void run('Delete vacancy', () => supabase.from('vacancies').delete().eq('id', item.id), 'Vacancy permanently deleted.')))
  }

  const tabs: ConsoleTab[] = ['Overview', 'Users', 'Vacancies', 'Plans', 'Tickets', 'Delete Requests', 'Profile', 'Settings']
  const tabIcons: Record<ConsoleTab, keyof typeof Ionicons.glyphMap> = { Overview: 'grid-outline', Users: 'people-outline', Vacancies: 'briefcase-outline', Plans: 'card-outline', Tickets: 'chatbubble-ellipses-outline', 'Delete Requests': 'trash-outline', Profile: 'person-outline', Settings: 'settings-outline' }
  const nav = <Modal visible={menuOpen} transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}><View style={{ flex: 1, flexDirection: 'row', backgroundColor: '#0f172a88' }}><View style={{ width: '84%', maxWidth: 360, backgroundColor: '#f4f7fb', paddingTop: Math.max(18, insets.top + 10), paddingBottom: Math.max(16, insets.bottom + 10), paddingHorizontal: 14 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 3, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: line }}><Image source={require('./assets/icon.png')} style={{ width: 40, height: 40, borderRadius: 12 }}/><View style={{ flex: 1 }}><Text style={{ color: navy, fontWeight: '900', fontSize: 15 }}>Admin menu</Text></View><Pressable accessibilityRole="button" accessibilityLabel="Close administrator menu" onPress={() => setMenuOpen(false)} style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: '#eaf0ff' }}><Ionicons name="close" size={21} color={blue}/></Pressable></View><ScrollView contentContainerStyle={{ gap: 6, paddingTop: 12 }}>{tabs.map((item) => { const selected = tab === item; return <Pressable key={item} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => { setTab(item); setQuery(''); setMenuOpen(false) }} style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, borderRadius: 12, backgroundColor: selected ? blue : '#fff' }}><Ionicons name={tabIcons[item]} size={19} color={selected ? '#fff' : blue}/><Text style={{ flex: 1, color: selected ? '#fff' : navy, fontSize: 13, fontWeight: '800' }}>{item}</Text>{item === 'Delete Requests' && deleteRequests.length > 0 ? <Text style={{ color: selected ? blue : '#fff', backgroundColor: selected ? '#fff' : red, overflow: 'hidden', borderRadius: 10, paddingHorizontal: 7, paddingVertical: 3, fontSize: 10, fontWeight: '900' }}>{deleteRequests.length}</Text> : null}</Pressable> })}</ScrollView></View><Pressable accessibilityRole="button" accessibilityLabel="Close administrator menu" onPress={() => setMenuOpen(false)} style={{ flex: 1 }} /></View></Modal>
  const searchBox = <TextInput value={query} onChangeText={setQuery} placeholder="Search" placeholderTextColor="#94a3b8" style={inputStyle} />
  const statCard = (title: string, value: string | number, target: ConsoleTab, detail?: string) => <Pressable key={title} accessibilityRole="button" onPress={() => { setTab(target); setQuery(''); if (title === 'Total users') setFilter('All'); else if (title === 'Blocked users') setFilter('Blocked'); else if (title === 'Active users') setFilter('Active'); else if (title === 'Active subscriptions') { setFilter('Subscribed'); setTab('Users') } else if (title === 'Active vacancies') setVacancyFilter('Active'); else if (title === 'On hold') setVacancyFilter('On hold'); else if (title === 'Expired vacancies') setVacancyFilter('Expired') }} style={[card, { padding: 10, gap: 3, flexBasis: '47%', flexGrow: 1, minHeight: 76 }]}><Text style={small}>{title} ›</Text><Text style={{ ...heading, fontSize: 20, color: blue }}>{value}</Text>{detail ? <Text style={small}>{detail}</Text> : null}</Pressable>
  async function exportUsers() {
    try { const file = new File(Paths.cache, `medrep-users-${new Date().toISOString().slice(0, 10)}.xlsx`); file.create({ overwrite: true }); await file.write(buildUsersWorkbook(visibleUsers)); if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', dialogTitle: 'Export user directory' }); else setNotice(`Excel file saved to ${file.uri}`) } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not export user details.') }
  }
  const draftCategory: VacancyCategory = isVacancyCategory(String(vacancyDraft?.data?.category ?? '')) ? String(vacancyDraft?.data?.category) as VacancyCategory : VACANCY_CATEGORIES[0]
  const draftConfig = CATEGORY_FIELDS[draftCategory]
  const draftHqKey = [...draftConfig.required, ...draftConfig.optional].find((field) => ['hq', 'regional_hq', 'base_location'].includes(field.key))?.key
  const draftUniversalKeys = new Set([...UNIVERSAL_REQUIRED, ...UNIVERSAL_OPTIONAL].map((field) => field.key))
  const draftOptionalFields = [...new Map(draftConfig.optional.map((field) => [field.key, field])).values()].filter((field) => !draftUniversalKeys.has(field.key))
  const updateVacancyField = (key: string, value: string | string[]) => setVacancyDraft((current) => current ? { ...current, data: { ...current.data, [key]: value } } : current)
  const updateVacancyHqRow = (index: number, value: string) => {
    if (!draftHqKey) return
    const stored = vacancyDraft?.data?.[draftHqKey]
    const rows = Array.isArray(stored) ? stored.map(String) : String(stored ?? '').split(/[\n,;]/).filter(Boolean)
    while (rows.length <= index) rows.push('')
    rows[index] = value
    updateVacancyField(draftHqKey, rows)
  }
  const renderVacancyField = (field: VacancyField, required: boolean) => {
    const stored = vacancyDraft?.data?.[field.key] ?? (vacancyDraft?.data?.meta as Record<string, unknown> | undefined)?.[field.key] ?? ''
    const value = Array.isArray(stored) ? stored.join(', ') : String(stored)
    return <View key={`${field.key}-${required}`} style={{ gap: 6 }}>
      <Text style={label}>{field.label}{required ? <Text style={{ color: red }}> *</Text> : null}</Text>
      {field.key === draftHqKey ? <View style={{ gap: 7 }}>{(Array.isArray(stored) ? stored.map(String) : String(stored ?? '').split(/[\n,;]/).filter(Boolean).length ? String(stored ?? '').split(/[\n,;]/).map((part) => part.trim()) : ['']).map((hq, index, rows) => <View key={`hq-${index}`} style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}><TextInput value={hq} onChangeText={(next) => updateVacancyHqRow(index, next)} placeholder={`${field.label} ${index + 1}`} style={[inputStyle, { flex: 1 }, vacancyFormErrors[field.key] ? { borderColor: red, backgroundColor: '#fff1f0' } : {}]} /><Pressable accessibilityRole="button" accessibilityLabel={`Remove ${field.label} row ${index + 1}`} disabled={rows.length <= 1} onPress={() => updateVacancyField(field.key, rows.filter((_, rowIndex) => rowIndex !== index))} style={{ padding: 10, opacity: rows.length <= 1 ? 0.35 : 1 }}><Text style={{ color: red, fontWeight: '800' }}>Remove</Text></Pressable></View>)}<Action title={`+ Add ${field.label}`} onPress={() => updateVacancyField(field.key, [...(Array.isArray(stored) ? stored.map(String) : String(stored ?? '').split(/[\n,;]/).filter(Boolean)), ''])} /></View> : field.options ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{field.options.map((option) => {
        const selected = value.split(',').map((part) => part.trim()).includes(option)
        return <Pressable key={option} onPress={() => updateVacancyField(field.key, field.kind === 'multi' ? (selected ? value.split(',').map((part) => part.trim()).filter((part) => part && part !== option).join(', ') : [...value.split(',').map((part) => part.trim()).filter(Boolean), option].join(', ')) : option)} style={{ paddingHorizontal: 9, paddingVertical: 7, borderRadius: 14, backgroundColor: selected ? blue : '#eaf0ff' }}><Text style={{ color: selected ? '#fff' : blue, fontWeight: '700', fontSize: 11 }}>{option}</Text></Pressable>
      })}</View> : <TextInput value={value} onChangeText={(next) => updateVacancyField(field.key, next)} multiline={field.kind === 'textarea'} keyboardType={field.kind === 'tel' ? 'phone-pad' : field.kind === 'email' ? 'email-address' : 'default'} autoCapitalize={field.kind === 'email' ? 'none' : 'sentences'} placeholder={field.placeholder ?? ''} style={[inputStyle, field.kind === 'textarea' ? { minHeight: 80, textAlignVertical: 'top' } : {}, vacancyFormErrors[field.key] ? { borderColor: red, backgroundColor: '#fff1f0' } : {}]} />}
      {vacancyFormErrors[field.key] ? <Text accessibilityRole="alert" style={{ color: red, fontSize: 11, fontWeight: '700' }}>⚠ {vacancyFormErrors[field.key]}</Text> : null}
    </View>
  }
  return <View style={{ flex: 1, backgroundColor: darkMode ? '#0f172a' : '#f4f7fb' }}>
    <Header title="Administrator console" email={email} onRefresh={() => void reload()} onMenu={() => setMenuOpen(true)} />
    {nav}
    {!!error && <Text accessibilityRole="alert" style={[errorBox, { marginHorizontal: 14, marginTop: 4 }]}>{error}</Text>}
    {!!notice && <Text style={[successBox, { marginHorizontal: 14, marginTop: 4 }]}>{notice}</Text>}
    {loading && !stats ? <View style={{ padding: 28 }}><ActivityIndicator color={blue} /><Text style={[small, { textAlign: 'center', marginTop: 8 }]}>Loading secure admin data…</Text></View> : <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 14, paddingBottom: Math.max(28, insets.bottom + 20), gap: 12 }} refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void reload()} tintColor={blue} colors={[blue]} />}>
      {tab === 'Overview' && <>
        <Text style={heading}>Live overview</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 9 }}>
          {statCard('Total users', stats?.totalUsers ?? '—', 'Users')}{statCard('Users online now', Object.keys(onlinePresence).length, 'Users', 'Signed-in app open in foreground')}{statCard('Active users', stats?.activeUsers ?? '—', 'Users')}{statCard('Blocked users', stats?.blockedUsers ?? '—', 'Users')}
          {statCard('Active vacancies', stats?.totalVacancies?.active ?? '—', 'Vacancies')}{statCard('On hold', stats?.totalVacancies?.onHold ?? '—', 'Vacancies')}{statCard('Expired vacancies', stats?.totalVacancies?.expired ?? '—', 'Vacancies')}
          {statCard('Active subscriptions', stats?.activeSubscriptions ?? '—', 'Users')}{statCard('Active plans', stats?.activePlans ?? '—', 'Plans')}{statCard('Open tickets', stats?.openTickets ?? '—', 'Tickets')}{statCard('Pending delete requests', stats?.pendingDeleteRequests ?? '—', 'Delete Requests')}
        </View>
        <Text style={small}>Tap a section above to manage records. Pull down to refresh live Supabase data.</Text>
      </>}
      {tab === 'Users' && <>
        <Text style={heading}>User directory · {visibleUsers.length}</Text>{searchBox}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>{['All','Active','Blocked','Fresher','Experienced','Subscribed'].map((value) => <Pressable key={value} onPress={() => setFilter(value)} style={{ paddingHorizontal: 11, paddingVertical: 8, borderRadius: 15, backgroundColor: filter === value ? blue : '#eaf0ff' }}><Text style={{ color: filter === value ? '#fff' : blue, fontWeight: '700', fontSize: 12 }}>{value}</Text></Pressable>)}</ScrollView>
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}><Action title="Download Excel" disabled={!visibleUsers.length} onPress={() => void exportUsers()} /></View>
        {visibleUsers.map((user) => <Pressable key={user.id} accessibilityRole="button" onPress={() => setSelectedUser(user)} style={card}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}><Text style={[heading, { flex: 1 }]}>{user.name}</Text><Pill text={user.isBlocked ? 'Blocked' : user.subscribed ? 'Subscribed' : 'Active'} /></View>
          <Text style={body} numberOfLines={1}>{user.email}{user.phone ? ` · ${user.phone}` : ''}</Text>
          <Text style={small}>{user.workStatus || 'Work status not set'} · {user.experienceCount || userExperienceDetails(user).length} experience entr{(user.experienceCount || userExperienceDetails(user).length) === 1 ? 'y' : 'ies'} · Tap for details ›</Text>
          {onlinePresence[user.id] ? liveLocations[user.id] ? <Text style={{ color: '#137347', fontSize: 11, fontWeight: '700' }}>● Online now · Sharing location {Number(liveLocations[user.id].latitude).toFixed(4)}, {Number(liveLocations[user.id].longitude).toFixed(4)}</Text> : <Text style={{ color: '#137347', fontSize: 11, fontWeight: '700' }}>● Online now · Location not shared</Text> : <Text style={{ color: muted, fontSize: 10 }}>○ Offline · App is not currently open</Text>}
        </Pressable>)}
        {!visibleUsers.length && <Text style={card}>No users match this search or filter.</Text>}
      </>}
      {tab === 'Vacancies' && <>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><Text style={heading}>Vacancies · {vacancies.length}</Text><Action title="+ Create" onPress={() => { setVacancyFormErrors({}); setVacancyDraft({ id: '', status: 'active', data: { title: '', job_title: '', category: VACANCY_CATEGORIES[0], contact_name: '', phone: '', experience: '', qualification: '', email: '', meta: {} } }) }} /></View>
        {searchBox}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>{['All','Active','On hold','Expired','Archived'].map((value) => <Pressable key={value} onPress={() => setVacancyFilter(value)} style={{ paddingHorizontal: 11, paddingVertical: 8, borderRadius: 15, backgroundColor: vacancyFilter === value ? blue : '#eaf0ff' }}><Text style={{ color: vacancyFilter === value ? '#fff' : blue, fontWeight: '700', fontSize: 12 }}>{value}</Text></Pressable>)}</ScrollView>
        {vacancies.filter((item) => {
          const archived = item.data?.deleted === true || item.data?.deleted === 'true'
          const statusMatches = vacancyFilter === 'All' || (vacancyFilter === 'Archived' ? archived : !archived && (vacancyFilter === 'On hold' ? item.status === 'on_hold' : vacancyFilter === 'Expired' ? item.status === 'expired' || Boolean(item.expires_at && Date.parse(item.expires_at) <= Date.now()) : item.status === 'active'))
          return statusMatches && (!query || `${item.data?.title} ${item.data?.company} ${item.data?.location}`.toLowerCase().includes(query.toLowerCase()))
        }).map((item) => {
          const posterPhone = String(item.data?.phone ?? item.data?.contact ?? '').trim()
          const posterName = String(item.data?.postedBy ?? '').trim() || 'Unknown poster'
          const postedAt = item.data?.postedAt
          return <View key={item.id} style={card}>
            <Pressable accessibilityRole="button" onPress={() => setSelectedVacancy(item)}><Text style={heading}>{item.data?.title ?? 'Untitled vacancy'} ›</Text><Text style={body}>{item.data?.company ?? ''} · {item.data?.location ?? ''}</Text><Text style={small}>Status: {item.data?.deleted ? 'archived' : item.status} · Posted by {posterName}</Text><Text style={small}>Posted {formatVacancyPostDate(postedAt)} · {vacancyAgeLabel(postedAt)} · ID {item.id}</Text>{posterPhone ? <Text style={small}>Hiring contact: {posterPhone}</Text> : <Text style={small}>Hiring contact number not available</Text>}</Pressable>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>{posterPhone ? <Action title="Call contact" disabled={busy} onPress={() => void callVacancyContact(item)} /> : null}<Action title="Edit" disabled={busy} onPress={() => setVacancyDraft({ ...item, data: { ...item.data } })} /><Action title={item.status === 'on_hold' ? 'Unhold' : 'Hold'} disabled={busy} onPress={() => void setVacancyStatus(item, item.status === 'on_hold' ? 'active' : 'on_hold')} /><Action title={item.data?.deleted ? 'Restore' : 'Archive'} disabled={busy} onPress={() => item.data?.deleted ? void run('Restore vacancy', () => supabase.from('vacancies').update({ data: { ...item.data, deleted: false }, status: 'active' }).eq('id', item.id), 'Vacancy restored.') : void archiveVacancy(item)} /><Pressable disabled={busy} onPress={() => void permanentlyDeleteVacancy(item)} style={{ backgroundColor: '#fff1f0', paddingHorizontal: 12, paddingVertical: 11, borderRadius: 11 }}><Text style={{ color: red, fontWeight: '800' }}>Permanently delete</Text></Pressable></View>
          </View>
        })}
      </>}
      {tab === 'Plans' && <>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><Text style={heading}>Plans · {plans.length}</Text><Action title="+ New plan" onPress={() => setPlanDraft({ id: '', title: '', days: 30, amount_paise: 10000, tagline: '', popular: false, active: true, features: [] })} /></View>
        {plans.map((plan) => <View key={plan.id} style={card}><Text style={heading}>{plan.title} · ₹{(plan.amount_paise / 100).toFixed(0)}</Text><Text style={body}>{plan.days} days · {plan.active ? 'Enabled' : 'Disabled'}{plan.tagline ? ` · ${plan.tagline}` : ''}</Text>{plan.features?.length ? <Text style={small}>{plan.features.join(' · ')}</Text> : null}<View style={{ flexDirection: 'row', gap: 8 }}><Action title="Edit" onPress={() => setPlanDraft({ ...plan })} /><Action title={plan.active ? 'Disable' : 'Enable'} disabled={busy} onPress={() => void run('Update plan', () => supabase.rpc('admin_save_billing_plan', { p_id: plan.id, p_title: plan.title, p_days: plan.days, p_amount_paise: plan.amount_paise, p_tagline: plan.tagline ?? '', p_popular: plan.popular, p_active: !plan.active, p_play_product_id: plan.play_product_id ?? null, p_features: plan.features ?? [] }), `Plan ${plan.active ? 'disabled' : 'enabled'}.`)} /><Pressable disabled={busy} onPress={() => confirmDanger('Delete plan', `Delete “${plan.title}”? Plans with payment history are protected.`, () => void run('Delete plan', () => supabase.rpc('admin_delete_billing_plan', { p_id: plan.id }), 'Plan deleted.'))} style={{ backgroundColor: '#fff1f0', paddingHorizontal: 12, paddingVertical: 11, borderRadius: 11 }}><Text style={{ color: red, fontWeight: '800' }}>Delete</Text></Pressable></View></View>)}
      </>}
      {tab === 'Tickets' && <>
        {(() => {
          const pendingTickets = tickets.filter((ticket) => ticket.status !== 'resolved')
          const resolvedTickets = tickets.filter((ticket) => ticket.status === 'resolved')
          const shownTickets = ticketFilter === 'Pending' ? pendingTickets : ticketFilter === 'Resolved' ? resolvedTickets : tickets
          return <>
            <Text style={heading}>Support tickets · {pendingTickets.length} pending · {resolvedTickets.length} resolved</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>{(['Pending', 'Resolved', 'All'] as const).map((value) => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: ticketFilter === value }} onPress={() => setTicketFilter(value)} style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: ticketFilter === value ? blue : '#eaf0ff' }}><Text style={{ color: ticketFilter === value ? '#fff' : blue, fontSize: 12, fontWeight: '800' }}>{value} · {value === 'Pending' ? pendingTickets.length : value === 'Resolved' ? resolvedTickets.length : tickets.length}</Text></Pressable>)}</View>
            {shownTickets.map((ticket) => {
              const ticketUser = users.find((item) => item.id === ticket.user_id)
              const ticketTitle = ticket.subject.replace(/expo app/gi, 'MedRep Connect Pro app')
              return <View key={ticket.id} style={card}>
                <Pressable accessibilityRole="button" onPress={() => setSelectedTicket(ticket)}><Text style={heading}>{ticketTitle} ›</Text><Text style={small}>{ticket.kind} · {ticket.status.replace('_',' ')} · {new Date(ticket.created_at).toLocaleString('en-IN')}</Text></Pressable>
                <View style={{ padding: 10, borderRadius: 10, backgroundColor: '#f8fafc', gap: 3 }}><Text style={{ color: navy, fontSize: 13, fontWeight: '800' }}>Raised by {ticketUser?.name || 'User'}</Text><Text style={small}>{ticketUser?.email || 'No email on account'} · {ticketUser?.phone || 'No phone on account'}</Text></View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}><Action title="Email reply" disabled={!ticketUser?.email} onPress={() => void contactTicketUser(ticket, 'email')} /><Action title="WhatsApp reply" onPress={() => void contactTicketUser(ticket, 'whatsapp')} /><Action title="Call user" onPress={() => void contactTicketUser(ticket, 'call')} /></View>
                <Text style={body}>{ticket.message}</Text>{ticket.admin_reply ? <Text style={body}>Current reply: {ticket.admin_reply}</Text> : null}
                {ticket.status !== 'resolved' && <><TextInput value={ticketReply[ticket.id] ?? ticket.admin_reply ?? ''} onChangeText={(value) => setTicketReply((current) => ({ ...current, [ticket.id]: value }))} placeholder="Reply visible to the user" multiline style={[inputStyle, { minHeight: 65, textAlignVertical: 'top' }]} /><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}><Action title="Open" disabled={busy || ticket.status === 'open'} onPress={() => void updateTicket(ticket, 'open')} /><Action title="In Progress" disabled={busy || ticket.status === 'in_progress'} onPress={() => void updateTicket(ticket, 'in_progress')} /><Action title="Resolve & reply" disabled={busy} onPress={() => void updateTicket(ticket, 'resolved')} /></View></>}
              </View>
            })}
            {!shownTickets.length && <Text style={card}>No {ticketFilter.toLowerCase()} tickets.</Text>}
          </>
        })()}
      </>}
      {tab === 'Profile' && <AdminProfilePanel
        email={email}
        name={adminIdentity.name}
        joinedAt={adminIdentity.joinedAt}
        mfaVerified={adminIdentity.mfaVerified}
        lastSyncedAt={lastSyncedAt}
        resolvedTickets={stats?.resolvedTickets}
        refreshing={loading}
        onRefresh={() => void reload()}
      />}
      {tab === 'Settings' && <View style={[card, { padding: 18, gap: 14, backgroundColor: darkMode ? '#172033' : '#fff', borderColor: darkMode ? '#334155' : line }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}><View style={{ width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: darkMode ? '#26344c' : '#f1f5f9' }}><Ionicons name="settings-outline" size={24} color={darkMode ? '#dbeafe' : '#475569'}/></View><View style={{ flex: 1 }}><Text style={{ color: darkMode ? '#f8fafc' : navy, fontSize: 22, fontWeight: '900' }}>Settings</Text><Text style={{ color: darkMode ? '#cbd5e1' : muted, fontSize: 12 }}>Admin console preferences</Text></View></View>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 13, borderRadius: 12, backgroundColor: darkMode ? '#172b45' : '#eff6ff', borderWidth: 1, borderColor: darkMode ? '#36577e' : '#bfdbfe' }}><Ionicons name="server-outline" size={19} color={blue}/><Text style={{ flex: 1, color: darkMode ? '#dbeafe' : '#1e3a5f', fontSize: 12, lineHeight: 18 }}>Data is loaded from the active Supabase admin session. Use refresh to sync users, vacancies, plans and support requests.</Text></View>
        <Pressable accessibilityRole="button" disabled={loading} onPress={() => void reload()} style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 14, borderRadius: 12, backgroundColor: blue, opacity: loading ? 0.65 : 1 }}><Ionicons name="refresh" size={19} color="#fff"/><Text style={{ color: '#fff', fontSize: 14, fontWeight: '800' }}>{loading ? 'Refreshing…' : 'Refresh dashboard'}</Text></Pressable>
        <Pressable accessibilityRole="button" onPress={onExit} style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 12, borderWidth: 1, borderColor: '#f1b9b8', backgroundColor: '#fff4f3' }}><Ionicons name="log-out-outline" size={18} color={red}/><Text style={{ color: red, fontWeight: '800', fontSize: 13 }}>Sign out</Text></Pressable>
        <View style={{ height: 1, backgroundColor: darkMode ? '#334155' : line, marginTop: 4 }}/>
        <Text style={{ color: darkMode ? '#f8fafc' : navy, fontSize: 14, fontWeight: '800' }}>Session &amp; Sync</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}><Text style={{ color: darkMode ? '#e2e8f0' : navy, fontSize: 12 }}>Last synced</Text><Text style={{ color: '#15803d', fontSize: 12, fontWeight: '700' }}>{lastSyncedAt ? `✓ Just now · ${new Date(lastSyncedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}` : 'Not synced yet'}</Text></View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text style={{ color: darkMode ? '#e2e8f0' : navy, fontSize: 12 }}>Supabase session</Text><Text style={{ color: '#15803d', backgroundColor: '#ecfdf5', overflow: 'hidden', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 4, fontSize: 10, fontWeight: '800' }}>Connected</Text></View>
        <Text style={{ color: darkMode ? '#f8fafc' : navy, fontSize: 14, fontWeight: '800', marginTop: 4 }}>Console Settings</Text>
        {([{ label: 'Enable push notifications', value: pushPreference, onChange: setPushPreference }, { label: 'Dark mode', value: darkMode, onChange: setDarkMode }, { label: 'Auto-refresh dashboard', value: autoRefresh, onChange: setAutoRefresh }] as const).map((item) => <View key={item.label} style={{ minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}><Text style={{ color: darkMode ? '#e2e8f0' : navy, fontSize: 12 }}>{item.label}</Text><Switch value={item.value} onValueChange={item.onChange} trackColor={{ false: '#cbd5e1', true: blue }} thumbColor="#fff" accessibilityLabel={item.label}/></View>)}
        <View style={{ height: 1, backgroundColor: darkMode ? '#334155' : line, marginTop: 4 }}/><Text style={{ color: '#94a3b8', fontSize: 10, textAlign: 'center' }}>MedRep Connect Pro · Supabase Admin Console</Text>
      </View>}
      {tab === 'Delete Requests' && <><Text style={heading}>Pending account deletion · {deleteRequests.length}</Text>{deleteRequests.map((request) => <View key={request.id} style={card}><Text style={heading}>{request.user_name}</Text><Text style={body}>{request.email} · {request.phone}</Text><Text style={small}>Requested {new Date(request.requested_at).toLocaleString('en-IN')}</Text><Text style={body}>{request.reason}</Text><View style={{ flexDirection: 'row', gap: 8 }}><Pressable disabled={busy || !request.user_id} onPress={() => { const target = users.find((item) => item.id === request.user_id); if (target) removeUser(target, request.id); else setError('User account could not be matched to this request.') }} style={{ backgroundColor: '#fff1f0', paddingHorizontal: 12, paddingVertical: 11, borderRadius: 11 }}><Text style={{ color: red, fontWeight: '800' }}>Approve & permanently delete</Text></Pressable><Action title="Reject" disabled={busy} onPress={() => confirmDanger('Reject deletion request', `Reject ${request.email}'s account deletion request?`, () => void run('Reject request', () => supabase.rpc('admin_reject_account_delete_request', { p_request_id: request.id, p_note: 'Rejected by administrator.' }), 'Deletion request rejected.'))} /></View></View>)}{!deleteRequests.length && <Text style={card}>No pending deletion requests.</Text>}</>}
    </ScrollView>}
    <Modal visible={!!selectedUser} transparent animationType="slide" onRequestClose={() => setSelectedUser(null)}><View style={{ flex: 1, backgroundColor: '#0f172a88', justifyContent: 'center', padding: 14, paddingTop: Math.max(14, insets.top + 8), paddingBottom: Math.max(14, insets.bottom + 8) }}><ScrollView contentContainerStyle={[card, { gap: 8 }]}><Text style={heading}>User details</Text>{selectedUser ? <><Detail label="Name" value={selectedUser.name} /><Detail label="Email" value={selectedUser.email} /><Detail label="Phone" value={selectedUser.phone} /><Detail label="Role / status" value={`${selectedUser.role} · ${selectedUser.isBlocked ? 'Blocked' : 'Active'}`} /><Detail label="Work status" value={selectedUser.workStatus || 'Not specified'} /><Detail label="Joined" value={selectedUser.joinedAt ? new Date(selectedUser.joinedAt).toLocaleDateString('en-IN') : '—'} /><Detail label="Plan" value={`${selectedUser.planName || 'None'}${selectedUser.subscribedUntil ? ` · until ${new Date(selectedUser.subscribedUntil).toLocaleDateString('en-IN')}` : ''}`} /><Detail label="Address" value={[selectedUser.address, selectedUser.city, selectedUser.state, selectedUser.pinCode].filter(Boolean).join(', ')} /><Detail label="App presence" value={onlinePresence[selectedUser.id] ? `Online now · last heartbeat ${new Date(onlinePresence[selectedUser.id]).toLocaleTimeString('en-IN')}` : 'Offline · app is not currently open'} />{liveLocations[selectedUser.id] ? <Detail label="Current location · shared by user" value={`${Number(liveLocations[selectedUser.id].latitude).toFixed(6)}, ${Number(liveLocations[selectedUser.id].longitude).toFixed(6)} · accuracy ${liveLocations[selectedUser.id].accuracy_m ?? '—'} m · updated ${new Date(liveLocations[selectedUser.id].last_seen_at).toLocaleTimeString('en-IN')}`} /> : <Detail label="Live location" value="Not currently shared by this user" />}<Detail label="HQ" value={selectedUser.hq} /><Detail label="Education" value={selectedUser.education.join(' · ')} /><Detail label="Experience" value={userExperienceDetails(selectedUser).join('\n') || `${selectedUser.experienceCount} entries`} />{Object.entries(selectedUser.profileData ?? {}).filter(([key, value]) => !['education','experience','photoPath','photo_url','resume'].includes(key) && typeof value === 'string' && value.trim()).map(([key, value]) => <Detail key={key} label={key.replace(/([A-Z])/g, ' $1')} value={String(value)} />)}<View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}><Action title={selectedUser.isBlocked ? 'Unblock' : 'Block'} disabled={busy || selectedUser.role === 'admin'} onPress={() => void blockUser(selectedUser, !selectedUser.isBlocked)} /><Action title="Close" onPress={() => setSelectedUser(null)} /></View></> : null}</ScrollView></View></Modal>
    <Modal visible={!!selectedVacancy} transparent animationType="slide" onRequestClose={() => setSelectedVacancy(null)}><View style={{ flex: 1, backgroundColor: '#0f172a88', justifyContent: 'center', padding: 14, paddingTop: Math.max(14, insets.top + 8), paddingBottom: Math.max(14, insets.bottom + 8) }}><ScrollView contentContainerStyle={[card, { gap: 8 }]}><Text style={heading}>Vacancy details</Text>{selectedVacancy ? <>{Object.entries({ ...(selectedVacancy.data ?? {}), ...((selectedVacancy.data?.meta && typeof selectedVacancy.data.meta === 'object') ? selectedVacancy.data.meta : {}) }).filter(([key, value]) => !['meta','deleted'].includes(key) && value != null && String(value).trim()).map(([key, value]) => <Detail key={key} label={key.replace(/([A-Z_])/g, ' $1')} value={Array.isArray(value) ? value.join(', ') : String(value)} />)}<Detail label="Status" value={selectedVacancy.status} /><Action title="Edit vacancy" onPress={() => { const item = selectedVacancy; setSelectedVacancy(null); setVacancyDraft({ ...item, data: { ...item.data } }) }} /><Action title="Close" onPress={() => setSelectedVacancy(null)} /></> : null}</ScrollView></View></Modal>
    <Modal visible={!!selectedTicket} transparent animationType="slide" onRequestClose={() => setSelectedTicket(null)}><View style={{ flex: 1, backgroundColor: '#0f172a88', justifyContent: 'center', padding: 14, paddingTop: Math.max(14, insets.top + 8), paddingBottom: Math.max(14, insets.bottom + 8) }}><ScrollView contentContainerStyle={[card, { gap: 8 }]}><Text style={heading}>Support ticket details</Text>{selectedTicket ? <><Detail label="Subject" value={selectedTicket.subject.replace(/expo app/gi, 'MedRep Connect Pro app')} /><Detail label="Type / status" value={`${selectedTicket.kind} · ${selectedTicket.status}`} /><Detail label="User" value={`${selectedTicket.user_accounts?.name ?? users.find((user) => user.id === selectedTicket.user_id)?.name ?? selectedTicket.user_id} · ${selectedTicket.user_accounts?.email ?? users.find((user) => user.id === selectedTicket.user_id)?.email ?? ''}`} /><Detail label="Submitted" value={new Date(selectedTicket.created_at).toLocaleString('en-IN')} /><Detail label="Query" value={selectedTicket.message} /><Detail label="Admin reply" value={selectedTicket.admin_reply || 'No reply yet'} /><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}><Action title="Email reply" onPress={() => void contactTicketUser(selectedTicket, 'email')} /><Action title="WhatsApp reply" onPress={() => void contactTicketUser(selectedTicket, 'whatsapp')} /><Action title="Call user" onPress={() => void contactTicketUser(selectedTicket, 'call')} /></View><TextInput value={ticketReply[selectedTicket.id] ?? selectedTicket.admin_reply ?? ''} onChangeText={(value) => setTicketReply((current) => ({ ...current, [selectedTicket.id]: value }))} placeholder="Reply visible to the user" multiline style={[inputStyle, { minHeight: 70, textAlignVertical: 'top' }]} /><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}><Action title="Open" disabled={busy} onPress={() => void updateTicket(selectedTicket, 'open')} /><Action title="In Progress" disabled={busy} onPress={() => void updateTicket(selectedTicket, 'in_progress')} /><Action title="Resolve & reply" disabled={busy} onPress={() => void updateTicket(selectedTicket, 'resolved')} /><Action title="Close" onPress={() => setSelectedTicket(null)} /></View></> : null}</ScrollView></View></Modal>
    <Modal visible={!!planDraft} transparent animationType="slide" onRequestClose={() => setPlanDraft(null)}><View style={{ flex: 1, backgroundColor: '#0f172a88', justifyContent: 'center', padding: 16, paddingTop: Math.max(16, insets.top + 8), paddingBottom: Math.max(16, insets.bottom + 8) }}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[card, { gap: 10 }]}><Text style={heading}>{planDraft?.id ? 'Edit plan' : 'Create plan'}</Text>{(['id','title','days','amount_paise','tagline','play_product_id'] as const).map((key) => <View key={key}><Text style={label}>{key === 'amount_paise' ? 'Price (paise)' : key === 'play_product_id' ? 'Play Store product ID' : key}</Text><TextInput value={String(planDraft?.[key] ?? '')} onChangeText={(value) => setPlanDraft((p) => p ? ({ ...p, [key]: key === 'days' || key === 'amount_paise' ? Number(value.replace(/\D/g,'')) : value } as ConsolePlan) : p)} keyboardType={key === 'days' || key === 'amount_paise' ? 'number-pad' : 'default'} style={inputStyle} /></View>)}<Text style={small}>Features (one per line)</Text><TextInput value={(planDraft?.features ?? []).join('\n')} onChangeText={(value) => setPlanDraft((p) => p ? { ...p, features: value.split('\n').filter(Boolean) } : p)} multiline style={[inputStyle, { minHeight: 80 }]} /><View style={{ flexDirection: 'row', gap: 8 }}><Action title="Cancel" onPress={() => setPlanDraft(null)} /><Action title="Save plan" disabled={busy} onPress={() => void savePlan()} /></View></ScrollView></View></Modal>
    <Modal visible={!!vacancyDraft} transparent animationType="slide" onRequestClose={() => setVacancyDraft(null)}><View style={{ flex: 1, backgroundColor: '#0f172a88', justifyContent: 'center', padding: 16, paddingTop: Math.max(16, insets.top + 8), paddingBottom: Math.max(16, insets.bottom + 8) }}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[card, { gap: 12 }]}><Text style={heading}>{vacancyDraft?.id ? 'Edit vacancy' : 'Create vacancy'}</Text>
      <View style={{ gap: 7 }}><Text style={label}>Category <Text style={{ color: red }}>*</Text></Text><Pressable onPress={() => setVacancyCategoryOpen((open) => !open)} style={[inputStyle, { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}><Text style={{ color: navy, flex: 1 }}>{draftCategory}</Text><Text style={{ color: blue, fontWeight: '900' }}>{vacancyCategoryOpen ? '⌃' : '⌄'}</Text></Pressable>{vacancyCategoryOpen ? <View style={{ maxHeight: 180, borderWidth: 1, borderColor: line, borderRadius: 12, overflow: 'hidden' }}>{VACANCY_CATEGORIES.map((value) => <Pressable key={value} onPress={() => { updateVacancyField('category', value); setVacancyCategoryOpen(false); setVacancyFormErrors({}) }} style={{ padding: 10, borderBottomWidth: 1, borderBottomColor: line, backgroundColor: value === draftCategory ? '#eaf0ff' : '#fff' }}><Text style={{ color: navy, fontSize: 12, fontWeight: '700' }}>{value}</Text></Pressable>)}</View> : null}</View>
      {UNIVERSAL_REQUIRED.map((field) => renderVacancyField(field, true))}
      {UNIVERSAL_OPTIONAL.map((field) => renderVacancyField(field, false))}
      {draftConfig.required.map((field) => renderVacancyField(field, true))}
      <Pressable onPress={() => setVacancyOptionalOpen((open) => !open)} style={{ padding: 12, backgroundColor: '#eaf0ff', borderRadius: 12 }}><Text style={{ color: blue, fontWeight: '800' }}>{vacancyOptionalOpen ? '▾' : '▸'} Add More Details (Optional)</Text></Pressable>
      {vacancyOptionalOpen ? <View style={{ gap: 12, padding: 12, borderRadius: 14, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: line }}>{draftOptionalFields.map((field) => renderVacancyField(field, false))}</View> : null}
      <View style={{ flexDirection: 'row', gap: 8 }}><Action title="Cancel" onPress={() => { setVacancyDraft(null); setVacancyFormErrors({}); setVacancyOptionalOpen(false) }} /><Action title={vacancySaving ? 'Saving…' : 'Save vacancy'} disabled={busy || vacancySaving} onPress={() => void saveVacancy()} /></View></ScrollView></View></Modal>
  </View>
}

function AdminProfilePanel({ email, name, joinedAt, mfaVerified, lastSyncedAt, resolvedTickets, refreshing, onRefresh }: {
  email: string
  name: string
  joinedAt: string
  mfaVerified: boolean | null
  lastSyncedAt: number | null
  resolvedTickets?: number
  refreshing: boolean
  onRefresh: () => void
}) {
  const adminName = name || email.split('@')[0] || 'Administrator'
  const joined = joinedAt ? new Date(joinedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'
  const lastSync = lastSyncedAt ? `Just now · ${new Date(lastSyncedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}` : 'Not synced yet'
  const mfaLabel = mfaVerified === true ? '2FA Active' : mfaVerified === false ? 'Not verified' : 'Checking'
  const deviceLabel = Platform.OS === 'ios' ? 'iPhone / iPad' : Platform.OS === 'android' ? 'Android device' : 'Web session'
  const [deviceLocation, setDeviceLocation] = useState<{ address: string; coordinates: string } | null>(null)
  const [locationMessage, setLocationMessage] = useState('Requesting location permission…')
  const [locationBusy, setLocationBusy] = useState(false)
  const refreshDeviceLocation = useCallback(async () => {
    setLocationBusy(true)
    setLocationMessage('')
    try {
      const permission = await Location.requestForegroundPermissionsAsync()
      if (!permission.granted) throw new Error('Location permission was denied. Allow location access to see the device location.')
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest })
      const coordinates = `${position.coords.latitude.toFixed(6)}, ${position.coords.longitude.toFixed(6)}`
      let address = ''
      try {
        const [place] = await Location.reverseGeocodeAsync({ latitude: position.coords.latitude, longitude: position.coords.longitude })
        if (place) address = [place.name, place.street, place.district, place.city, place.region, place.postalCode, place.country].filter(Boolean).filter((part, index, all) => all.indexOf(part) === index).join(', ')
      } catch { /* Exact coordinates are still shown when reverse geocoding is unavailable. */ }
      setDeviceLocation({ address, coordinates })
    } catch (cause) {
      setDeviceLocation(null)
      setLocationMessage(cause instanceof Error ? cause.message : 'Current device location is unavailable.')
    } finally { setLocationBusy(false) }
  }, [])
  useEffect(() => { void refreshDeviceLocation() }, [refreshDeviceLocation])
  const metric = (title: string, value: string, detail: string, color: string) => <View key={title} style={{ flexBasis: '47%', flexGrow: 1, minWidth: 135, minHeight: 68, padding: 10, gap: 3, backgroundColor: '#fff', borderWidth: 1, borderColor: line, borderRadius: 12 }}><Text style={{ color: muted, fontSize: 10 }}>{title}</Text><Text numberOfLines={1} style={{ color, fontWeight: '800', fontSize: 14 }}>{value}</Text><Text style={{ color: muted, fontSize: 9 }}>{detail}</Text></View>
  const infoRow = (icon: string, title: string, value: string) => <View key={title} style={{ minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: 1, borderBottomColor: '#edf0f4', paddingVertical: 6 }}><Text style={{ width: 18, color: blue, fontSize: 13 }}>{icon}</Text><Text style={{ width: 82, color: muted, fontSize: 10 }}>{title}</Text><Text selectable style={{ flex: 1, color: navy, fontSize: 11, fontWeight: '600' }}>{value || '—'}</Text></View>
  return <View style={{ gap: 9 }}>
    <View style={{ ...card, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 11 }}>
      <View style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: '#eaf0ff', borderWidth: 1, borderColor: '#d8e2f8' }}><Text style={{ color: blue, fontSize: 16, fontWeight: '900' }}>{adminName.slice(0, 1).toUpperCase()}</Text></View>
      <View style={{ flex: 1, gap: 2 }}><Text style={{ color: navy, fontSize: 14, fontWeight: '900' }}>{adminName}</Text><View style={{ alignSelf: 'flex-start', backgroundColor: '#e7f7ef', borderRadius: 12, paddingHorizontal: 7, paddingVertical: 3 }}><Text style={{ color: '#137347', fontSize: 9, fontWeight: '800' }}>● Administrator</Text></View><Text numberOfLines={1} style={{ color: muted, fontSize: 10 }}>{email}</Text></View>
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
      {metric('Active Sessions', '1', 'Current authenticated session', blue)}
      {metric('Access', 'Full Control', 'Administrator permissions', '#137347')}
      {metric('Tickets Resolved', String(resolvedTickets ?? '—'), 'Support requests', blue)}
      {metric('Verification', mfaLabel, 'Authenticator assurance', mfaVerified === true ? '#137347' : '#a15c00')}
    </View>
    <View style={card}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}><Text style={heading}>Admin Status &amp; Sync</Text><Pressable accessibilityRole="button" accessibilityLabel="Refresh admin data" disabled={refreshing} onPress={onRefresh} style={{ minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, borderRadius: 9, backgroundColor: '#eaf0ff', opacity: refreshing ? 0.6 : 1 }}><Text style={{ color: blue, fontWeight: '800', fontSize: 10 }}>{refreshing ? 'Refreshing…' : '↻ Refresh data'}</Text></Pressable></View>
      <Text style={small}>Last sync: {lastSync}</Text>
      {refreshing ? <Text style={{ color: blue, fontSize: 10 }}>Refreshing secure administrator data…</Text> : null}
    </View>
    <View style={card}>
      <Text style={heading}>Account Information</Text>
      {infoRow('♙', 'Name', adminName)}
      {infoRow('✉', 'Email', email)}
      {infoRow('◆', 'Role', 'Administrator')}
      {infoRow('▦', 'Department', 'Administrator Console')}
      {infoRow('▣', 'Joined', joined)}
    </View>
    <View style={card}>
      <Text style={heading}>Session Security</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 9, borderRadius: 10, backgroundColor: '#e7f7ef' }}><Text style={{ color: '#137347', fontSize: 15 }}>✓</Text><View style={{ flex: 1 }}><Text style={{ color: '#137347', fontWeight: '800', fontSize: 11 }}>Protected Session (Authenticated)</Text><Text style={{ color: '#416b57', fontSize: 10 }}>{deviceLabel} · {mfaVerified === true ? '2FA verified' : mfaVerified === false ? '2FA not verified' : 'Verification status unavailable'}</Text></View></View>
      <View style={{ gap: 5, paddingTop: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}><Text style={{ color: navy, fontSize: 11, fontWeight: '800' }}>Current device location</Text><Pressable accessibilityRole="button" accessibilityLabel="Refresh current device location" disabled={locationBusy} onPress={() => void refreshDeviceLocation()} style={{ paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8, backgroundColor: '#eaf0ff', opacity: locationBusy ? 0.6 : 1 }}><Text style={{ color: blue, fontSize: 9, fontWeight: '800' }}>{locationBusy ? 'Locating…' : 'Refresh location'}</Text></Pressable></View>
        {locationBusy ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><ActivityIndicator size="small" color={blue}/><Text style={{ color: muted, fontSize: 10 }}>Getting exact location from this device…</Text></View> : null}
        {deviceLocation ? <><Text selectable style={{ color: navy, fontSize: 11, fontWeight: '600' }}>{deviceLocation.address || 'Address lookup unavailable'}</Text><Text selectable style={{ color: muted, fontSize: 10 }}>GPS coordinates: {deviceLocation.coordinates}</Text></> : null}
        {!!locationMessage && !locationBusy ? <Text accessibilityRole="alert" style={{ color: locationMessage.toLowerCase().includes('denied') ? '#a15c00' : muted, fontSize: 10 }}>{locationMessage}</Text> : null}
        <Text style={{ color: muted, fontSize: 9 }}>Shown only in this profile. Location is not saved or shared.</Text>
      </View>
    </View>
  </View>
}

function Detail({ label: title, value }: { label: string; value: string }) { return <View style={{ flexDirection: 'row', gap: 10, paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: line }}><Text style={{ ...small, width: 95, color: navy, fontWeight: '800' }}>{title}</Text><Text selectable style={{ ...body, flex: 1 }}>{value || '—'}</Text></View> }
function vacancyPostedAt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value < 1_000_000_000_000 ? value * 1000 : value
  if (typeof value === 'string' && value.trim()) {
    const numeric = Number(value)
    if (Number.isFinite(numeric) && numeric > 0) return numeric < 1_000_000_000_000 ? numeric * 1000 : numeric
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}
function vacancyAgeLabel(value: unknown): string {
  const timestamp = vacancyPostedAt(value)
  if (timestamp === null) return 'Posting age unavailable'
  const days = Math.max(0, Math.floor((Date.now() - timestamp) / 86_400_000))
  return days === 0 ? 'Posted today' : days === 1 ? '1 day old' : `${days} days old`
}
function formatVacancyPostDate(value: unknown): string {
  const timestamp = vacancyPostedAt(value)
  return timestamp === null ? 'Date not available' : new Date(timestamp).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}

function Header({ title, email, onRefresh, onMenu }: { title: string; email: string; onRefresh: () => void; onMenu: () => void }) {
  return <View style={{ height: 58, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, gap: 7, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: line }}><Pressable accessibilityRole="button" accessibilityLabel="Open administrator menu" onPress={onMenu} hitSlop={8} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: '#eef3ff' }}><Ionicons name="menu" size={24} color={blue}/></Pressable><Image source={require('./assets/icon.png')} style={{ width: 30, height: 30, borderRadius: 9 }} /><View style={{ flex: 1, minWidth: 0 }}><Text numberOfLines={1} style={{ color: navy, fontWeight: '800' }}>{title}</Text><Text numberOfLines={1} style={{ color: muted, fontSize: 10 }}>{email}</Text></View><Pressable accessibilityRole="button" onPress={onRefresh} style={{ padding: 8 }}><Text style={{ color: blue, fontWeight: '800', fontSize: 12 }}>Refresh</Text></Pressable></View>
}
function Action({ title, onPress, disabled = false }: { title: string; onPress: () => void; disabled?: boolean }) { return <Pressable disabled={disabled} onPress={onPress} style={{ backgroundColor: disabled ? '#94a3b8' : actionBlue, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 11, alignItems: 'center' }}><Text style={{ color: '#fff', fontWeight: '800' }}>{title}</Text></Pressable> }
function Pill({ text }: { text: string }) { return <View style={{ backgroundColor: '#edf3ff', borderRadius: 16, paddingHorizontal: 11, paddingVertical: 7 }}><Text style={{ color: blue, fontSize: 12, fontWeight: '700' }}>{text}</Text></View> }
const label = { color: navy, fontSize: 13, fontWeight: '700' as const }
const card = { backgroundColor: '#fff', borderRadius: 15, borderWidth: 1, borderColor: line, padding: 14, gap: 8 } as const
const heading = { color: navy, fontSize: 16, fontWeight: '800' as const }
const body = { color: '#334155', fontSize: 13, lineHeight: 19 } as const
const small = { color: muted, fontSize: 11 } as const
const errorBox = { color: red, backgroundColor: '#fff1f0', padding: 11, borderRadius: 10 } as const
const successBox = { color: '#137347', backgroundColor: '#e7f7ef', padding: 11, borderRadius: 10 } as const
