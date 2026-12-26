import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ActivityIndicator, Alert, FlatList, Image, KeyboardAvoidingView, Linking, Modal, Platform,
  Pressable, RefreshControl, ScrollView, StatusBar, StyleSheet, Text, TextInput,
  View, useWindowDimensions, Share,
} from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { StatusBar as ExpoStatusBar } from 'expo-status-bar'
import { Ionicons } from '@expo/vector-icons'
import type { Session } from '@supabase/supabase-js'
import { formatMobile, isContactUnlocked, loadVacancies, supabase, whatsappNumber, type Vacancy } from './src/supabase'
import PlanCheckout from './src/PlanCheckout'
import * as DocumentPicker from 'expo-document-picker'
import { File } from 'expo-file-system'
import * as Crypto from 'expo-crypto'
import * as ImagePicker from 'expo-image-picker'
import { NativeContentAds, watchRewardedUnlock } from './src/NativeAds'
import { purchaseSingleJobUnlock } from './src/JobUnlock'
import StaffPortal from './StaffPortal'

type TabKey = 'home' | 'priority' | 'help' | 'account' | 'plans'
type AccountPanel = 'main' | 'applications' | 'requests' | 'notifications'
type NativeApplication = { id: string; jobTitle: string; company?: string; manager?: string; channel?: string; to?: string; sentAt?: number; resumeFileName?: string }
type NativeRequest = { id: string; kind: string; subject: string; status: string; admin_reply?: string | null; created_at: string }
type ResumeRecord = { id: string; file_name: string; mime_type: string; size_bytes: number; storage_path: string; uploaded_at: string; expires_at: string }
type Profile = { full_name?: string; phone?: string; city?: string; state?: string; address?: string; dob?: string; gender?: string; languages?: string; skills?: string; preferredRoles?: string; ctc?: string; noticePeriod?: string; education?: string; experience?: string; bio?: string; photoPath?: string; _sourceData?: Record<string, unknown> }
type Plan = { id: string; title: string; days: number; amount_paise: number; tagline?: string; popular?: boolean; play_product_id?: string }
type AuthMode = 'signin' | 'signup' | 'reset'
type ProfileField = Exclude<keyof Profile, '_sourceData'>

const C = {
  ink: '#172554', muted: '#64748b', brand: '#1748dc', brandDeep: '#1033a8',
  pale: '#edf3ff', line: '#e2e8f0', canvas: '#f4f7fb', white: '#ffffff',
  green: '#13845b', greenPale: '#e7f7ef', amber: '#f3a712', red: '#b42318',
}
const TABS: { id: TabKey; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: 'home', label: 'Home', icon: 'home-outline' },
  { id: 'priority', label: 'Priority', icon: 'star-outline' },
  { id: 'help', label: 'AI Help', icon: 'chatbubble-ellipses-outline' },
  { id: 'account', label: 'Account', icon: 'person-circle-outline' },
  { id: 'plans', label: 'Passes', icon: 'ticket-outline' },
]

