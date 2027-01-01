import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Alert, BackHandler, Image, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { supabase } from './src/supabase'
import { CATEGORY_FIELDS, UNIVERSAL_OPTIONAL, UNIVERSAL_REQUIRED, VACANCY_CATEGORIES, isVacancyCategory, type VacancyCategory, type VacancyField } from '../src/data/vacancyCategories'
const navy = '#172554', blue = '#1D4ED8', actionBlue = '#2563EB', muted = '#64748b', line = '#e2e8f0', red = '#b42318'
const inputStyle = { backgroundColor: '#fff', borderWidth: 1, borderColor: line, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 12, color: navy, fontSize: 15 } as const

export default function AdminPortal({ onClose }: { onClose: () => void }) {
  const [screen, setScreen] = useState<'login' | 'mfa' | 'dashboard'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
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
            <Text style={label}>Password</Text><TextInput value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" placeholder="Enter your password" style={inputStyle} onSubmitEditing={() => void signIn()} />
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

type ConsoleTab = 'Overview' | 'Users' | 'Vacancies' | 'Plans' | 'Tickets' | 'Delete Requests'
type ConsoleUser = { id: string; name: string; email: string; phone: string; role: string; isBlocked: boolean; blockedReason: string; blockedAt: string; address: string; city: string; state: string; pinCode: string; hq: string; workStatus: string; education: string[]; experienceCount: number; experienceDetails: string[]; profileData: Record<string, unknown>; subscribed: boolean; subscribedUntil: string; planName: string; joinedAt: string }
type ConsoleVacancy = { id: string; status: string; expires_at?: string; data: Record<string, any> }
type ConsolePlan = { id: string; title: string; days: number; amount_paise: number; tagline: string; popular: boolean; active: boolean; play_product_id?: string | null; features?: string[] }
type ConsoleTicket = { id: string; user_id: string; kind: string; subject: string; message: string; status: string; admin_reply?: string | null; created_at: string; user_accounts?: { name?: string; email?: string } }
type DeleteRequest = { id: string; user_id: string | null; user_name: string; email: string; phone: string; reason: string; status: string; requested_at: string }

function AdminDashboard({ email, onExit }: { email: string; onExit: () => void }) {
  const insets = useSafeAreaInsets()
  const [tab, setTab] = useState<ConsoleTab>('Overview')
  const [stats, setStats] = useState<Record<string, any> | null>(null)
  const [users, setUsers] = useState<ConsoleUser[]>([])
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
  const [planDraft, setPlanDraft] = useState<ConsolePlan | null>(null)
  const [vacancyDraft, setVacancyDraft] = useState<ConsoleVacancy | null>(null)
  const [vacancyFormErrors, setVacancyFormErrors] = useState<Record<string, string>>({})
  const [vacancyOptionalOpen, setVacancyOptionalOpen] = useState(false)
  const [vacancyCategoryOpen, setVacancyCategoryOpen] = useState(false)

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
      const { data: overview, error: overviewError } = await supabase.functions.invoke('admin-mobile-console', { body: { action: 'overview' } })
      if (overviewError) throw overviewError
      if (overview?.error) throw new Error(String(overview.error))
      setStats(overview?.stats ?? {})
      const [{ data: userData, error: usersError }, vacancyResult, planResult, ticketResult, deleteResult] = await Promise.all([
        supabase.functions.invoke('admin-mobile-console', { body: { action: 'users' } }),
        supabase.from('vacancies').select('id,status,expires_at,data').order('synced_at', { ascending: false }).limit(500),
        supabase.from('billing_plans').select('id,title,days,amount_paise,tagline,popular,active,play_product_id,features').order('days'),
        supabase.from('support_requests').select('id,user_id,kind,subject,message,status,admin_reply,created_at').order('created_at', { ascending: false }).limit(200),
        supabase.from('account_delete_requests').select('id,user_id,user_name,email,phone,reason,status,requested_at').eq('status', 'pending').order('requested_at', { ascending: true }),
      ])
      if (usersError) throw usersError
      if (userData?.error) throw new Error(String(userData.error))
      for (const result of [vacancyResult, planResult, ticketResult, deleteResult]) if (result.error) throw result.error
      setUsers(Array.isArray(userData?.users) ? userData.users as ConsoleUser[] : [])
      setVacancies(Array.isArray(vacancyResult.data) ? vacancyResult.data as ConsoleVacancy[] : [])
      setPlans(Array.isArray(planResult.data) ? planResult.data as ConsolePlan[] : [])
      setTickets(Array.isArray(ticketResult.data) ? ticketResult.data as ConsoleTicket[] : [])
      setDeleteRequests(Array.isArray(deleteResult.data) ? deleteResult.data as DeleteRequest[] : [])
    } catch (cause) { setError(await getReadableError(cause, 'Admin dashboard could not be refreshed.')) }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void reload() }, [reload])

  async function run(labelText: string, action: () => any, successText: string) {
    setBusy(true); setError(''); setNotice('')
    try { const result = await action(); if (result?.error) throw result.error; await reload(); setNotice(successText) }
    catch (cause) { setError(await getReadableError(cause, `${labelText} failed.`)) }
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
  async function saveVacancy() {
    if (!vacancyDraft) return
    const item = vacancyDraft
    const raw = { ...item.data }
    const category: VacancyCategory = isVacancyCategory(String(raw.category ?? '')) ? String(raw.category) as VacancyCategory : VACANCY_CATEGORIES[0]
    const config = CATEGORY_FIELDS[category]
    const nextErrors: Record<string, string> = {}
    for (const field of [...UNIVERSAL_REQUIRED, ...config.required]) {
      const value = String(raw[field.key] ?? (raw.meta as Record<string, unknown> | undefined)?.[field.key] ?? '').trim()
      if (!value) nextErrors[field.key] = `${field.label} is required.`
      if (field.key === 'phone' && !/^\+?[0-9 ()-]{10,18}$/.test(value)) nextErrors.phone = 'Enter a valid phone number.'
    }
    const optional = [...new Map([...UNIVERSAL_OPTIONAL, ...config.optional].map((field) => [field.key, field])).values()]
    for (const field of optional) if (field.kind === 'email') {
      const value = String(raw[field.key] ?? (raw.meta as Record<string, unknown> | undefined)?.[field.key] ?? '').trim()
      if (value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) nextErrors[field.key] = 'Enter a valid email address.'
    }
    setVacancyFormErrors(nextErrors)
    if (Object.keys(nextErrors).length) { setError('Complete the highlighted required vacancy fields.'); return }
    const user = await supabase.auth.getUser()
    const userId = user.data.user?.id
    let posterName = email.split('@')[0] || 'Administrator'
    if (userId) {
      const { data: account } = await supabase.from('user_accounts').select('name').eq('user_id', userId).maybeSingle()
      if (typeof account?.name === 'string' && account.name.trim()) posterName = account.name.trim()
    }
    const id = item.id.trim() || `admin-${Date.now()}`
    const allDynamic = [...config.required, ...config.optional]
    const meta = Object.fromEntries(allDynamic.map((field) => [field.key, raw[field.key] ?? (raw.meta as Record<string, unknown> | undefined)?.[field.key] ?? '']))
    const core = Object.fromEntries(UNIVERSAL_REQUIRED.map((field) => [field.key, String(raw[field.key] ?? '').trim()]))
    const emailValue = String(raw.email ?? (raw.meta as Record<string, unknown> | undefined)?.email ?? '').trim().toLowerCase()
    const location = String(meta.city ?? meta.base_location ?? meta.location ?? '').trim()
    const data = {
      ...raw, ...core, category, job_title: core.job_title, title: core.job_title,
      contact_name: core.contact_name, manager: core.contact_name, phone: core.phone, contact: core.phone,
      email: emailValue, managerEmail: emailValue,
      company: String(meta.company_name ?? '').trim(), location, hq: String(meta.hq ?? meta.regional_hq ?? '').trim(),
      division: String(meta.division ?? '').trim(), salary: String(meta.salary ?? '').trim(),
      description: String(meta.job_description ?? '').trim(), vacancyCount: String(meta.no_of_vacancies ?? '').trim(),
      meta, postedBy: String(raw.postedBy ?? '').trim() || posterName, postedAt: raw.postedAt ?? Date.now(),
    }
    const request = item.id
      ? supabase.from('vacancies').update({ data, status: item.status === 'pending_approval' ? 'active' : item.status || 'active', synced_at: new Date().toISOString() }).eq('id', id)
      : supabase.from('vacancies').insert({ id, data, status: 'active', expires_at: new Date(Date.now() + 90 * 86400000).toISOString(), synced_at: new Date().toISOString() })
    await run('Save vacancy', () => request, 'Vacancy saved and active.')
    setVacancyDraft(null); setVacancyFormErrors({}); setVacancyOptionalOpen(false)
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

  const tabs: ConsoleTab[] = ['Overview', 'Users', 'Vacancies', 'Plans', 'Tickets', 'Delete Requests']
  const nav = <ScrollView horizontal style={{ flexGrow: 0, flexShrink: 0, maxHeight: 52 }} showsHorizontalScrollIndicator={false} contentContainerStyle={{ height: 52, alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6, gap: 8 }}>{tabs.map((item) => <Pressable key={item} onPress={() => { setTab(item); setQuery('') }} style={{ minHeight: 38, justifyContent: 'center', borderRadius: 16, paddingHorizontal: 13, paddingVertical: 7, backgroundColor: tab === item ? blue : '#eaf0ff' }}><Text style={{ color: tab === item ? '#fff' : blue, fontWeight: '800', fontSize: 12 }}>{item}{item === 'Delete Requests' && deleteRequests.length ? ` · ${deleteRequests.length}` : ''}</Text></Pressable>)}</ScrollView>
  const searchBox = <TextInput value={query} onChangeText={setQuery} placeholder="Search" placeholderTextColor="#94a3b8" style={inputStyle} />
  const statCard = (title: string, value: string | number, detail?: string) => <View key={title} style={[card, { padding: 11, gap: 4, flexBasis: '47%', flexGrow: 1 }]}><Text style={small}>{title}</Text><Text style={{ ...heading, fontSize: 20, color: blue }}>{value}</Text>{detail ? <Text style={small}>{detail}</Text> : null}</View>
  const draftCategory: VacancyCategory = isVacancyCategory(String(vacancyDraft?.data?.category ?? '')) ? String(vacancyDraft?.data?.category) as VacancyCategory : VACANCY_CATEGORIES[0]
  const draftConfig = CATEGORY_FIELDS[draftCategory]
  const draftUniversalKeys = new Set([...UNIVERSAL_REQUIRED, ...UNIVERSAL_OPTIONAL].map((field) => field.key))
  const draftOptionalFields = [...new Map(draftConfig.optional.map((field) => [field.key, field])).values()].filter((field) => !draftUniversalKeys.has(field.key))
  const updateVacancyField = (key: string, value: string) => setVacancyDraft((current) => current ? { ...current, data: { ...current.data, [key]: value } } : current)
  const renderVacancyField = (field: VacancyField, required: boolean) => {
    const stored = vacancyDraft?.data?.[field.key] ?? (vacancyDraft?.data?.meta as Record<string, unknown> | undefined)?.[field.key] ?? ''
    const value = Array.isArray(stored) ? stored.join(', ') : String(stored)
    return <View key={`${field.key}-${required}`} style={{ gap: 6 }}>
      <Text style={label}>{field.label}{required ? <Text style={{ color: red }}> *</Text> : null}</Text>
      {field.options ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{field.options.map((option) => {
        const selected = value.split(',').map((part) => part.trim()).includes(option)
        return <Pressable key={option} onPress={() => updateVacancyField(field.key, field.kind === 'multi' ? (selected ? value.split(',').map((part) => part.trim()).filter((part) => part && part !== option).join(', ') : [...value.split(',').map((part) => part.trim()).filter(Boolean), option].join(', ')) : option)} style={{ paddingHorizontal: 9, paddingVertical: 7, borderRadius: 14, backgroundColor: selected ? blue : '#eaf0ff' }}><Text style={{ color: selected ? '#fff' : blue, fontWeight: '700', fontSize: 11 }}>{option}</Text></Pressable>
      })}</View> : <TextInput value={value} onChangeText={(next) => updateVacancyField(field.key, next)} multiline={field.kind === 'textarea'} keyboardType={field.kind === 'tel' ? 'phone-pad' : field.kind === 'email' ? 'email-address' : 'default'} autoCapitalize={field.kind === 'email' ? 'none' : 'sentences'} placeholder={field.placeholder ?? ''} style={[inputStyle, field.kind === 'textarea' ? { minHeight: 80, textAlignVertical: 'top' } : {}, vacancyFormErrors[field.key] ? { borderColor: red, backgroundColor: '#fff1f0' } : {}]} />}
      {vacancyFormErrors[field.key] ? <Text accessibilityRole="alert" style={{ color: red, fontSize: 11, fontWeight: '700' }}>⚠ {vacancyFormErrors[field.key]}</Text> : null}
    </View>
  }
  return <View style={{ flex: 1, backgroundColor: '#f4f7fb' }}>
    <Header title="Administrator console" email={email} onExit={onExit} onRefresh={() => void reload()} />
    {nav}
    {!!error && <Text accessibilityRole="alert" style={[errorBox, { marginHorizontal: 14, marginTop: 4 }]}>{error}</Text>}
    {!!notice && <Text style={[successBox, { marginHorizontal: 14, marginTop: 4 }]}>{notice}</Text>}
    {loading && !stats ? <View style={{ padding: 28 }}><ActivityIndicator color={blue} /><Text style={[small, { textAlign: 'center', marginTop: 8 }]}>Loading secure admin data…</Text></View> : <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 14, paddingBottom: Math.max(28, insets.bottom + 20), gap: 12 }} refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void reload()} tintColor={blue} colors={[blue]} />}>
      {tab === 'Overview' && <>
        <Text style={heading}>Live overview</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 9 }}>
          {statCard('Total users', stats?.totalUsers ?? '—')}{statCard('Active users', stats?.activeUsers ?? '—')}{statCard('Blocked users', stats?.blockedUsers ?? '—')}
          {statCard('Active vacancies', stats?.totalVacancies?.active ?? '—')}{statCard('On hold', stats?.totalVacancies?.onHold ?? '—')}{statCard('Expired vacancies', stats?.totalVacancies?.expired ?? '—')}
          {statCard('Active subscriptions', stats?.activeSubscriptions ?? '—')}{statCard('Active plans', stats?.activePlans ?? '—')}{statCard('Open tickets', stats?.openTickets ?? '—')}{statCard('Pending delete requests', stats?.pendingDeleteRequests ?? '—')}
        </View>
        <Text style={small}>Tap a section above to manage records. Pull down to refresh live Supabase data.</Text>
      </>}
      {tab === 'Users' && <>
        <Text style={heading}>User directory · {visibleUsers.length}</Text>{searchBox}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>{['All','Active','Blocked','Fresher','Experienced','Subscribed'].map((value) => <Pressable key={value} onPress={() => setFilter(value)} style={{ paddingHorizontal: 11, paddingVertical: 8, borderRadius: 15, backgroundColor: filter === value ? blue : '#eaf0ff' }}><Text style={{ color: filter === value ? '#fff' : blue, fontWeight: '700', fontSize: 12 }}>{value}</Text></Pressable>)}</ScrollView>
        {visibleUsers.map((user) => <View key={user.id} style={card}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}><Text style={[heading, { flex: 1 }]}>{user.name}</Text><Pill text={user.isBlocked ? 'Blocked' : user.subscribed ? 'Subscribed' : 'Active'} /></View>
          <Text style={body}>{user.email}{user.phone ? ` · ${user.phone}` : ''}</Text>
          <Text style={small}>{user.workStatus} · Joined {user.joinedAt ? new Date(user.joinedAt).toLocaleDateString('en-IN') : '—'} · {user.planName}{user.subscribedUntil ? ` until ${new Date(user.subscribedUntil).toLocaleDateString('en-IN')}` : ''}</Text>
          {(user.address || user.city || user.state || user.pinCode || user.hq) ? <Text style={body}>Address: {[user.address,user.city,user.state,user.pinCode,user.hq && `HQ ${user.hq}`].filter(Boolean).join(', ')}</Text> : null}
          {user.education.length ? <Text style={body}>Education: {user.education.join(' / ')}</Text> : null}
          {user.experienceDetails?.map((detail, index) => <Text key={`${index}-${detail}`} style={body}>Experience: {detail}</Text>)}
          <Text style={small}>Experience entries: {user.experienceCount}{user.blockedReason ? ` · Block reason: ${user.blockedReason}` : ''}{user.blockedAt ? ` · ${new Date(user.blockedAt).toLocaleDateString('en-IN')}` : ''}</Text>
          {Object.entries(user.profileData ?? {}).filter(([key, value]) => !['education','experience','photoPath','photo_url','resume'].includes(key) && typeof value === 'string' && value.trim()).map(([key, value]) => <Text key={key} style={body}>{key.replace(/([A-Z])/g, ' $1')}: {String(value)}</Text>)}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}><Action title={user.isBlocked ? 'Unblock' : 'Block'} disabled={busy || user.role === 'admin'} onPress={() => void blockUser(user, !user.isBlocked)} />
          <Pressable disabled={busy || user.role === 'admin'} onPress={() => removeUser(user)} style={{ backgroundColor: '#fff1f0', paddingHorizontal: 14, paddingVertical: 11, borderRadius: 11 }}><Text style={{ color: red, fontWeight: '800' }}>Delete account</Text></Pressable></View>
        </View>)}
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
        }).map((item) => <View key={item.id} style={card}>
          <Text style={heading}>{item.data?.title ?? 'Untitled vacancy'}</Text><Text style={body}>{item.data?.company ?? ''} · {item.data?.location ?? ''}</Text><Text style={small}>Status: {item.data?.deleted ? 'archived' : item.status} · Posted by {String(item.data?.postedBy ?? 'Unknown')} · {item.id}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}><Action title="Edit" disabled={busy} onPress={() => setVacancyDraft({ ...item, data: { ...item.data } })} /><Action title={item.status === 'on_hold' ? 'Unhold' : 'Hold'} disabled={busy} onPress={() => void setVacancyStatus(item, item.status === 'on_hold' ? 'active' : 'on_hold')} /><Action title={item.data?.deleted ? 'Restore' : 'Archive'} disabled={busy} onPress={() => item.data?.deleted ? void run('Restore vacancy', () => supabase.from('vacancies').update({ data: { ...item.data, deleted: false }, status: 'active' }).eq('id', item.id), 'Vacancy restored.') : void archiveVacancy(item)} /><Pressable disabled={busy} onPress={() => void permanentlyDeleteVacancy(item)} style={{ backgroundColor: '#fff1f0', paddingHorizontal: 12, paddingVertical: 11, borderRadius: 11 }}><Text style={{ color: red, fontWeight: '800' }}>Permanently delete</Text></Pressable></View>
        </View>)}
      </>}
      {tab === 'Plans' && <>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><Text style={heading}>Plans · {plans.length}</Text><Action title="+ New plan" onPress={() => setPlanDraft({ id: '', title: '', days: 30, amount_paise: 10000, tagline: '', popular: false, active: true, features: [] })} /></View>
        {plans.map((plan) => <View key={plan.id} style={card}><Text style={heading}>{plan.title} · ₹{(plan.amount_paise / 100).toFixed(0)}</Text><Text style={body}>{plan.days} days · {plan.active ? 'Enabled' : 'Disabled'}{plan.tagline ? ` · ${plan.tagline}` : ''}</Text>{plan.features?.length ? <Text style={small}>{plan.features.join(' · ')}</Text> : null}<View style={{ flexDirection: 'row', gap: 8 }}><Action title="Edit" onPress={() => setPlanDraft({ ...plan })} /><Action title={plan.active ? 'Disable' : 'Enable'} disabled={busy} onPress={() => void run('Update plan', () => supabase.rpc('admin_save_billing_plan', { p_id: plan.id, p_title: plan.title, p_days: plan.days, p_amount_paise: plan.amount_paise, p_tagline: plan.tagline ?? '', p_popular: plan.popular, p_active: !plan.active, p_play_product_id: plan.play_product_id ?? null, p_features: plan.features ?? [] }), `Plan ${plan.active ? 'disabled' : 'enabled'}.`)} /><Pressable disabled={busy} onPress={() => confirmDanger('Delete plan', `Delete “${plan.title}”? Plans with payment history are protected.`, () => void run('Delete plan', () => supabase.rpc('admin_delete_billing_plan', { p_id: plan.id }), 'Plan deleted.'))} style={{ backgroundColor: '#fff1f0', paddingHorizontal: 12, paddingVertical: 11, borderRadius: 11 }}><Text style={{ color: red, fontWeight: '800' }}>Delete</Text></Pressable></View></View>)}
      </>}
      {tab === 'Tickets' && <><Text style={heading}>Support tickets · {tickets.length}</Text>
        {tickets.map((ticket) => <View key={ticket.id} style={card}><Text style={heading}>{ticket.subject}</Text><Text style={small}>{ticket.kind} · {ticket.status.replace('_',' ')} · {new Date(ticket.created_at).toLocaleString('en-IN')} · User {ticket.user_id}</Text><Text style={body}>{ticket.message}</Text>{ticket.admin_reply ? <Text style={body}>Current reply: {ticket.admin_reply}</Text> : null}<TextInput value={ticketReply[ticket.id] ?? ticket.admin_reply ?? ''} onChangeText={(value) => setTicketReply((current) => ({ ...current, [ticket.id]: value }))} placeholder="Reply visible to the user" multiline style={[inputStyle, { minHeight: 65, textAlignVertical: 'top' }]} /><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}><Action title="Open" disabled={busy} onPress={() => void updateTicket(ticket, 'open')} /><Action title="In Progress" disabled={busy} onPress={() => void updateTicket(ticket, 'in_progress')} /><Action title="Resolve & reply" disabled={busy} onPress={() => void updateTicket(ticket, 'resolved')} /></View></View>)}
      </>}
      {tab === 'Delete Requests' && <><Text style={heading}>Pending account deletion · {deleteRequests.length}</Text>{deleteRequests.map((request) => <View key={request.id} style={card}><Text style={heading}>{request.user_name}</Text><Text style={body}>{request.email} · {request.phone}</Text><Text style={small}>Requested {new Date(request.requested_at).toLocaleString('en-IN')}</Text><Text style={body}>{request.reason}</Text><View style={{ flexDirection: 'row', gap: 8 }}><Pressable disabled={busy || !request.user_id} onPress={() => { const target = users.find((item) => item.id === request.user_id); if (target) removeUser(target, request.id); else setError('User account could not be matched to this request.') }} style={{ backgroundColor: '#fff1f0', paddingHorizontal: 12, paddingVertical: 11, borderRadius: 11 }}><Text style={{ color: red, fontWeight: '800' }}>Approve & permanently delete</Text></Pressable><Action title="Reject" disabled={busy} onPress={() => confirmDanger('Reject deletion request', `Reject ${request.email}'s account deletion request?`, () => void run('Reject request', () => supabase.rpc('admin_reject_account_delete_request', { p_request_id: request.id, p_note: 'Rejected by administrator.' }), 'Deletion request rejected.'))} /></View></View>)}{!deleteRequests.length && <Text style={card}>No pending deletion requests.</Text>}</>}
    </ScrollView>}
    <Modal visible={!!planDraft} transparent animationType="slide" onRequestClose={() => setPlanDraft(null)}><View style={{ flex: 1, backgroundColor: '#0f172a88', justifyContent: 'center', padding: 16, paddingTop: Math.max(16, insets.top + 8), paddingBottom: Math.max(16, insets.bottom + 8) }}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[card, { gap: 10 }]}><Text style={heading}>{planDraft?.id ? 'Edit plan' : 'Create plan'}</Text>{(['id','title','days','amount_paise','tagline','play_product_id'] as const).map((key) => <View key={key}><Text style={label}>{key === 'amount_paise' ? 'Price (paise)' : key === 'play_product_id' ? 'Play Store product ID' : key}</Text><TextInput value={String(planDraft?.[key] ?? '')} onChangeText={(value) => setPlanDraft((p) => p ? ({ ...p, [key]: key === 'days' || key === 'amount_paise' ? Number(value.replace(/\D/g,'')) : value } as ConsolePlan) : p)} keyboardType={key === 'days' || key === 'amount_paise' ? 'number-pad' : 'default'} style={inputStyle} /></View>)}<Text style={small}>Features (one per line)</Text><TextInput value={(planDraft?.features ?? []).join('\n')} onChangeText={(value) => setPlanDraft((p) => p ? { ...p, features: value.split('\n').filter(Boolean) } : p)} multiline style={[inputStyle, { minHeight: 80 }]} /><View style={{ flexDirection: 'row', gap: 8 }}><Action title="Cancel" onPress={() => setPlanDraft(null)} /><Action title="Save plan" disabled={busy} onPress={() => void savePlan()} /></View></ScrollView></View></Modal>
    <Modal visible={!!vacancyDraft} transparent animationType="slide" onRequestClose={() => setVacancyDraft(null)}><View style={{ flex: 1, backgroundColor: '#0f172a88', justifyContent: 'center', padding: 16, paddingTop: Math.max(16, insets.top + 8), paddingBottom: Math.max(16, insets.bottom + 8) }}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[card, { gap: 12 }]}><Text style={heading}>{vacancyDraft?.id ? 'Edit vacancy' : 'Create vacancy'}</Text>
      <View style={{ gap: 7 }}><Text style={label}>Category <Text style={{ color: red }}>*</Text></Text><Pressable onPress={() => setVacancyCategoryOpen((open) => !open)} style={[inputStyle, { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}><Text style={{ color: navy, flex: 1 }}>{draftCategory}</Text><Text style={{ color: blue, fontWeight: '900' }}>{vacancyCategoryOpen ? '⌃' : '⌄'}</Text></Pressable>{vacancyCategoryOpen ? <View style={{ maxHeight: 180, borderWidth: 1, borderColor: line, borderRadius: 12, overflow: 'hidden' }}>{VACANCY_CATEGORIES.map((value) => <Pressable key={value} onPress={() => { updateVacancyField('category', value); setVacancyCategoryOpen(false); setVacancyFormErrors({}) }} style={{ padding: 10, borderBottomWidth: 1, borderBottomColor: line, backgroundColor: value === draftCategory ? '#eaf0ff' : '#fff' }}><Text style={{ color: navy, fontSize: 12, fontWeight: '700' }}>{value}</Text></Pressable>)}</View> : null}</View>
      {UNIVERSAL_REQUIRED.map((field) => renderVacancyField(field, true))}
      {UNIVERSAL_OPTIONAL.map((field) => renderVacancyField(field, false))}
      {draftConfig.required.map((field) => renderVacancyField(field, true))}
      <Pressable onPress={() => setVacancyOptionalOpen((open) => !open)} style={{ padding: 12, backgroundColor: '#eaf0ff', borderRadius: 12 }}><Text style={{ color: blue, fontWeight: '800' }}>{vacancyOptionalOpen ? '▾' : '▸'} Add More Details (Optional)</Text></Pressable>
      {vacancyOptionalOpen ? <View style={{ gap: 12, padding: 12, borderRadius: 14, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: line }}>{draftOptionalFields.map((field) => renderVacancyField(field, false))}</View> : null}
      <View style={{ flexDirection: 'row', gap: 8 }}><Action title="Cancel" onPress={() => { setVacancyDraft(null); setVacancyFormErrors({}); setVacancyOptionalOpen(false) }} /><Action title="Save vacancy" disabled={busy} onPress={() => void saveVacancy()} /></View></ScrollView></View></Modal>
  </View>
}

function Header({ title, email, onExit, onRefresh }: { title: string; email: string; onExit: () => void; onRefresh: () => void }) {
  return <View style={{ height: 58, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 8, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: line }}><Pressable onPress={onExit} style={{ padding: 7 }}><Text style={{ color: blue, fontWeight: '800' }}>Sign out</Text></Pressable><Image source={require('./assets/icon.png')} style={{ width: 30, height: 30, borderRadius: 9 }} /><View style={{ flex: 1 }}><Text numberOfLines={1} style={{ color: navy, fontWeight: '800' }}>{title}</Text><Text numberOfLines={1} style={{ color: muted, fontSize: 10 }}>{email}</Text></View><Pressable onPress={onRefresh} style={{ padding: 10 }}><Text style={{ color: blue, fontWeight: '800' }}>Refresh</Text></Pressable></View>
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
