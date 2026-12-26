import { useCallback, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Alert, BackHandler, Image, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { supabase, type HiringContact } from './src/supabase'
import { formatMobile } from './src/supabase'

type PortalKind = 'admin' | 'vacancy'
type TeamVacancy = { id: string; title: string; company: string; location: string; category: string; rolePosition?: string; hq?: string; division?: string; postedAt?: number; postedBy?: string; qualification?: string; ageLimit?: string; vacancyCount?: string; fillCheck?: { status?: string; askedAt?: number; askedBy?: string } | null }
type Submission = { id: string; submittedEmail?: string; status: string; submittedAt?: string; data: { title?: string; company?: string; location?: string; category?: string; rolePosition?: string; hq?: string; division?: string } }
const navy = '#172554', blue = '#1D4ED8', actionBlue = '#2563EB', muted = '#64748b', line = '#e2e8f0', red = '#b42318'
const inputStyle = { backgroundColor: '#fff', borderWidth: 1, borderColor: line, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 12, color: navy, fontSize: 15 } as const

export default function StaffPortal({ kind, onClose }: { kind: PortalKind; onClose: () => void }) {
  const [screen, setScreen] = useState<'login' | 'mfa' | 'dashboard'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [otp, setOtp] = useState('')
  const [factorId, setFactorId] = useState('')
  const [mfaRequired, setMfaRequired] = useState(true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const title = kind === 'admin' ? 'Admin login' : 'Vacancy team login'

  // Keep an already signed-in job seeker session available when leaving this
  // separate staff area; staff credentials never become candidate access.
  const [previousSession, setPreviousSession] = useState<{ access_token: string; refresh_token: string } | null>(null)
  useEffect(() => { void supabase.auth.getSession().then(({ data }) => { if (data.session && data.session.user.app_metadata?.role !== 'admin' && data.session.user.app_metadata?.role !== 'vacancy_editor') setPreviousSession({ access_token: data.session.access_token, refresh_token: data.session.refresh_token }) }) }, [])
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
      const role = user?.app_metadata?.role
      const isAdmin = role === 'admin' || user?.app_metadata?.is_admin === true
      if (kind === 'admin' ? !isAdmin : role !== 'vacancy_editor') {
        await supabase.auth.signOut({ scope: 'local' })
        throw new Error(kind === 'admin' ? 'This account is not an administrator.' : 'This login is not a vacancy team account. Ask the administrator for your login.')
      }
      if (kind === 'admin') {
        const { data: required, error: settingError } = await supabase.rpc('admin_mfa_required')
        const mustVerify = settingError ? true : required !== false
        setMfaRequired(mustVerify)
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
    {kind === 'vacancy' ? <VacancyDashboard email={email.trim().toLowerCase()} onExit={() => void exit()} /> : <AdminDashboard email={email.trim().toLowerCase()} onExit={() => void exit()} />}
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
          <Text style={{ color: navy, fontWeight: '900', fontSize: 23, textAlign: 'center' }}>{screen === 'mfa' ? 'Authenticator check' : kind === 'admin' ? 'Restricted administrator access' : 'Vacancy team sign in'}</Text>
          <Text style={{ color: muted, fontSize: 13, textAlign: 'center' }}>{screen === 'mfa' ? 'Enter the six-digit code from your authenticator app.' : kind === 'admin' ? 'Sign in with your administrator account.' : 'Post and manage vacancies. Login credentials are issued by an administrator.'}</Text>
          {screen === 'login' ? <>
            <Text style={label}>Login ID (email)</Text><TextInput value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="username" placeholder="Enter your email" style={inputStyle} />
            <Text style={label}>Password</Text><TextInput value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" placeholder="Enter your password" style={inputStyle} onSubmitEditing={() => void signIn()} />
            {kind === 'admin' ? <Pressable disabled={!email.trim() || loading} onPress={() => { void supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: 'https://medrepconnect.in/' }).then(({ error: resetError }) => setNotice(resetError ? resetError.message : 'If this is an admin account, reset instructions have been sent.')) }}><Text style={{ color: blue, fontWeight: '700', textAlign: 'right' }}>Forgot password?</Text></Pressable> : <Text style={{ color: muted, fontSize: 12 }}>Forgot your password? Ask the administrator to set a new one.</Text>}
          </> : <><TextInput value={otp} onChangeText={(value) => setOtp(value.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" maxLength={6} placeholder="Six-digit code" style={[inputStyle, { textAlign: 'center', letterSpacing: 8, fontSize: 21 }]} /></>}
          {!!error && <Text accessibilityRole="alert" style={{ color: red, backgroundColor: '#fff1f0', padding: 10, borderRadius: 10 }}>{error}</Text>}
          {!!notice && <Text style={{ color: '#137347', backgroundColor: '#e7f7ef', padding: 10, borderRadius: 10 }}>{notice}</Text>}
          <Pressable disabled={loading || (screen === 'mfa' && otp.length !== 6)} onPress={() => void (screen === 'mfa' ? verifyCode() : signIn())} style={{ backgroundColor: blue, padding: 14, borderRadius: 12, alignItems: 'center', opacity: loading ? 0.65 : 1 }}>
            {loading ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '800' }}>{screen === 'mfa' ? 'Verify and continue' : kind === 'admin' ? 'Enter admin panel' : 'Sign in'}</Text>}
          </Pressable>
          {screen === 'mfa' && <Pressable onPress={() => { setScreen('login'); setOtp(''); setError('') }}><Text style={{ color: blue, textAlign: 'center', fontWeight: '700' }}>Back to sign in</Text></Pressable>}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  </View></SafeAreaView>
}

function VacancyDashboard({ email, onExit }: { email: string; onExit: () => void }) {
  const insets = useSafeAreaInsets()
  const [rows, setRows] = useState<TeamVacancy[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [posting, setPosting] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<TeamVacancy | null>(null)
  const [deleteReason, setDeleteReason] = useState('')
  const [form, setForm] = useState({ title: '', company: '', location: '', category: 'MR', rolePosition: '', hq: '', division: '', qualification: '', experience: '', salary: '', vacancyCount: '', description: '' })
  const load = useCallback(async () => {
    setLoading(true); setError('')
    const { data, error: loadError } = await supabase.rpc('employee_list_vacancies')
    if (loadError) setError(loadError.message)
    else setRows(Array.isArray(data) ? data as TeamVacancy[] : [])
    setLoading(false)
  }, [])
  useEffect(() => { void load() }, [load])
  const visible = useMemo(() => { const q = search.trim().toLowerCase(); return rows.filter((row) => !q || `${row.title} ${row.company} ${row.location} ${row.category} ${row.hq ?? ''} ${row.division ?? ''}`.toLowerCase().includes(q)) }, [rows, search])
  function field(key: keyof typeof form, labelText: string, placeholder: string, multiline = false) { return <View key={key} style={{ gap: 5 }}><Text style={label}>{labelText}</Text><TextInput value={form[key]} onChangeText={(value) => setForm((current) => ({ ...current, [key]: value }))} placeholder={placeholder} multiline={multiline} style={[inputStyle, multiline && { minHeight: 90, textAlignVertical: 'top' }]} /></View> }
  async function post() {
    if (form.title.trim().length < 2 || form.company.trim().length < 2 || form.location.trim().length < 2) { setError('Enter vacancy title, company, and city.'); return }
    if (!['MR', 'ABM'].includes(form.category) && !['Part-time', 'E-commerce', 'Finance', 'Banking', 'IT', 'Healthcare', 'Insurance', 'FMCG', 'Field'].includes(form.category)) { setError('Choose a valid vacancy category.'); return }
    if (['MR', 'ABM'].includes(form.category) && form.hq.trim().length < 2) { setError('Enter at least one HQ for MR and ABM vacancies.'); return }
    setBusy(true); setError('')
    const fields = { ...form, title: form.title.trim(), company: form.company.trim(), location: form.location.trim(), manager: '', contact: '', hiringContacts: [] as HiringContact[] }
    const { error: postError } = await supabase.rpc('employee_post_vacancy_from_source', { p_fields: fields, p_source_type: 'manual', p_expiry_days: 21 })
    setBusy(false)
    if (postError) { setError(postError.message); return }
    setPosting(false); setForm({ title: '', company: '', location: '', category: 'MR', rolePosition: '', hq: '', division: '', qualification: '', experience: '', salary: '', vacancyCount: '', description: '' }); setNoticeMessage('Vacancy posted successfully.'); void load()
  }
  const [noticeMessage, setNoticeMessage] = useState('')
  async function confirmDelete() {
    if (!deleteTarget) return
    if (deleteReason.trim().length < 5) { setError('Deletion requires a reason of at least 5 characters.'); return }
    setBusy(true); setError('')
    const { error: deleteError } = await supabase.rpc('employee_delete_vacancy', { p_id: deleteTarget.id, p_reason: deleteReason.trim() })
    setBusy(false)
    if (deleteError) setError(deleteError.message)
    else { setNoticeMessage('Vacancy deleted.'); setDeleteTarget(null); setDeleteReason(''); void load() }
  }
  async function answer(row: TeamVacancy, value: 'open' | 'filled') {
    setBusy(true); const { error: answerError } = await supabase.rpc('employee_answer_fill_check', { p_id: row.id, p_answer: value }); setBusy(false)
    if (answerError) setError(answerError.message); else { setNoticeMessage(`Administrator notified: vacancy marked ${value}.`); void load() }
  }
  return <View style={{ flex: 1, backgroundColor: '#f4f7fb' }}>
    <Header title="Vacancy team" email={email} onExit={onExit} onRefresh={() => void load()} />
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
      <View style={{ flexDirection: 'row', gap: 8 }}><Pill text={`${rows.length} active vacancies`} /><Pill text={`${rows.filter((row) => (row.postedBy ?? '').toLowerCase() === email).length} posted by you`} /></View>
      {!!noticeMessage && <Text style={successBox}>{noticeMessage}</Text>}{!!error && <Text style={errorBox}>{error}</Text>}
      <Action title={posting ? 'Close vacancy form' : '+ Post vacancy'} onPress={() => { setPosting((value) => !value); setError('') }} />
      {posting && <View style={card}><Text style={heading}>Post a vacancy</Text>{field('title', 'Vacancy title *', 'Medical Representative')}{field('company', 'Company *', 'Company name')}{field('location', 'City *', 'e.g. Bengaluru')}<Text style={label}>Category</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>{['MR', 'ABM', 'Part-time', 'E-commerce', 'Finance', 'Banking', 'IT', 'Healthcare', 'Insurance', 'FMCG', 'Field'].map((category) => <Pressable key={category} onPress={() => setForm((current) => ({ ...current, category }))} style={{ backgroundColor: form.category === category ? blue : '#edf3ff', borderRadius: 18, paddingHorizontal: 11, paddingVertical: 8 }}><Text style={{ color: form.category === category ? '#fff' : blue, fontWeight: '700', fontSize: 12 }}>{category}</Text></Pressable>)}</View>{field('rolePosition', 'Role / Position', 'Optional specific role')}{field('hq', 'HQ / Headquarter', 'e.g. Bengaluru HQ')}{field('division', 'Division', 'e.g. Cardiology')}{field('qualification', 'Qualification', 'Optional')}{field('experience', 'Experience', 'Optional')}{field('salary', 'Salary', 'Optional')}{field('vacancyCount', 'Vacancies', 'Optional')}{field('description', 'Description', 'Role details', true)}<Action title={busy ? 'Posting…' : 'Submit vacancy'} disabled={busy} onPress={() => void post()} /></View>}
      <TextInput value={search} onChangeText={setSearch} placeholder="Find title, company, city, HQ or division" style={inputStyle} />
      {loading ? <ActivityIndicator color={blue} /> : visible.length === 0 ? <Text style={card}>No vacancies match. Pull to refresh or post a vacancy.</Text> : visible.map((row) => <View key={row.id} style={card}>
        <Text style={heading}>{row.title}</Text><Text style={body}>{row.company} · {row.location} · {row.rolePosition || row.category}</Text>
        {!!(row.hq || row.division) && <Text style={body}>{[row.hq && `HQ: ${row.hq}`, row.division && `Division: ${row.division}`].filter(Boolean).join(' · ')}</Text>}
        <Text style={small}>Posted {row.postedAt ? new Date(row.postedAt).toLocaleString('en-IN') : '—'}{row.postedBy ? ` · by ${row.postedBy}` : ''}</Text>
        {row.fillCheck?.status === 'pending' && <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}><Action title="Still open" onPress={() => void answer(row, 'open')} disabled={busy} /><Action title="Filled" onPress={() => void answer(row, 'filled')} disabled={busy} /></View>}
        <Pressable disabled={busy} onPress={() => { setDeleteTarget(row); setDeleteReason('') }} style={{ alignSelf: 'flex-start', paddingVertical: 10 }}><Text style={{ color: red, fontWeight: '800' }}>Delete vacancy (reason required)</Text></Pressable>
      </View>)}
    </ScrollView>
    <Modal visible={Boolean(deleteTarget)} transparent animationType="fade" onRequestClose={() => { setDeleteTarget(null); setDeleteReason('') }}>
      <View style={{ flex: 1, backgroundColor: '#0f172a88', justifyContent: 'center', padding: 20, paddingTop: Math.max(20, insets.top + 10), paddingBottom: Math.max(20, insets.bottom + 10) }}>
        <View style={[card, { gap: 12 }]}>
          <Text style={heading}>Delete vacancy</Text>
          <Text style={body}>{deleteTarget?.title} · {deleteTarget?.company}</Text>
          <Text style={label}>Reason for deletion (5–300 characters)</Text>
          <TextInput value={deleteReason} onChangeText={setDeleteReason} placeholder="Position filled, duplicate, or closed by employer" multiline style={[inputStyle, { minHeight: 90, textAlignVertical: 'top' }]} />
          <View style={{ flexDirection: 'row', gap: 8 }}><Action title="Cancel" disabled={busy} onPress={() => { setDeleteTarget(null); setDeleteReason('') }} /><Action title={busy ? 'Deleting…' : 'Delete'} disabled={busy || deleteReason.trim().length < 5 || deleteReason.trim().length > 300} onPress={() => void confirmDelete()} /></View>
        </View>
      </View>
    </Modal>
  </View>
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
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Admin dashboard could not be refreshed.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void reload() }, [reload])

  async function run(labelText: string, action: () => any, successText: string) {
    setBusy(true); setError(''); setNotice('')
    try { const result = await action(); if (result?.error) throw result.error; await reload(); setNotice(successText) }
    catch (cause) { setError(cause instanceof Error ? cause.message : `${labelText} failed.`) }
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
    const id = item.id.trim() || `admin-${Date.now()}`
    const data = { ...item.data, title: String(item.data.title ?? '').trim(), company: String(item.data.company ?? '').trim(), location: String(item.data.location ?? '').trim(), category: String(item.data.category ?? 'MR'), postedAt: item.data.postedAt ?? Date.now() }
    if (!data.title || !data.company) { setError('Vacancy title and company are required.'); return }
    const request = item.id
      ? supabase.from('vacancies').update({ data, status: item.status || 'active', synced_at: new Date().toISOString() }).eq('id', id)
      : supabase.from('vacancies').insert({ id, data, status: item.status || 'active', expires_at: new Date(Date.now() + 90 * 86400000).toISOString(), synced_at: new Date().toISOString() })
    await run('Save vacancy', () => request, 'Vacancy saved.')
    setVacancyDraft(null)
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
  const nav = <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 10, gap: 8 }}>{tabs.map((item) => <Pressable key={item} onPress={() => { setTab(item); setQuery('') }} style={{ borderRadius: 18, paddingHorizontal: 13, paddingVertical: 9, backgroundColor: tab === item ? blue : '#eaf0ff' }}><Text style={{ color: tab === item ? '#fff' : blue, fontWeight: '800', fontSize: 12 }}>{item}{item === 'Delete Requests' && deleteRequests.length ? ` · ${deleteRequests.length}` : ''}</Text></Pressable>)}</ScrollView>
  const searchBox = <TextInput value={query} onChangeText={setQuery} placeholder="Search" placeholderTextColor="#94a3b8" style={inputStyle} />
  const statCard = (title: string, value: string | number, detail?: string) => <View key={title} style={[card, { flexBasis: '47%', flexGrow: 1 }]}><Text style={small}>{title}</Text><Text style={{ ...heading, fontSize: 22, color: blue }}>{value}</Text>{detail ? <Text style={small}>{detail}</Text> : null}</View>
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
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><Text style={heading}>Vacancies · {vacancies.length}</Text><Action title="+ Create" onPress={() => setVacancyDraft({ id: '', status: 'active', data: { title: '', company: '', location: '', category: 'MR', description: '' } })} /></View>
        {searchBox}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>{['All','Active','On hold','Expired','Archived'].map((value) => <Pressable key={value} onPress={() => setVacancyFilter(value)} style={{ paddingHorizontal: 11, paddingVertical: 8, borderRadius: 15, backgroundColor: vacancyFilter === value ? blue : '#eaf0ff' }}><Text style={{ color: vacancyFilter === value ? '#fff' : blue, fontWeight: '700', fontSize: 12 }}>{value}</Text></Pressable>)}</ScrollView>
        {vacancies.filter((item) => {
          const archived = item.data?.deleted === true || item.data?.deleted === 'true'
          const statusMatches = vacancyFilter === 'All' || (vacancyFilter === 'Archived' ? archived : !archived && (vacancyFilter === 'On hold' ? item.status === 'on_hold' : vacancyFilter === 'Expired' ? item.status === 'expired' || Boolean(item.expires_at && Date.parse(item.expires_at) <= Date.now()) : item.status === 'active'))
          return statusMatches && (!query || `${item.data?.title} ${item.data?.company} ${item.data?.location}`.toLowerCase().includes(query.toLowerCase()))
        }).map((item) => <View key={item.id} style={card}>
          <Text style={heading}>{item.data?.title ?? 'Untitled vacancy'}</Text><Text style={body}>{item.data?.company ?? ''} · {item.data?.location ?? ''}</Text><Text style={small}>Status: {item.data?.deleted ? 'archived' : item.status} · {item.id}</Text>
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
    <Modal visible={!!vacancyDraft} transparent animationType="slide" onRequestClose={() => setVacancyDraft(null)}><View style={{ flex: 1, backgroundColor: '#0f172a88', justifyContent: 'center', padding: 16, paddingTop: Math.max(16, insets.top + 8), paddingBottom: Math.max(16, insets.bottom + 8) }}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[card, { gap: 10 }]}><Text style={heading}>{vacancyDraft?.id ? 'Edit vacancy' : 'Create vacancy'}</Text>{(['title','company','location','category','salary','experience','qualification','description'] as const).map((key) => <View key={key}><Text style={label}>{key}</Text><TextInput value={String(vacancyDraft?.data?.[key] ?? '')} onChangeText={(value) => setVacancyDraft((v) => v ? { ...v, data: { ...v.data, [key]: value } } : v)} multiline={key === 'description'} style={[inputStyle, key === 'description' ? { minHeight: 90, textAlignVertical: 'top' } : {}]} /></View>)}<View style={{ flexDirection: 'row', gap: 8 }}><Action title="Cancel" onPress={() => setVacancyDraft(null)} /><Action title="Save vacancy" disabled={busy} onPress={() => void saveVacancy()} /></View></ScrollView></View></Modal>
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