export default function App() {
  const { width } = useWindowDimensions()
  const [session, setSession] = useState<Session | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [authMode, setAuthMode] = useState<AuthMode>('signin')
  const [staffPortal, setStaffPortal] = useState<'admin' | 'vacancy' | null>(null)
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
  const [singleUnlockBusyId, setSingleUnlockBusyId] = useState<string | null>(null)
  const [jobs, setJobs] = useState<Vacancy[]>([])
  const [jobsLoading, setJobsLoading] = useState(false)
  const [jobsError, setJobsError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [selectedJob, setSelectedJob] = useState<Vacancy | null>(null)
  const [search, setSearch] = useState('')
  const [cityFilter, setCityFilter] = useState('')
  const [profile, setProfile] = useState<Profile>({})
  const [profileBusy, setProfileBusy] = useState(false)
  const [resumes, setResumes] = useState<ResumeRecord[]>([])
  const [resumeBusy, setResumeBusy] = useState(false)
  const [photoUrl, setPhotoUrl] = useState<string | null>(null)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [plans, setPlans] = useState<Plan[]>([])
  const [subscribedUntil, setSubscribedUntil] = useState<string | null>(null)
  const [suggestOpen, setSuggestOpen] = useState(false)
  const [suggestBusy, setSuggestBusy] = useState(false)
  const [suggest, setSuggest] = useState({ title: '', company: '', role: 'MR', city: '', hq: '', division: '', hiringName: '', phone: '', email: '' })
  const contentMax = Math.min(width - 32, 720)

  const refreshJobs = useCallback(async () => {
    setJobsLoading(true)
    setJobsError('')
    try { setJobs(await loadVacancies()) }
    catch (error) { setJobsError(error instanceof Error ? error.message : 'Vacancies could not be loaded.') }
    finally { setJobsLoading(false); setRefreshing(false) }
  }, [])

  useEffect(() => {
    let mounted = true
    void supabase.auth.getSession().then(({ data }) => { if (mounted) { setSession(data.session); setAuthLoading(false) } })
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (mounted) { setSession(nextSession); setAuthLoading(false) }
    })
    return () => { mounted = false; listener.subscription.unsubscribe() }
  }, [])

  useEffect(() => {
    if (!session) { setJobs([]); return }
    void refreshJobs()
    void loadProfile()
    void loadPlans()
    void loadEntitlement()
    void loadResumes()
  }, [session?.user.id, refreshJobs])

  async function loadProfile() {
    if (!session?.user.id) return
    const { data } = await supabase.from('job_profiles').select('data').eq('user_id', session.user.id).maybeSingle()
    const saved = data?.data && typeof data.data === 'object' ? data.data as Record<string, unknown> : {}
    const text = (key: string) => typeof saved[key] === 'string' ? saved[key] as string : Array.isArray(saved[key]) ? (saved[key] as unknown[]).filter((v): v is string => typeof v === 'string').join(', ') : ''
    const listText = (key: 'education' | 'experience') => {
      const value = saved[key]
      if (typeof value === 'string') return value
      if (!Array.isArray(value)) return ''
      return value.map((item) => {
        if (!item || typeof item !== 'object') return ''
        const row = item as Record<string, unknown>
        return [row.degree ?? row.title, row.field ?? row.company, row.institution ?? row.duration, row.year, row.description].filter(Boolean).join(' · ')
      }).filter(Boolean).join('\n')
    }
    setProfile({
      ...Object.fromEntries(['full_name','phone','city','state','address','dob','gender','languages','skills','preferredRoles','ctc','noticePeriod','bio'].map((key) => [key, text(key)])),
      education: listText('education'), experience: listText('experience'), _sourceData: saved,
    })
    const path = typeof saved.photoPath === 'string' ? saved.photoPath : ''
    setPhotoUrl(null)
    if (path) {
      const { data: photo } = await supabase.storage.from('profile-photos').createSignedUrl(path, 3600)
      setPhotoUrl(photo?.signedUrl ?? null)
    }
  }

  async function loadPlans() {
    const { data, error } = await supabase.from('billing_plans').select('id,title,days,amount_paise,tagline,popular,play_product_id').eq('active', true).order('days')
    if (!error && Array.isArray(data)) setPlans(data as Plan[])
  }

  async function loadEntitlement() {
    if (!session?.user.id) return
    const { data, error } = await supabase.from('user_accounts').select('subscribed_until').eq('user_id', session.user.id).maybeSingle()
    setSubscribedUntil(!error && data?.subscribed_until && new Date(data.subscribed_until).getTime() > Date.now() ? data.subscribed_until : null)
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
        const role = result.data.user?.app_metadata?.role
        if (authMode === 'signin' && (role === 'admin' || role === 'vacancy_editor' || result.data.user?.app_metadata?.is_admin === true)) {
          await supabase.auth.signOut()
          setStaffPortal(role === 'vacancy_editor' ? 'vacancy' : 'admin')
          return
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
    if (!error && Array.isArray(data)) setResumes(data as ResumeRecord[])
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
    await Linking.openURL(data.signedUrl)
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
    const { _sourceData, education, experience, ...fields } = profile
    const originalListText = (key: 'education'|'experience') => Array.isArray(_sourceData?.[key]) ? (_sourceData[key] as Record<string,unknown>[]).map((row)=>[row.degree??row.title,row.field??row.company,row.institution??row.duration,row.year,row.description].filter(Boolean).join(' · ')).filter(Boolean).join('\n') : ''
    const educationValue = education === originalListText('education') ? _sourceData?.education : education?.trim() ? education.split('\n').map((line,index)=>{const parts=line.split('·').map((part)=>part.trim());return {id:`expo-education-${index}`,degree:parts[0]??'',institution:parts[1]??'',year:parts[2]??'',field:''}}).filter((row)=>row.degree) : []
    const experienceValue = experience === originalListText('experience') ? _sourceData?.experience : experience?.trim() ? experience.split('\n').map((line,index)=>({ id:`expo-experience-${index}`, title:line.trim(), company:'', duration:'', description:'' })).filter((row)=>row.title) : []
    const savedData: Record<string, unknown> = {
      ...(_sourceData ?? {}), ...fields, email: session.user.email ?? '', tagline: 'Job Seeker',
      languages: (profile.languages ?? '').split(/[,;\n]/).map((v) => v.trim()).filter(Boolean),
      skills: (profile.skills ?? '').split(/[,;\n]/).map((v) => v.trim()).filter(Boolean),
      preferredRoles: (profile.preferredRoles ?? '').split(/[,;\n]/).map((v) => v.trim()).filter(Boolean),
      education: educationValue, experience: experienceValue,
    }
    const { error } = await supabase.from('job_profiles').upsert({
      user_id: session.user.id, email: session.user.email ?? '', data: savedData, updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' })
    setProfileBusy(false)
    if (!error) {
      if (typeof _sourceData?.photoPath === 'string' && _sourceData.photoPath && _sourceData.photoPath !== profile.photoPath) await supabase.storage.from('profile-photos').remove([_sourceData.photoPath])
      setProfile((current)=>({...current,_sourceData:savedData}))
    }
    Alert.alert(error ? 'Profile not saved' : 'Saved', error?.message ?? 'Your profile is saved to your account.')
  }

  async function buySingleJobAccess(job: Vacancy) {
    if (singleUnlockBusyId) return
    Alert.alert('Unlock one vacancy', '₹5 for 24-hour access to this vacancy’s hiring contacts. The server verifies payment before showing details.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Continue to secure checkout', onPress: () => { void (async () => {
        setSingleUnlockBusyId(job.id)
        const result = await purchaseSingleJobUnlock(job, { name: profile.full_name, email: session?.user.email, phone: profile.phone })
        if (!result.ok) { setSingleUnlockBusyId(null); Alert.alert('Unlock not confirmed', result.error); return }
        try {
          const fresh = await loadVacancies()
          setJobs(fresh)
          setSelectedJob(fresh.find((item) => item.id === job.id) ?? job)
          Alert.alert('Access verified', 'The server confirmed this 24-hour single-vacancy unlock.')
        } catch { Alert.alert('Access verification pending', 'Payment verification is complete. Refresh the job in a moment to reload its access.') }
        setSingleUnlockBusyId(null)
      })() } },
    ])
  }

  async function watchCompanyAd(job: Vacancy) {
    if (!session?.user.id || rewardBusyJobId) return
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
        if (updated?.companyUnlocked || (Boolean(updated?.company) && updated?.company !== job.company)) { confirmed = true; break }
      } catch { /* retry while the server-side reward callback settles */ }
    }
    setRewardBusyJobId(null)
    Alert.alert(confirmed ? 'Company unlocked' : 'Still verifying', confirmed ? 'The company name is now visible. Hiring contact details still require a pass.' : 'The reward has not appeared yet. Reopen this job in a moment; do not watch another video for the same reward.')
  }

  async function openApplications() {
    setAccountPanel('applications'); setPanelBusy(true)
    const { data, error } = await supabase.rpc('list_my_applications')
    setPanelBusy(false)
    if (error) Alert.alert('Applications unavailable', error.message)
    else setApplications(Array.isArray(data) ? data as NativeApplication[] : [])
  }

  async function openRequests() {
    setAccountPanel('requests'); setPanelBusy(true)
    const { data, error } = await supabase.from('support_requests').select('id,kind,subject,status,admin_reply,created_at').order('created_at', { ascending: false }).limit(100)
    setPanelBusy(false)
    if (error) Alert.alert('Requests unavailable', error.message)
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

  async function createSupportRequest(message = 'The user requested help from the Expo app.') {
    const { data: auth } = await supabase.auth.getUser()
    if (!auth.user) return
    const { error } = await supabase.rpc('create_support_request', {
      p_kind: 'support', p_subject: 'Support request from Expo app',
      p_message: message.slice(0,1500), p_reason_code: null, p_payment_id: null,
      p_details: { name: profile.full_name || auth.user.user_metadata?.name || '', accountEmail: auth.user.email ?? '', phone: profile.phone ?? '', city: profile.city ?? '', client: 'expo' },
    })
    if (error) Alert.alert('Support request failed', error.message)
    else { Alert.alert('Request submitted', 'Your support request is saved. You can track replies under My requests.'); void openRequests() }
  }

  async function submitSuggestion() {
    if (!session) return
    if (suggest.title.trim().length < 2 || suggest.company.trim().length < 2 || suggest.city.trim().length < 2 || suggest.hiringName.trim().length < 2 || !/^[6-9]\d{9}$/.test(formatMobile(suggest.phone))) {
      Alert.alert('Check required details', 'Add the vacancy, company, city, hiring name, and a valid 10-digit mobile number.')
      return
    }
    setSuggestBusy(true)
    const { error } = await supabase.rpc('submit_vacancy_for_review', { p_fields: {
      title: suggest.title.trim(), company: suggest.company.trim(), category: suggest.role,
      rolePosition: suggest.role, location: suggest.city.trim(), hq: suggest.hq.trim(), division: suggest.division.trim(), manager: suggest.hiringName.trim(),
      contact: formatMobile(suggest.phone), managerEmail: suggest.email.trim(),
    } })
    setSuggestBusy(false)
    if (error) Alert.alert('Could not submit', error.message)
    else { setSuggestOpen(false); setSuggest({ title: '', company: '', role: 'MR', city: '', hq: '', division: '', hiringName: '', phone: '', email: '' }); Alert.alert('Submitted for review', 'An administrator must approve it before it can appear to job seekers.') }
  }

  async function startApplication(job: Vacancy, destination: string, channel: 'whatsapp' | 'email', contactName: string) {
    const educationComplete = (profile.education ?? '').split('\n').some((line) => line.split('·').slice(0,3).every((part) => part.trim().length > 0))
    const missing = [
      !profile.full_name?.trim() && 'full name',
      !/^[6-9]\d{9}$/.test(formatMobile(profile.phone)) && 'a valid mobile number',
      !profile.city?.trim() && 'city', !profile.state?.trim() && 'state',
      !profile.languages?.split(/[,;\n]/).some((item) => item.trim()) && 'at least one language',
      !profile.skills?.split(/[,;\n]/).some((item) => item.trim()) && 'at least one skill',
      !profile.preferredRoles?.split(/[,;\n]/).some((item) => item.trim()) && 'a preferred role',
      !educationComplete && 'education (degree · institution · year)',
      (profile.bio?.trim().length ?? 0) < 20 && 'a profile summary of at least 20 characters',
    ].filter(Boolean)
    if (missing.length) { setTab('account'); Alert.alert('Complete your profile', `Add ${missing.join(', ')} before applying.`); return }
    const subject = `Application for ${job.title} at ${job.company || 'the advertised company'} – ${profile.full_name}`
    const body = [
      'Respected Sir/Madam,', '',
      `I am applying for ${job.title} (${job.location}) through MedRep Connect Pro.`, '',
      'My profile:',
      `Name: ${profile.full_name}`, `Email: ${session?.user.email ?? ''}`, `Phone: ${formatMobile(profile.phone)}`,
      `Location: ${profile.city}, ${profile.state}`, `Education: ${profile.education}`,
      `Languages: ${profile.languages}`, `Skills: ${profile.skills}`, `Preferred roles: ${profile.preferredRoles}`,
      profile.experience ? `Experience: ${profile.experience}` : '', profile.ctc ? `Expected CTC: ${profile.ctc}` : '',
      profile.noticePeriod ? `Notice period: ${profile.noticePeriod}` : '', '', profile.bio ?? '', '',
      'Thank you for your time and consideration.', `Yours faithfully, ${profile.full_name}`,
      'Sent via MedRep Connect Pro.',
    ].filter(Boolean).join('\n')
    const to = channel === 'whatsapp' ? whatsappNumber(destination) : destination.trim()
    if (!to) { Alert.alert('Invalid contact','This hiring contact is not available for the selected channel.'); return }
    const href = channel === 'whatsapp'
      ? `https://wa.me/${to}?text=${encodeURIComponent(body)}`
      : `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
    try { await Linking.openURL(href) }
    catch { Alert.alert('Could not open app','Install WhatsApp or an email app, then try again.'); return }
    const latestResume = resumes[0]
    const { error } = await supabase.rpc('record_application', { p_payload: {
      jobId: job.id, jobTitle: job.title, company: job.company, manager: contactName, channel, to,
      applicantName: profile.full_name, applicantEmail: session?.user.email ?? '', subject, body,
      resumeDocumentId: latestResume?.id, resumeFileName: latestResume?.file_name, sentAt: Date.now(),
    } })
    if (error) Alert.alert('Application opened', 'Your email or WhatsApp composer is ready, but this attempt could not be added to application history yet.')
  }

  const visibleJobs = useMemo(() => {
    const query = search.trim().toLowerCase()
    return jobs.filter((job) => (tab !== 'priority' || job.pinned)
      && (!query || [job.title, job.rolePosition, job.company, job.location, job.hq].some((value) => value?.toLowerCase().includes(query)))
      && (!cityFilter || job.location.toLowerCase() === cityFilter.toLowerCase()))
  }, [jobs, search, cityFilter, tab])

  if (staffPortal) return <SafeAreaProvider><ExpoStatusBar style="dark"/><StaffPortal kind={staffPortal} onClose={() => setStaffPortal(null)}/></SafeAreaProvider>
  if (authLoading) return <SafeAreaProvider><SafeAreaView style={s.center}><ActivityIndicator size="large" color={C.brand} /><Text style={s.muted}>Checking your account…</Text></SafeAreaView></SafeAreaProvider>
  if (!session) return <SafeAreaProvider><ExpoStatusBar style="dark" /><AuthScreen {...{ authMode, setAuthMode, email, setEmail, password, setPassword, fullName, setFullName, authBusy, authError, submitAuth }} onOpenStaff={setStaffPortal} /></SafeAreaProvider>

  return <SafeAreaProvider>
    <ExpoStatusBar style="dark" />
    <SafeAreaView style={s.app} edges={['top', 'left', 'right']}>
      <View style={s.header}>
        {accountPanel !== 'main' ? <Pressable onPress={() => setAccountPanel('main')} style={s.iconButton} accessibilityLabel="Back"><Ionicons name="arrow-back" size={20} color={C.ink} /></Pressable> : null}
        <Image source={require('./assets/icon.png')} style={s.brandMark} accessibilityLabel="MedRep Connect Pro logo" />
        <View style={{ flex: 1 }}><Text style={s.brandName}>MedRep <Text style={{ color: C.brand }}>Connect Pro</Text></Text><Text style={s.brandSub}>Trusted pharma opportunities</Text></View>
        {accountPanel === 'main' && tab === 'home' && <Pressable onPress={() => setSuggestOpen(true)} style={s.headerAction}><Ionicons name="add" size={19} color={C.brand} /><Text style={s.headerActionText}>Post vacancy</Text></Pressable>}
        {accountPanel === 'main' && <Pressable onPress={() => void openNotifications()} style={s.iconButton} accessibilityLabel="Notifications"><Ionicons name="notifications-outline" size={20} color={C.ink} /></Pressable>}
        {accountPanel === 'main' && <Pressable onPress={() => void refreshJobs()} style={s.iconButton} accessibilityLabel="Refresh jobs"><Ionicons name="refresh" size={20} color={C.ink} /></Pressable>}
      </View>
      <View style={[s.content, { maxWidth: contentMax }]}>
        {accountPanel === 'applications' && <ApplicationsPanel rows={applications} loading={panelBusy} onRefresh={() => void openApplications()} />}
        {accountPanel === 'requests' && <RequestsPanel rows={requests} loading={panelBusy} onRefresh={() => void openRequests()} onCreate={() => Alert.alert('Contact support', 'Send a support request to the MedRep Connect Pro team?', [{ text: 'Cancel', style: 'cancel' }, { text: 'Send request', onPress: () => void createSupportRequest() }])} />}
        {accountPanel === 'notifications' && <NotificationsScreen rows={notifications} loading={panelBusy} onRefresh={() => void openNotifications()} />}
        {accountPanel === 'main' && (tab === 'home' || tab === 'priority') ? <JobsScreen {...{ tab, jobs, visibleJobs, jobsLoading, jobsError, refreshing, search, setSearch, cityFilter, setCityFilter, setRefreshing, refreshJobs, onSelect: setSelectedJob }} /> : null}
        {accountPanel === 'main' && tab === 'help' && <HelpScreen onCreateSupport={createSupportRequest} />}
        {accountPanel === 'main' && tab === 'account' && <AccountScreen {...{ profile, setProfile, saveProfile, profileBusy, onSignOut: () => { void supabase.auth.signOut() }, email: session.user.email ?? '', onApplications: () => void openApplications(), onRequests: () => void openRequests(), resumes, resumeBusy, photoUrl, photoBusy, onPickPhoto: pickProfilePhoto, onUploadResume: pickResume, onOpenResume: openResume, onRemoveResume: removeResume, onOpenStaff: setStaffPortal }} />}
        {accountPanel === 'main' && tab === 'plans' && <PlansScreen plans={plans} userId={session.user.id} subscribedUntil={subscribedUntil} onActivated={() => { void refreshJobs(); void loadEntitlement() }} />}
      </View>
      <NativeContentAds enabled={accountPanel === 'main' && ['home','priority','help','account'].includes(tab)} />
      <View style={s.tabBar}>{TABS.map((item) => <Pressable key={item.id} onPress={() => { setAccountPanel('main'); setTab(item.id) }} style={s.tabItem}><Ionicons name={item.icon} size={22} color={tab === item.id ? C.brand : C.muted} /><Text style={[s.tabText, tab === item.id && s.tabTextActive]}>{item.label}</Text></Pressable>)}</View>
    </SafeAreaView>
    <JobSheet job={selectedJob} onClose={() => setSelectedJob(null)} onApply={startApplication} onWatchAd={watchCompanyAd} adBusy={Boolean(selectedJob && rewardBusyJobId === selectedJob.id)} onViewPlans={() => { setSelectedJob(null); setAccountPanel('main'); setTab('plans') }} onUnlockSingle={buySingleJobAccess} singleUnlockBusy={Boolean(selectedJob && singleUnlockBusyId === selectedJob.id)} />
    <SuggestionSheet open={suggestOpen} data={suggest} setData={setSuggest} busy={suggestBusy} onClose={() => setSuggestOpen(false)} onSubmit={submitSuggestion} />
  </SafeAreaProvider>
}

function AuthScreen(props: {
  authMode: AuthMode; setAuthMode: (value: AuthMode) => void; email: string; setEmail: (value: string) => void;
  password: string; setPassword: (value: string) => void; fullName: string; setFullName: (value: string) => void;
  authBusy: boolean; authError: string; submitAuth: () => void; onOpenStaff: (kind: 'admin' | 'vacancy') => void
}) {
  return <SafeAreaView style={s.authPage} edges={['top','bottom']}><KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.authWrap}>
    <ScrollView contentContainerStyle={s.authScroll} keyboardShouldPersistTaps="handled">
      <View style={s.authHero}><Image source={require('./assets/icon.png')} style={s.heroLogo} accessibilityLabel="MedRep Connect Pro logo" /><Text style={s.heroTitle}>A better way to move your pharma career forward.</Text><Text style={s.heroText}>Discover trusted opportunities, connect with hiring teams and keep your profile ready to apply.</Text></View>
      <View style={s.authCard}>{props.authMode !== 'reset' ? <View style={s.authToggle}><Pressable onPress={() => props.setAuthMode('signin')} style={[s.toggleItem, props.authMode === 'signin' && s.toggleActive]}><Text style={[s.toggleText, props.authMode === 'signin' && s.toggleTextActive]}>Sign in</Text></Pressable><Pressable onPress={() => props.setAuthMode('signup')} style={[s.toggleItem, props.authMode === 'signup' && s.toggleActive]}><Text style={[s.toggleText, props.authMode === 'signup' && s.toggleTextActive]}>Create account</Text></Pressable></View> : <Text style={s.cardTitle}>Reset your password</Text>}
        {props.authMode === 'signup' && <Field label="Your name" value={props.fullName} onChangeText={props.setFullName} placeholder="Full name" />}
        <Field label="Email address" value={props.email} onChangeText={props.setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" />
        {props.authMode !== 'reset' && <Field label="Password" value={props.password} onChangeText={props.setPassword} placeholder="At least 6 characters" secureTextEntry />}
        {props.authError ? <Text style={s.errorText}>{props.authError}</Text> : null}
        <PrimaryButton title={props.authBusy ? 'Please wait…' : props.authMode === 'signin' ? 'Sign in' : props.authMode === 'signup' ? 'Create account' : 'Send reset link'} onPress={props.submitAuth} disabled={props.authBusy} />
        {props.authMode === 'signin' ? <Pressable onPress={() => props.setAuthMode('reset')}><Text style={s.linkText}>Forgot password?</Text></Pressable> : <Pressable onPress={() => props.setAuthMode('signin')}><Text style={s.linkText}>Back to sign in</Text></Pressable>}
        <Text style={s.smallCenter}>Your profile and application history stay linked to your account.</Text><View style={{flexDirection:'row',justifyContent:'center',gap:16}}><Pressable onPress={()=>props.onOpenStaff('admin')}><Text style={s.linkText}>Admin login</Text></Pressable><Pressable onPress={()=>props.onOpenStaff('vacancy')}><Text style={s.linkText}>Vacancy login</Text></Pressable></View>
      </View>
      <Text style={s.authFoot}>MEDREP CONNECT PRO  ·  JOBS THAT MOVE YOU FORWARD</Text>
    </ScrollView>
  </KeyboardAvoidingView></SafeAreaView>
}

function JobsScreen(props: {
  tab: TabKey; jobs: Vacancy[]; visibleJobs: Vacancy[]; jobsLoading: boolean; jobsError: string; refreshing: boolean; search: string; setSearch: (v: string) => void;
  cityFilter: string; setCityFilter: (v: string) => void; setRefreshing: (v: boolean) => void; refreshJobs: () => void; onSelect: (job: Vacancy) => void
}) {
  const cities = [...new Set(props.jobs.map((job) => job.location).filter(Boolean))].sort()
  return <View style={{ flex: 1 }}>
    <View style={s.titleRow}><View><Text style={s.screenTitle}>{props.tab === 'priority' ? 'Priority jobs' : 'Find your next role'}</Text><Text style={s.screenSub}>{props.visibleJobs.length} verified opening{props.visibleJobs.length === 1 ? '' : 's'}</Text></View><View style={s.livePill}><View style={s.liveDot} /><Text style={s.liveText}>LIVE</Text></View></View>
    <View style={s.searchBox}><Ionicons name="search" size={19} color={C.muted} /><TextInput value={props.search} onChangeText={props.setSearch} placeholder="Search roles, companies, cities" placeholderTextColor="#94a3b8" style={s.searchInput} returnKeyType="search" />{props.search ? <Pressable onPress={() => props.setSearch('')}><Ionicons name="close-circle" size={18} color={C.muted} /></Pressable> : null}</View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.filters}><FilterChip label="All cities" active={!props.cityFilter} onPress={() => props.setCityFilter('')} />{cities.map((city) => <FilterChip key={city} label={city} active={props.cityFilter === city} onPress={() => props.setCityFilter(props.cityFilter === city ? '' : city)} />)}</ScrollView>
    {props.jobsLoading && !props.jobs.length ? <View style={s.center}><ActivityIndicator size="large" color={C.brand} /><Text style={s.muted}>Loading verified vacancies…</Text></View> : null}
    {props.jobsError ? <View style={s.errorCard}><Ionicons name="cloud-offline-outline" size={24} color={C.red} /><Text style={s.errorTitle}>Couldn’t load vacancies</Text><Text style={s.muted}>{props.jobsError}</Text><PrimaryButton title="Try again" onPress={props.refreshJobs} /></View> : null}
    {!props.jobsLoading && !props.jobsError && props.visibleJobs.length === 0 ? <View style={s.empty}><View style={s.emptyIcon}><Ionicons name="briefcase-outline" size={26} color={C.brand} /></View><Text style={s.emptyTitle}>No matching vacancies yet</Text><Text style={s.muted}>Try another search or refresh the live feed.</Text><Pressable onPress={props.refreshJobs} style={s.textLink}><Text style={s.linkText}>Refresh vacancies</Text></Pressable></View> : null}
    <FlatList data={props.visibleJobs} keyExtractor={(job) => job.id} contentContainerStyle={{ gap: 12, paddingBottom: 18 }} refreshControl={<RefreshControl refreshing={props.refreshing} onRefresh={() => { props.setRefreshing(true); props.refreshJobs() }} tintColor={C.brand} />} renderItem={({ item }) => <JobCard job={item} onPress={() => props.onSelect(item)} />} />
  </View>
}

function formatPostedDate(timestamp?: number): string {
  if (!timestamp || !Number.isFinite(timestamp)) return 'Date not available'
  return new Date(timestamp).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}

function JobCard({ job, onPress }: { job: Vacancy; onPress: () => void }) {
  const companyVisible = Boolean(job.company)
  return <Pressable onPress={onPress} style={({ pressed }) => [s.jobCard, pressed && { transform: [{ scale: 0.995 }], opacity: 0.96 }]}>
    <View style={s.jobTop}><View style={s.companyMark}><Text style={s.companyMarkText}>{companyVisible ? job.company.slice(0, 1).toUpperCase() : <Ionicons name="lock-closed" size={15} color={C.brand} />}</Text></View><View style={{ flex: 1 }}><Text style={s.jobTitle} numberOfLines={2}>{job.title}</Text><Text style={s.companyText} numberOfLines={1}>{companyVisible ? job.company : 'Company confidential'}</Text><Text style={s.postedDate}>Posted {formatPostedDate(job.postedAt)}</Text></View>{job.pinned ? <View style={s.priorityBadge}><Ionicons name="star" size={12} color="#a76800" /><Text style={s.priorityText}>PRIORITY</Text></View> : null}</View>
    <View style={s.chipRow}><Tag icon="briefcase-outline" label={job.rolePosition || job.category} /><Tag icon="location-outline" label={job.location} />{job.experience ? <Tag icon="time-outline" label={job.experience} /> : null}</View>
    <View style={s.jobBottom}><View><Text style={s.caption}>SALARY</Text><Text style={s.jobSalary}>{job.salary || 'As per company standards'}</Text></View><View style={s.viewButton}><Text style={s.viewButtonText}>View details</Text><Ionicons name="arrow-forward" size={14} color={C.brand} /></View></View>
  </Pressable>
}

function JobSheet({ job, onClose, onApply, onWatchAd, adBusy, onViewPlans, onUnlockSingle, singleUnlockBusy }: { job: Vacancy | null; onClose: () => void; onApply: (job: Vacancy, to: string, channel: 'email'|'whatsapp', name: string) => void; onWatchAd: (job: Vacancy) => void; adBusy: boolean; onViewPlans: () => void; onUnlockSingle: (job: Vacancy) => void; singleUnlockBusy: boolean }) {
  const unlocked = Boolean(job && isContactUnlocked(job))
  const phoneOptions = job ? [
    ...(job.contact ? [{ name: job.manager || 'Hiring contact', phone: job.contact }] : []),
    ...(job.managerAltPhone ? [{ name: 'Alternate contact', phone: job.managerAltPhone }] : []),
    ...(job.hiringContacts ?? []).map((contact) => ({ name: contact.name, phone: contact.phone })),
  ].filter((item) => whatsappNumber(item.phone)) : []
  const emailOptions = job ? [
    ...(job.managerEmail ? [{ name: job.manager || 'Hiring contact', email: job.managerEmail }] : []),
    ...(job.hiringContacts ?? []).filter((contact) => contact.email).map((contact) => ({ name: contact.name, email: contact.email as string })),
  ] : []
  return <Modal visible={Boolean(job)} animationType="slide" transparent onRequestClose={onClose}>
    <View style={s.modalShade}><View style={s.sheet}>
      <View style={s.sheetHandle} /><View style={s.sheetHeader}><Text style={s.sheetTitle} numberOfLines={2}>{job?.title}</Text>{job ? <Pressable onPress={()=>void Share.share({title:job.title,message:`${job.title} at ${job.company || 'a confidential company'} · ${job.location} · View via MedRep Connect Pro`})} style={s.iconButton}><Ionicons name="share-social-outline" size={18} color={C.brand}/></Pressable>:null}<Pressable onPress={onClose} style={s.iconButton}><Ionicons name="close" size={22} color={C.ink} /></Pressable></View>
      {job ? <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24, gap: 14 }}>
        <View style={s.sheetHero}><View style={s.companyMarkLarge}>{job.company ? <Text style={s.companyMarkLargeText}>{job.company.slice(0, 2).toUpperCase()}</Text> : <Ionicons name="lock-closed" size={20} color={C.brand} />}</View><View style={{ flex: 1 }}><Text style={s.sheetCompany}>{job.company || 'Company confidential'}</Text><Text style={s.muted}>{job.location} · {job.rolePosition || job.category}</Text></View></View>
        <View style={s.detailGrid}>{[["Posted",formatPostedDate(job.postedAt)],["Experience",job.experience],["Qualification",job.qualification],["Age limit",job.ageLimit],["Vacancies",job.vacancyCount],["Salary",job.salary],...(job.hq ? [['HQ',job.hq]] : []),...(job.division ? [['Division',job.division]] : [])].filter(([,value])=>value).map(([label,value])=><View key={label} style={s.detailCell}><Text style={s.caption}>{label?.toUpperCase()}</Text><Text style={s.detailValue}>{value}</Text></View>)}</View>
        <View style={s.descriptionCard}><Text style={s.cardTitle}>About this role</Text><Text style={s.bodyText}>{job.description || 'Contact the hiring team to learn more about this opportunity.'}</Text></View>
        <View style={s.descriptionCard}><Text style={s.cardTitle}>Hiring contacts</Text>{!unlocked ? <><Text style={s.bodyText}>Contact names, phone numbers and emails are private. A rewarded video can reveal only the company name; full hiring contacts require verified access.</Text>{job && !job.company && !job.companyUnlocked ? <PrimaryButton title={adBusy?'Loading or verifying video…':'Watch video to reveal company name'} onPress={()=>onWatchAd(job)} disabled={adBusy}/> : null}{job?<PrimaryButton title={singleUnlockBusy?'Verifying payment…':'Unlock this job · ₹5 / 24 hours'} onPress={()=>onUnlockSingle(job)} disabled={singleUnlockBusy}/>:null}<PrimaryButton title="View passes & access" onPress={onViewPlans} /></> : <>
          {job.manager && <View style={s.contactLine}><Text style={s.contactName}>{job.manager}{job.managerDesignation ? ` · ${job.managerDesignation}` : ''}</Text>{job.contact ? <Text style={s.contactDetail}>+91 {formatMobile(job.contact)}</Text> : null}</View>}
          {job.managerAltPhone ? <View style={s.contactLine}><Text style={s.contactName}>Alternate contact</Text><Text style={s.contactDetail}>+91 {formatMobile(job.managerAltPhone)}</Text></View> : null}
          {job.hiringContacts?.map((c, index) => <View key={`${c.phone}-${index}`} style={s.contactLine}><Text style={s.contactName}>{c.name}{c.designation ? ` · ${c.designation}` : ''}</Text><Text style={s.contactDetail}>+91 {formatMobile(c.phone)}</Text>{c.email ? <Text style={s.contactDetail}>{c.email}</Text> : null}</View>)}
          {phoneOptions.map((item,index)=>{const destination=whatsappNumber(item.phone); return destination ? <Pressable key={`${item.phone}-${index}`} onPress={()=>onApply(job,destination,'whatsapp',item.name)} style={s.applyContact}><Ionicons name="logo-whatsapp" size={19} color="#11865a"/><View style={{flex:1}}><Text style={s.applyContactTitle}>WhatsApp · {item.name}</Text><Text style={s.applyContactSub}>+91 {formatMobile(item.phone)}</Text></View><Ionicons name="open-outline" size={18} color={C.green}/></Pressable>:null})}
          {emailOptions.map((item,index)=><Pressable key={`${item.email}-${index}`} onPress={()=>onApply(job,item.email!,'email',item.name)} style={s.applyContact}><Ionicons name="mail-outline" size={19} color={C.brand}/><View style={{flex:1}}><Text style={s.applyContactTitle}>Email · {item.name}</Text><Text style={s.applyContactSub}>{item.email}</Text></View><Ionicons name="open-outline" size={18} color={C.brand}/></Pressable>)}
        </>}</View>
      </ScrollView> : null}
    </View></View>
  </Modal>
}

function AccountScreen(props: { profile: Profile; setProfile: React.Dispatch<React.SetStateAction<Profile>>; saveProfile: () => void; profileBusy: boolean; onSignOut: () => void; email: string; onApplications: () => void; onRequests: () => void; resumes: ResumeRecord[]; resumeBusy: boolean; photoUrl: string | null; photoBusy: boolean; onPickPhoto: () => void; onUploadResume: () => void; onOpenResume: (resume: ResumeRecord) => void; onRemoveResume: (resume: ResumeRecord) => void; onOpenStaff: (kind:'admin'|'vacancy') => void }) {
  const field = (key: ProfileField, label: string, placeholder: string, optional = false) => <Field key={key} label={`${label}${optional ? ' (optional)' : ''}`} value={props.profile[key] ?? ''} onChangeText={(value) => props.setProfile((current) => ({ ...current, [key]: value }))} placeholder={placeholder} />
  return <ScrollView contentContainerStyle={{ gap: 16, paddingBottom: 28 }}><View><Text style={s.screenTitle}>Your profile</Text><Text style={s.screenSub}>Your profile stays with your account on every device.</Text></View><View style={s.profileCard}><Pressable onPress={props.onPickPhoto} style={s.profileAvatar}>{props.photoUrl?<Image source={{uri:props.photoUrl}} style={{width:54,height:54,borderRadius:18}}/>:<Ionicons name="person" size={25} color={C.brand}/>}</Pressable><Text style={s.profileName}>{props.profile.full_name || 'Complete your profile'}</Text><Text style={s.muted}>{props.email}</Text><Pressable onPress={props.onPickPhoto}><Text style={s.linkText}>{props.photoBusy?'Uploading photo…':'Change profile photo'}</Text></Pressable></View><View style={s.descriptionCard}><Text style={s.cardTitle}>Private resume</Text><Text style={s.muted}>PDF, DOC or DOCX · maximum 2 MB · retained for up to 30 days</Text><PrimaryButton title={props.resumeBusy?'Working…':'Upload resume'} onPress={props.onUploadResume} disabled={props.resumeBusy}/>{props.resumes.map((resume)=><View key={resume.id} style={s.contactLine}><Text style={s.contactName}>{resume.file_name}</Text><Text style={s.contactDetail}>Expires {new Date(resume.expires_at).toLocaleDateString('en-IN')}</Text><View style={{flexDirection:'row',gap:8}}><Pressable onPress={()=>props.onOpenResume(resume)}><Text style={s.linkText}>Open / download</Text></Pressable><Pressable onPress={()=>props.onRemoveResume(resume)}><Text style={{color:C.red,fontWeight:'700'}}>Delete</Text></Pressable></View></View>)}</View><View style={{gap:12}}>{field('full_name','Full name','Your name')}{field('phone','Mobile number','10-digit Indian mobile')}{field('city','City','e.g. Bengaluru')}{field('state','State','e.g. Karnataka',true)}{field('address','Address','Full address',true)}{field('dob','Date of birth','DD/MM/YYYY',true)}{field('gender','Gender','Optional',true)}{field('languages','Languages','Comma-separated languages',true)}{field('skills','Skills','Comma-separated skills',true)}{field('preferredRoles','Preferred roles','Comma-separated role titles',true)}{field('ctc','Expected CTC','Salary expectation',true)}{field('noticePeriod','Notice period','e.g. 30 days',true)}{field('education','Education','Degree · institution · pass-out year (one entry per line)')}{field('experience','Experience','Current/previous role and duration',true)}{field('bio','Profile summary','At least 20 characters')}</View><PrimaryButton title={props.profileBusy?'Saving…':'Save profile'} onPress={props.saveProfile} disabled={props.profileBusy}/><Pressable onPress={props.onApplications} style={s.signOut}><Ionicons name="document-text-outline" size={18} color={C.brand}/><Text style={[s.signOutText,{color:C.brand}]}>My applications</Text></Pressable><Pressable onPress={props.onRequests} style={s.signOut}><Ionicons name="help-circle-outline" size={18} color={C.brand}/><Text style={[s.signOutText,{color:C.brand}]}>My support requests</Text></Pressable><Pressable onPress={()=>props.onOpenStaff('admin')} style={s.signOut}><Ionicons name="shield-checkmark-outline" size={18} color={C.brand}/><Text style={[s.signOutText,{color:C.brand}]}>Admin login</Text></Pressable><Pressable onPress={()=>props.onOpenStaff('vacancy')} style={s.signOut}><Ionicons name="briefcase-outline" size={18} color={C.brand}/><Text style={[s.signOutText,{color:C.brand}]}>Vacancy team login</Text></Pressable><Pressable onPress={props.onSignOut} style={s.signOut}><Ionicons name="log-out-outline" size={18} color={C.red}/><Text style={s.signOutText}>Sign out</Text></Pressable></ScrollView>
}

function PlansScreen({ plans, userId, subscribedUntil, onActivated }: { plans: Plan[]; userId: string; subscribedUntil: string | null; onActivated: () => void }) {
  return <ScrollView contentContainerStyle={{gap:14,paddingBottom:24}}><View><Text style={s.screenTitle}>Passes & pricing</Text><Text style={s.screenSub}>Unlock contact details with verified access.</Text></View>{subscribedUntil?<View style={s.planNote}><Ionicons name="checkmark-circle" size={20} color={C.green}/><Text style={s.bodyText}>Your pass is active until {new Date(subscribedUntil).toLocaleString('en-IN')}.</Text></View>:null}<View style={s.planNote}><Ionicons name="shield-checkmark-outline" size={20} color={C.green}/><Text style={s.bodyText}>Plan status and contact visibility are verified by the server. An ad unlock only reveals a company name; it never opens hiring contacts.</Text></View>{plans.map((plan)=><View key={plan.id} style={s.planCard}><View style={{flex:1}}><Text style={s.planTitle}>{plan.title}</Text><Text style={s.planDesc}>{plan.tagline || `${plan.days} days of full contact access`}</Text></View><Text style={s.planPrice}>₹{Math.round(plan.amount_paise/100)}</Text><Text style={s.planDuration}>{plan.days} days</Text><PlanCheckout plan={plan} userId={userId} onActivated={onActivated}/></View>)}{plans.length===0?<Text style={s.muted}>Plan pricing is temporarily unavailable.</Text>:null}</ScrollView>
}

function ApplicationsPanel({ rows, loading, onRefresh }: { rows: NativeApplication[]; loading: boolean; onRefresh: () => void }) {
  return <ScrollView contentContainerStyle={{gap:12,paddingBottom:24}}><View style={s.titleRow}><View><Text style={s.screenTitle}>My applications</Text><Text style={s.screenSub}>Application history linked to your account</Text></View><Pressable onPress={onRefresh} style={s.iconButton}><Ionicons name="refresh" size={18} color={C.ink}/></Pressable></View>{loading?<ActivityIndicator color={C.brand}/>:null}{!loading&&rows.length===0?<View style={s.empty}><Ionicons name="document-text-outline" size={28} color={C.brand}/><Text style={s.emptyTitle}>No applications yet</Text><Text style={s.muted}>Open a vacancy and choose a hiring contact to apply.</Text></View>:rows.map((row)=><View key={row.id} style={s.jobCard}><Text style={s.jobTitle}>{row.jobTitle}</Text><Text style={s.bodyText}>{row.company||'Company confidential'} · {row.channel||'Application'}</Text><Text style={s.muted}>To {row.manager||row.to||'Hiring contact'}{row.to?` · ${row.to}`:''}</Text><Text style={s.caption}>{row.sentAt?new Date(row.sentAt).toLocaleString('en-IN'):'Sent'}</Text></View>)}</ScrollView>
}

function RequestsPanel({ rows, loading, onRefresh, onCreate }: { rows: NativeRequest[]; loading: boolean; onRefresh: () => void; onCreate: () => void }) {
  return <ScrollView contentContainerStyle={{gap:12,paddingBottom:24}}><View style={s.titleRow}><View><Text style={s.screenTitle}>My requests</Text><Text style={s.screenSub}>Support replies and refund requests</Text></View><Pressable onPress={onRefresh} style={s.iconButton}><Ionicons name="refresh" size={18} color={C.ink}/></Pressable></View><PrimaryButton title="Contact support" onPress={onCreate}/>{loading?<ActivityIndicator color={C.brand}/>:null}{!loading&&rows.length===0?<View style={s.empty}><Text style={s.emptyTitle}>No requests</Text><Text style={s.muted}>Support requests you create will appear here.</Text></View>:rows.map((row)=><View key={row.id} style={s.jobCard}><Text style={s.jobTitle}>{row.subject}</Text><Text style={s.bodyText}>{row.kind} · {row.status}</Text>{row.admin_reply?<Text style={s.muted}>Reply: {row.admin_reply}</Text>:null}<Text style={s.caption}>{new Date(row.created_at).toLocaleString('en-IN')}</Text></View>)}</ScrollView>
}

function NotificationsScreen({ rows, loading, onRefresh }: { rows: Array<{id:string;title:string;body:string;type:string;createdAt:number;from:string}>; loading: boolean; onRefresh: () => void }) {
  return <ScrollView contentContainerStyle={{gap:12,paddingBottom:24}}><View style={s.titleRow}><View><Text style={s.screenTitle}>Notifications</Text><Text style={s.screenSub}>Updates for your account</Text></View><Pressable onPress={onRefresh} style={s.iconButton}><Ionicons name="refresh" size={18} color={C.ink}/></Pressable></View>{loading?<ActivityIndicator color={C.brand}/>:null}{!loading&&rows.length===0?<View style={s.empty}><Ionicons name="notifications-off-outline" size={28} color={C.brand}/><Text style={s.emptyTitle}>You’re all caught up</Text><Text style={s.muted}>New job and account updates will appear here.</Text></View>:rows.map((row)=><View key={row.id} style={s.jobCard}><Text style={s.jobTitle}>{row.title}</Text><Text style={s.bodyText}>{row.body}</Text><Text style={s.caption}>{row.from}{row.createdAt?` · ${new Date(row.createdAt).toLocaleString('en-IN')}`:''}</Text></View>)}</ScrollView>
}

function HelpScreen({ onCreateSupport }: { onCreateSupport: (message?: string) => void | Promise<void> }) {
  const [question, setQuestion] = useState('')
  const [lastQuestion, setLastQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  function reply() {
    const raw=question.trim(); const q=raw.toLowerCase(); if(!q)return
    setLastQuestion(raw)
    if(/refund|money back|charged twice|debited/.test(q)) setAnswer('Refund review: refunds are considered when a payment was deducted but a pass did not activate, the same pass was charged twice, or a failed payment still debited your account. Active passes are otherwise non-refundable. I cannot see bank activity, and the server/admin must verify every request. You may submit a support request with your permission below.')
    else if(/plan|price|pass|payment/.test(q)) setAnswer(`Available passes are shown under Passes. Android pass purchases go through Google Play and are activated only after server verification. The ₹5 one-vacancy unlock is a separate 24-hour Razorpay checkout.`)
    else if(/apply|application|contact/.test(q)) setAnswer('Open a vacancy, review its details and available hiring contacts, then complete your profile before applying. Your email/WhatsApp composer opens with profile details, and sent attempts are listed under Account → My applications.')
    else if(/profile|resume|account/.test(q)) setAnswer('Open Account to update your candidate details, profile photo and private resume. Keep your mobile, city, state, languages, skills, preferred role, education and summary current before applying.')
    else if(/job|search|city|priority/.test(q)) setAnswer('Use the search box and city chips on Home to narrow vacancies. Priority lists openings marked for priority visibility. Contacts remain protected until verified access is available.')
    else if(/notification|alert|bell/.test(q)) setAnswer('Open the bell from the app header to see account-visible notices. New job and account notices are loaded from the server; this page does not fake push delivery.')
    else setAnswer('I can guide you about vacancies, applying, your profile, passes, payments and account notices. For an account-specific issue, you can send a support request with your permission; the request is saved for the admin to review.')
    setQuestion('')
  }
  function askSupport() {
    const context = lastQuestion ? `User question: ${lastQuestion}\n\nApp guidance: ${answer || 'The user requested support.'}` : 'The user requested support from AI Help.'
    Alert.alert('Send support request', 'The message and your account email/profile summary will be sent to the administrator. Send it?', [{text:'Cancel',style:'cancel'},{text:'Send request',onPress:()=>{void onCreateSupport(context)}}])
  }
  return <ScrollView contentContainerStyle={{gap:14,paddingBottom:24}}><View><Text style={s.screenTitle}>AI Help</Text><Text style={s.screenSub}>Guidance about MedRep Connect Pro and its features.</Text></View><View style={s.descriptionCard}><Text style={s.cardTitle}>Ask a question</Text><TextInput value={question} onChangeText={setQuestion} placeholder="e.g. How do I apply? How do refunds work?" style={s.input} multiline/><PrimaryButton title="Get guidance" onPress={reply}/>{answer?<Text style={s.bodyText}>{answer}</Text>:null}</View><View style={s.planNote}><Text style={s.bodyText}>A support ticket is created only after you confirm. Track the administrator’s reply under Account → My requests.</Text><PrimaryButton title="Ask support (with permission)" onPress={askSupport}/></View></ScrollView>
}

function InfoScreen({ title, subtitle, icon, items }: { title:string; subtitle:string; icon:keyof typeof Ionicons.glyphMap; items:string[] }) { return <ScrollView contentContainerStyle={{gap:16,paddingBottom:24}}><View style={s.infoHero}><Ionicons name={icon} size={28} color={C.brand}/><Text style={s.screenTitle}>{title}</Text><Text style={s.screenSub}>{subtitle}</Text></View>{items.map((item,index)=><View key={index} style={s.infoItem}><Ionicons name="checkmark-circle" size={19} color={C.green}/><Text style={[s.bodyText,{flex:1}]}>{item}</Text></View>)}</ScrollView> }

function SuggestionSheet({ open,data,setData,busy,onClose,onSubmit }:{open:boolean;data:typeof initialSuggestion;setData:React.Dispatch<React.SetStateAction<typeof initialSuggestion>>;busy:boolean;onClose:()=>void;onSubmit:()=>void}) {
  const update=(key:keyof typeof initialSuggestion,value:string)=>setData((current)=>({...current,[key]:value}))
  return <Modal visible={open} animationType="slide" transparent onRequestClose={onClose}><View style={s.modalShade}><View style={[s.sheet,{maxHeight:'94%'}]}><View style={s.sheetHandle}/><View style={s.sheetHeader}><Text style={s.sheetTitle}>Post new vacancy</Text><Pressable onPress={onClose}><Ionicons name="close" size={22} color={C.ink}/></Pressable></View><ScrollView contentContainerStyle={{gap:12,paddingBottom:20}}><Text style={s.bodyText}>Your suggestion remains private until an administrator reviews and approves it.</Text><Field label="Vacancy title *" value={data.title} onChangeText={(v)=>update('title',v)} placeholder="e.g. Medical Representative"/><Field label="Company *" value={data.company} onChangeText={(v)=>update('company',v)} placeholder="Company name"/><Field label="Role/Position *" value={data.role} onChangeText={(v)=>update('role',v)} placeholder="MR / ABM / other role"/><Field label="City *" value={data.city} onChangeText={(v)=>update('city',v)} placeholder="e.g. Bengaluru"/><Field label="HQ / Headquarter" value={data.hq} onChangeText={(v)=>update('hq',v)} placeholder="e.g. Bengaluru HQ"/><Field label="Division" value={data.division} onChangeText={(v)=>update('division',v)} placeholder="e.g. Cardiology"/><Field label="Hiring name *" value={data.hiringName} onChangeText={(v)=>update('hiringName',v)} placeholder="Contact person"/><Field label="Hiring mobile *" value={data.phone} onChangeText={(v)=>update('phone',v)} placeholder="10-digit Indian mobile" keyboardType="phone-pad"/><Field label="Hiring email (optional)" value={data.email} onChangeText={(v)=>update('email',v)} placeholder="name@company.com" keyboardType="email-address"/><PrimaryButton title={busy?'Submitting…':'Submit for admin approval'} onPress={onSubmit} disabled={busy}/></ScrollView></View></View></Modal>
}
const initialSuggestion = { title: '', company: '', role: 'MR', city: '', hq: '', division: '', hiringName: '', phone: '', email: '' }

function Field(props: { label:string; value:string; onChangeText:(value:string)=>void; placeholder?:string; keyboardType?:'default'|'email-address'|'phone-pad'; autoCapitalize?:'none'|'sentences'|'words'; secureTextEntry?:boolean }) {
  return <View style={{gap:6}}><Text style={s.fieldLabel}>{props.label}</Text><TextInput value={props.value} onChangeText={props.onChangeText} placeholder={props.placeholder} placeholderTextColor="#94a3b8" keyboardType={props.keyboardType ?? 'default'} autoCapitalize={props.autoCapitalize ?? 'sentences'} secureTextEntry={props.secureTextEntry} style={s.input}/></View>
}
function PrimaryButton({ title,onPress,disabled=false }:{title:string;onPress:()=>void;disabled?:boolean}) { return <Pressable onPress={onPress} disabled={disabled} style={[s.primaryButton,disabled&&{opacity:.6}]}><Text style={s.primaryButtonText}>{title}</Text></Pressable> }
function FilterChip({ label,active,onPress }:{label:string;active:boolean;onPress:()=>void}) { return <Pressable onPress={onPress} style={[s.filterChip,active&&s.filterChipActive]}><Text style={[s.filterText,active&&s.filterTextActive]}>{label}</Text></Pressable> }
function Tag({ icon,label }:{icon:keyof typeof Ionicons.glyphMap;label:string}) { return <View style={s.tag}><Ionicons name={icon} size={12} color={C.brand}/><Text numberOfLines={1} style={s.tagText}>{label}</Text></View> }

const s = StyleSheet.create({
  app:{flex:1,backgroundColor:C.canvas}, center:{flex:1,alignItems:'center',justifyContent:'center',gap:12,backgroundColor:C.canvas}, muted:{fontSize:13,color:C.muted,lineHeight:19},
  authPage:{flex:1,backgroundColor:'#eff4ff'},authWrap:{flex:1},authScroll:{flexGrow:1,justifyContent:'center',alignItems:'center',padding:22,gap:22},authHero:{width:'100%',maxWidth:450,alignItems:'center',gap:12,paddingVertical:10},heroLogo:{width:56,height:56,borderRadius:18,backgroundColor:C.brand,alignItems:'center',justifyContent:'center',shadowColor:C.brand,shadowOpacity:.2,shadowRadius:14},heroLogoText:{fontSize:28,fontWeight:'900',color:C.white},heroTitle:{fontSize:27,lineHeight:34,fontWeight:'900',color:C.ink,textAlign:'center',maxWidth:420},heroText:{fontSize:14,lineHeight:21,color:C.muted,textAlign:'center',maxWidth:420},authCard:{width:'100%',maxWidth:450,backgroundColor:C.white,borderRadius:24,padding:20,gap:16,borderWidth:1,borderColor:C.line,shadowColor:'#18315e',shadowOpacity:.08,shadowRadius:18,elevation:2},authToggle:{flexDirection:'row',backgroundColor:'#f1f5f9',borderRadius:12,padding:4},toggleItem:{flex:1,paddingVertical:10,alignItems:'center',borderRadius:9},toggleActive:{backgroundColor:C.white,shadowColor:'#000',shadowOpacity:.08,shadowRadius:4,elevation:1},toggleText:{fontSize:13,fontWeight:'700',color:C.muted},toggleTextActive:{color:C.ink},smallCenter:{fontSize:11,color:C.muted,textAlign:'center'},authFoot:{fontSize:9,fontWeight:'800',letterSpacing:1.5,color:'#8794a9'},
  header:{height:68,paddingHorizontal:16,flexDirection:'row',alignItems:'center',gap:10,borderBottomWidth:1,borderBottomColor:C.line,backgroundColor:C.white},brandMark:{width:38,height:38,borderRadius:13,backgroundColor:C.brand,alignItems:'center',justifyContent:'center'},brandMarkText:{color:C.white,fontSize:21,fontWeight:'900'},brandName:{fontSize:15,fontWeight:'900',color:C.ink},brandSub:{fontSize:10,color:C.muted,marginTop:2},headerAction:{flexDirection:'row',alignItems:'center',gap:2,paddingHorizontal:8,paddingVertical:8,borderRadius:10,backgroundColor:C.pale},headerActionText:{fontSize:11,fontWeight:'800',color:C.brand},iconButton:{width:38,height:38,borderRadius:12,backgroundColor:'#f8fafc',alignItems:'center',justifyContent:'center'},content:{flex:1,width:'100%',alignSelf:'center',paddingHorizontal:16,paddingTop:18},tabBar:{flexDirection:'row',justifyContent:'space-around',alignItems:'center',paddingTop:9,paddingBottom:Platform.OS==='web'?9:8,borderTopWidth:1,borderTopColor:C.line,backgroundColor:C.white},tabItem:{alignItems:'center',justifyContent:'center',gap:2,minWidth:58},tabText:{fontSize:9,fontWeight:'700',color:C.muted},tabTextActive:{color:C.brand},
  titleRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:14},screenTitle:{fontSize:22,fontWeight:'900',color:C.ink},screenSub:{fontSize:12,color:C.muted,marginTop:4},livePill:{paddingHorizontal:9,paddingVertical:5,backgroundColor:C.greenPale,borderRadius:20,flexDirection:'row',alignItems:'center',gap:5},liveDot:{width:6,height:6,borderRadius:4,backgroundColor:C.green},liveText:{fontSize:9,fontWeight:'900',letterSpacing:.8,color:C.green},searchBox:{height:46,paddingHorizontal:12,borderRadius:14,backgroundColor:C.white,borderWidth:1,borderColor:C.line,flexDirection:'row',alignItems:'center',gap:8},searchInput:{flex:1,fontSize:13,color:C.ink},filters:{gap:7,paddingVertical:12,paddingRight:10},filterChip:{borderWidth:1,borderColor:C.line,borderRadius:20,backgroundColor:C.white,paddingHorizontal:12,paddingVertical:7},filterChipActive:{backgroundColor:C.brand,borderColor:C.brand},filterText:{fontSize:11,fontWeight:'700',color:C.muted},filterTextActive:{color:C.white},
  jobCard:{backgroundColor:C.white,borderRadius:18,padding:14,borderWidth:1,borderColor:C.line,shadowColor:'#14284c',shadowOpacity:.035,shadowRadius:10,elevation:1,gap:12},jobTop:{flexDirection:'row',alignItems:'center',gap:10},companyMark:{width:40,height:40,borderRadius:14,backgroundColor:C.pale,alignItems:'center',justifyContent:'center'},companyMarkText:{fontSize:14,fontWeight:'900',color:C.brand},jobTitle:{fontSize:14,fontWeight:'900',color:C.ink,lineHeight:20},companyText:{fontSize:11,color:C.muted,marginTop:3},postedDate:{fontSize:9,color:C.muted,marginTop:4},priorityBadge:{flexDirection:'row',gap:3,alignItems:'center',borderRadius:20,backgroundColor:'#fff5d9',paddingHorizontal:7,paddingVertical:4},priorityText:{fontSize:8,fontWeight:'900',color:'#946200'},chipRow:{flexDirection:'row',flexWrap:'wrap',gap:6},tag:{flexDirection:'row',alignItems:'center',gap:4,borderRadius:20,paddingHorizontal:8,paddingVertical:5,backgroundColor:'#f4f7ff'},tagText:{fontSize:10,fontWeight:'700',color:'#42516e',maxWidth:120},jobBottom:{borderTopWidth:1,borderTopColor:'#f1f5f9',paddingTop:10,flexDirection:'row',alignItems:'flex-end',justifyContent:'space-between'},caption:{fontSize:8,fontWeight:'900',letterSpacing:1,color:'#8793a8'},jobSalary:{fontSize:11,fontWeight:'800',color:C.ink,marginTop:3},viewButton:{flexDirection:'row',alignItems:'center',gap:4,padding:7},viewButtonText:{fontSize:11,fontWeight:'800',color:C.brand},
  centerCard:{flex:1,alignItems:'center',justifyContent:'center',gap:10},empty:{flex:1,alignItems:'center',justifyContent:'center',padding:30,gap:8},emptyIcon:{width:52,height:52,borderRadius:16,backgroundColor:C.pale,alignItems:'center',justifyContent:'center'},emptyTitle:{fontSize:16,fontWeight:'900',color:C.ink},textLink:{padding:8},linkText:{fontSize:12,fontWeight:'800',color:C.brand},errorCard:{alignItems:'center',gap:10,padding:20,backgroundColor:C.white,borderRadius:18,borderWidth:1,borderColor:'#fecaca'},errorTitle:{fontSize:15,fontWeight:'900',color:C.ink},primaryButton:{alignItems:'center',justifyContent:'center',paddingVertical:13,paddingHorizontal:18,backgroundColor:C.brand,borderRadius:13,marginTop:2},primaryButtonText:{fontSize:13,fontWeight:'900',color:C.white},input:{minHeight:46,borderWidth:1,borderColor:C.line,borderRadius:12,paddingHorizontal:12,paddingVertical:10,backgroundColor:C.white,color:C.ink,fontSize:13},fieldLabel:{fontSize:11,fontWeight:'800',color:'#334155'},errorText:{fontSize:12,color:C.red,lineHeight:18},
  modalShade:{flex:1,justifyContent:'flex-end',backgroundColor:'rgba(8,20,50,.42)'},sheet:{maxHeight:'92%',width:'100%',maxWidth:760,alignSelf:'center',backgroundColor:C.white,borderTopLeftRadius:24,borderTopRightRadius:24,padding:18,paddingTop:10},sheetHandle:{width:40,height:4,borderRadius:3,backgroundColor:'#cbd5e1',alignSelf:'center',marginBottom:13},sheetHeader:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12,paddingBottom:12,borderBottomWidth:1,borderBottomColor:C.line,marginBottom:14},sheetTitle:{flex:1,fontSize:19,fontWeight:'900',color:C.ink},sheetHero:{flexDirection:'row',alignItems:'center',gap:12},companyMarkLarge:{width:50,height:50,borderRadius:16,backgroundColor:C.pale,alignItems:'center',justifyContent:'center'},companyMarkLargeText:{fontSize:16,fontWeight:'900',color:C.brand},sheetCompany:{fontSize:14,fontWeight:'900',color:C.ink,marginBottom:4},detailGrid:{flexDirection:'row',flexWrap:'wrap',gap:8},detailCell:{minWidth:'46%',flex:1,backgroundColor:C.canvas,padding:11,borderRadius:13,borderWidth:1,borderColor:C.line},detailValue:{fontSize:12,fontWeight:'700',color:C.ink,marginTop:4},descriptionCard:{padding:14,borderRadius:16,backgroundColor:C.canvas,borderWidth:1,borderColor:C.line,gap:9},cardTitle:{fontSize:14,fontWeight:'900',color:C.ink},bodyText:{fontSize:12,lineHeight:19,color:'#475569'},contactLine:{paddingVertical:9,borderTopWidth:1,borderTopColor:C.line,gap:3},contactName:{fontSize:12,fontWeight:'800',color:C.ink},contactDetail:{fontSize:12,color:C.muted},applyContact:{minHeight:55,backgroundColor:C.white,borderWidth:1,borderColor:C.line,borderRadius:13,padding:10,flexDirection:'row',alignItems:'center',gap:10,marginTop:8},applyContactTitle:{fontSize:12,fontWeight:'800',color:C.ink},applyContactSub:{fontSize:10,color:C.muted,marginTop:2},
  profileCard:{padding:16,borderRadius:18,backgroundColor:C.white,borderWidth:1,borderColor:C.line,alignItems:'center',gap:5},profileAvatar:{width:46,height:46,borderRadius:16,backgroundColor:C.pale,alignItems:'center',justifyContent:'center'},profileName:{fontSize:14,fontWeight:'900',color:C.ink},signOut:{minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:7},signOutText:{fontSize:12,fontWeight:'800',color:C.red},planNote:{flexDirection:'row',alignItems:'flex-start',gap:10,padding:13,backgroundColor:C.greenPale,borderRadius:15},singleUnlock:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10,padding:15,borderRadius:16,backgroundColor:C.pale,borderWidth:1,borderColor:'#cad8ff'},singleUnlockTitle:{fontSize:13,fontWeight:'900',color:C.ink},singleUnlockSub:{flex:1,fontSize:10,color:C.muted},planCard:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:10,padding:14,backgroundColor:C.white,borderRadius:16,borderWidth:1,borderColor:C.line},planTitle:{fontSize:14,fontWeight:'900',color:C.ink},planDesc:{fontSize:10,color:C.muted,marginTop:4},planPrice:{fontSize:19,fontWeight:'900',color:C.ink},planDuration:{fontSize:10,color:C.muted},outlineButton:{borderWidth:1,borderColor:C.brand,borderRadius:11,paddingHorizontal:12,paddingVertical:8},outlineText:{fontSize:11,fontWeight:'800',color:C.brand},infoHero:{alignItems:'center',padding:18,borderRadius:18,backgroundColor:C.pale,gap:8},infoItem:{padding:13,borderRadius:14,backgroundColor:C.white,borderWidth:1,borderColor:C.line,flexDirection:'row',alignItems:'center',gap:9}
})
