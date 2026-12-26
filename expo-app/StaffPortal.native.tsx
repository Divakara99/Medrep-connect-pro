import { useCallback, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, BackHandler, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { supabase, type HiringContact } from './src/supabase'
import { formatMobile } from './src/supabase'

type PortalKind = 'admin' | 'vacancy'
type TeamVacancy = { id: string; title: string; company: string; location: string; category: string; rolePosition?: string; hq?: string; division?: string; postedAt?: number; postedBy?: string; qualification?: string; ageLimit?: string; vacancyCount?: string; fillCheck?: { status?: string; askedAt?: number; askedBy?: string } | null }
type Submission = { id: string; submittedEmail?: string; status: string; submittedAt?: string; data: { title?: string; company?: string; location?: string; category?: string; rolePosition?: string; hq?: string; division?: string } }
const navy = '#172554', blue = '#1748dc', muted = '#64748b', line = '#e2e8f0', red = '#b42318'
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

  if (screen === 'dashboard') return kind === 'vacancy'
    ? <VacancyDashboard email={email.trim().toLowerCase()} onExit={() => void exit()} />
    : <AdminDashboard email={email.trim().toLowerCase()} onExit={() => void exit()} />

  return <View style={{ flex: 1, backgroundColor: '#f4f7fb' }}>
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
  </View>
}

function VacancyDashboard({ email, onExit }: { email: string; onExit: () => void }) {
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
      <View style={{ flex: 1, backgroundColor: '#0f172a88', justifyContent: 'center', padding: 20 }}>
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

function AdminDashboard({ email, onExit }: { email: string; onExit: () => void }) {
  const [rows, setRows] = useState<Submission[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState('')
  const [error, setError] = useState('')
  const [tab, setTab] = useState<'review' | 'activity'>('review')
  const [audit, setAudit] = useState<Array<Record<string, unknown>>>([])
  const load = useCallback(async () => {
    setLoading(true); setError('')
    const [submissions, activity] = await Promise.all([
      supabase.rpc('admin_list_vacancy_submissions', { p_status: 'pending' }),
      supabase.from('vacancy_audit').select('id,action,title,company,location,actor_email,reason,created_at').order('created_at', { ascending: false }).limit(100),
    ])
    if (submissions.error) setError(submissions.error.message)
    else setRows(Array.isArray(submissions.data) ? submissions.data as Submission[] : [])
    setAudit(Array.isArray(activity.data) ? activity.data as Array<Record<string, unknown>> : [])
    setLoading(false)
  }, [])
  useEffect(() => { void load() }, [load])
  async function review(row: Submission, decision: 'approve' | 'reject') {
    setBusyId(row.id); setError('')
    const { error: reviewError } = await supabase.rpc('admin_review_vacancy_submission', { p_id: row.id, p_decision: decision, p_note: '' })
    setBusyId('')
    if (reviewError) setError(reviewError.message); else void load()
  }
  return <View style={{ flex: 1, backgroundColor: '#f4f7fb' }}>
    <Header title="Administrator console" email={email} onExit={onExit} onRefresh={() => void load()} />
    <View style={{ flexDirection: 'row', paddingHorizontal: 16, paddingTop: 14, gap: 8 }}><Action title="Vacancy review" onPress={() => setTab('review')} /><Action title="Activity log" onPress={() => setTab('activity')} /></View>
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
      {!!error && <Text style={errorBox}>{error}</Text>}
      {tab === 'review' ? <><Text style={heading}>Pending vacancy submissions ({rows.length})</Text>{loading ? <ActivityIndicator color={blue} /> : rows.length ? rows.map((row) => <View key={row.id} style={card}><Text style={heading}>{row.data?.title ?? 'Untitled vacancy'}</Text><Text style={body}>{row.data?.company} · {row.data?.location}</Text><Text style={body}>{row.data?.rolePosition || row.data?.category}{row.data?.hq ? ` · HQ ${row.data.hq}` : ''}{row.data?.division ? ` · ${row.data.division}` : ''}</Text><Text style={small}>Submitted by {row.submittedEmail || 'job seeker'} · {row.submittedAt ? new Date(row.submittedAt).toLocaleString('en-IN') : ''}</Text><View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}><Action title={busyId === row.id ? 'Working…' : 'Approve'} disabled={!!busyId} onPress={() => void review(row, 'approve')} /><Action title="Reject" disabled={!!busyId} onPress={() => void review(row, 'reject')} /></View></View>) : <Text style={card}>No pending vacancy submissions.</Text>}</> : <><Text style={heading}>Recent vacancy activity</Text>{loading ? <ActivityIndicator color={blue} /> : audit.map((row, index) => <View key={String(row.id ?? index)} style={card}><Text style={heading}>{String(row.action ?? 'Activity')}: {String(row.title ?? '')}</Text><Text style={body}>{String(row.company ?? '')} · {String(row.location ?? '')}</Text><Text style={small}>{String(row.actor_email ?? '')} · {row.created_at ? new Date(String(row.created_at)).toLocaleString('en-IN') : ''}</Text>{row.reason ? <Text style={body}>Reason: {String(row.reason)}</Text> : null}</View>)}</>}
    </ScrollView>
  </View>
}

function Header({ title, email, onExit, onRefresh }: { title: string; email: string; onExit: () => void; onRefresh: () => void }) {
  return <View style={{ height: 58, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 8, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: line }}><Pressable onPress={onExit} style={{ padding: 7 }}><Text style={{ color: blue, fontWeight: '800' }}>Sign out</Text></Pressable><Image source={require('./assets/icon.png')} style={{ width: 30, height: 30, borderRadius: 9 }} /><View style={{ flex: 1 }}><Text numberOfLines={1} style={{ color: navy, fontWeight: '800' }}>{title}</Text><Text numberOfLines={1} style={{ color: muted, fontSize: 10 }}>{email}</Text></View><Pressable onPress={onRefresh} style={{ padding: 10 }}><Text style={{ color: blue, fontWeight: '800' }}>Refresh</Text></Pressable></View>
}
function Action({ title, onPress, disabled = false }: { title: string; onPress: () => void; disabled?: boolean }) { return <Pressable disabled={disabled} onPress={onPress} style={{ backgroundColor: disabled ? '#94a3b8' : blue, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 11, alignItems: 'center' }}><Text style={{ color: '#fff', fontWeight: '800' }}>{title}</Text></Pressable> }
function Pill({ text }: { text: string }) { return <View style={{ backgroundColor: '#edf3ff', borderRadius: 16, paddingHorizontal: 11, paddingVertical: 7 }}><Text style={{ color: blue, fontSize: 12, fontWeight: '700' }}>{text}</Text></View> }
const label = { color: navy, fontSize: 13, fontWeight: '700' as const }
const card = { backgroundColor: '#fff', borderRadius: 15, borderWidth: 1, borderColor: line, padding: 14, gap: 8 } as const
const heading = { color: navy, fontSize: 16, fontWeight: '800' as const }
const body = { color: '#334155', fontSize: 13, lineHeight: 19 } as const
const small = { color: muted, fontSize: 11 } as const
const errorBox = { color: red, backgroundColor: '#fff1f0', padding: 11, borderRadius: 10 } as const
const successBox = { color: '#137347', backgroundColor: '#e7f7ef', padding: 11, borderRadius: 10 } as const
