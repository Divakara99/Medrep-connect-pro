import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { CATEGORY_FIELDS, isVacancyCategory, UNIVERSAL_OPTIONAL, UNIVERSAL_REQUIRED, VACANCY_CATEGORIES, type VacancyCategory, type VacancyField } from '../../src/data/vacancyCategories'
import { normalizeIndianMobile } from '../../src/data/vacancyRules'
import { deleteMyPostedVacancy, editMyPostedVacancy, listMyPostedVacancies, type PostedVacancy } from './myPostedVacancies'

const blue = '#1D4ED8'
const ink = '#172554'
const muted = '#64748b'
const line = '#e2e8f0'

type Values = Record<string, string>

export default function MyPostedVacanciesScreen({ onChanged }: { onChanged: () => void }) {
  const [rows, setRows] = useState<PostedVacancy[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState('')
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<PostedVacancy | null>(null)
  const [notice, setNotice] = useState('')
  const reload = useCallback(async () => {
    setLoading(true); setError('')
    try { setRows(await listMyPostedVacancies()) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Your vacancies could not be loaded.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void reload() }, [reload])

  async function remove(row: PostedVacancy) {
    const title = row.data.title ?? row.data.job_title ?? 'this vacancy'
    Alert.alert('Delete posted vacancy', `Remove “${title}” from published vacancies?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => {
        setBusyId(row.id); setError(''); setNotice('')
        void deleteMyPostedVacancy(row.id).then(() => {
          setRows((current) => current.filter((item) => item.id !== row.id))
          setNotice('Vacancy removed from the published list.')
          onChanged()
        }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'The vacancy could not be removed.')).finally(() => setBusyId(''))
      } },
    ])
  }

  return <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 28 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ flex: 1 }}><Text style={{ color: ink, fontSize: 19, fontWeight: '900' }}>My posted vacancies</Text><Text style={{ color: muted, fontSize: 11 }}>Manage vacancies posted from your account</Text></View>
      <Pressable onPress={() => void reload()} disabled={loading} accessibilityLabel="Refresh posted vacancies" style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="refresh" size={19} color={blue}/></Pressable>
    </View>
    {notice ? <Text accessibilityRole="alert" style={{ padding: 10, borderRadius: 10, color: '#166534', backgroundColor: '#ecfdf5', fontSize: 12, fontWeight: '700' }}>{notice}</Text> : null}
    {error ? <Text accessibilityRole="alert" style={{ padding: 10, borderRadius: 10, color: '#b42318', backgroundColor: '#fff1f0', fontSize: 12, fontWeight: '700' }}>{error}</Text> : null}
    {loading && rows.length === 0 ? <ActivityIndicator color={blue}/> : !loading && rows.length === 0 ? <View style={{ padding: 22, alignItems: 'center', borderRadius: 16, borderWidth: 1, borderColor: line, backgroundColor: '#fff', gap: 6 }}><Ionicons name="briefcase-outline" size={28} color={blue}/><Text style={{ color: ink, fontWeight: '900' }}>No vacancies posted yet</Text><Text style={{ color: muted, fontSize: 11, textAlign: 'center' }}>Vacancies you publish will appear here for editing and removal.</Text></View> : rows.map((row) => {
      const title = row.data.title ?? row.data.job_title ?? 'Untitled vacancy'
      const company = typeof row.data.company === 'string' && row.data.company ? row.data.company : 'Company details'
      const location = typeof row.data.location === 'string' ? row.data.location : ''
      return <View key={row.id} style={{ padding: 13, borderRadius: 16, borderWidth: 1, borderColor: line, backgroundColor: '#fff', gap: 10 }}>
        <View><Text style={{ color: ink, fontSize: 13, fontWeight: '900' }}>{title}</Text><Text style={{ color: muted, fontSize: 11, marginTop: 3 }}>{company}{location ? ` · ${location}` : ''}</Text><Text style={{ color: muted, fontSize: 10, marginTop: 3 }}>{row.data.category} · {row.status}</Text></View>
        <View style={{ flexDirection: 'row', gap: 8 }}><Pressable onPress={() => setEditing(row)} style={{ flex: 1, minHeight: 38, borderRadius: 10, backgroundColor: '#edf3ff', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: blue, fontSize: 11, fontWeight: '900' }}>Edit vacancy</Text></Pressable><Pressable disabled={busyId === row.id} onPress={() => void remove(row)} style={{ minWidth: 78, minHeight: 38, borderRadius: 10, backgroundColor: '#fff1f0', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#b42318', fontSize: 11, fontWeight: '900' }}>{busyId === row.id ? 'Removing…' : 'Delete'}</Text></Pressable></View>
      </View>
    })}
    <EditPostedVacancySheet row={editing} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); setNotice('Vacancy updated.'); await reload(); onChanged() }} />
  </ScrollView>
}

function EditPostedVacancySheet({ row, onClose, onSaved }: { row: PostedVacancy | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const insets = useSafeAreaInsets()
  const [category, setCategory] = useState<VacancyCategory>(VACANCY_CATEGORIES[0])
  const [values, setValues] = useState<Values>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!row) return
    const data = row.data
    const all: Record<string, unknown> = { ...(data.meta ?? {}) }
    Object.assign(all, { job_title: data.job_title ?? data.title ?? '', experience: data.experience ?? '', qualification: data.qualification ?? '', contact_name: data.contact_name ?? data.manager ?? '', phone: data.phone ?? data.contact ?? '', email: data.email ?? '' })
    setCategory(isVacancyCategory(data.category) ? data.category : VACANCY_CATEGORIES[0])
    setValues(Object.fromEntries(Object.entries(all).map(([key, value]) => [key, Array.isArray(value) ? value.join(', ') : typeof value === 'string' ? value : value == null ? '' : String(value)])))
    setError('')
  }, [row])
  const setValue = (key: string, value: string) => setValues((current) => ({ ...current, [key]: value }))
  const config = CATEGORY_FIELDS[category]
  const universalKeys = new Set([...UNIVERSAL_REQUIRED, ...UNIVERSAL_OPTIONAL].map((field) => field.key))
  const optional = [...new Map(config.optional.map((field) => [field.key, field])).values()].filter((field) => !universalKeys.has(field.key))
  async function save() {
    if (!row || busy) return
    const required = [...UNIVERSAL_REQUIRED, ...config.required]
    const missing = required.filter((field) => !(values[field.key] ?? '').trim())
    if (missing.length) { setError(`Complete required fields: ${missing.map((field) => field.label).join(', ')}.`); return }
    const email = (values.email ?? '').trim()
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setError('Enter a valid email address, or leave it blank.'); return }
    const phone = normalizeIndianMobile(values.phone ?? '')
    if (!/^[6-9]\d{9}$/.test(phone)) { setError('Enter a valid 10-digit Indian mobile number.'); return }
    const keys = new Set([...UNIVERSAL_REQUIRED, ...UNIVERSAL_OPTIONAL, ...config.required, ...config.optional].map((field) => field.key))
    const fields = Object.fromEntries([...keys].map((key) => [key, (key === 'phone' ? phone : values[key] ?? '').trim()]))
    setBusy(true); setError('')
    try { await editMyPostedVacancy(row.id, { category, ...fields }); await onSaved() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The vacancy could not be updated.') }
    finally { setBusy(false) }
  }
  const render = (field: VacancyField, required: boolean) => <View key={`${field.key}-${required}`} style={{ gap: 5 }}><Text style={{ color: '#334155', fontSize: 11, fontWeight: '800' }}>{field.label}{required ? ' *' : ''}</Text><TextInput value={values[field.key] ?? ''} onChangeText={(value) => setValue(field.key, value)} placeholder={field.placeholder ?? field.label} placeholderTextColor="#94a3b8" keyboardType={field.kind === 'email' ? 'email-address' : field.kind === 'tel' ? 'phone-pad' : 'default'} autoCapitalize={field.kind === 'email' ? 'none' : 'sentences'} multiline={field.kind === 'textarea'} textAlignVertical={field.kind === 'textarea' ? 'top' : 'auto'} style={{ minHeight: field.kind === 'textarea' ? 86 : 44, borderWidth: 1, borderColor: line, borderRadius: 11, paddingHorizontal: 11, paddingVertical: 9, color: ink, backgroundColor: '#fff', fontSize: 12 }}/></View>
  return <Modal visible={Boolean(row)} transparent animationType="slide" onRequestClose={onClose}><View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(8,20,50,.42)' }}><View style={{ width: '100%', maxWidth: 760, maxHeight: '94%', alignSelf: 'center', padding: 17, paddingBottom: Math.max(18, insets.bottom + 10), borderTopLeftRadius: 22, borderTopRightRadius: 22, backgroundColor: '#fff' }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: line, marginBottom: 12 }}><Text style={{ color: ink, fontSize: 18, fontWeight: '900', flex: 1 }}>Edit your vacancy</Text><Pressable onPress={onClose} accessibilityLabel="Close editor"><Ionicons name="close" size={23} color={ink}/></Pressable></View>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 11, paddingBottom: 18 }}>
      <Text style={{ color: '#334155', fontSize: 11, fontWeight: '800' }}>Category</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{VACANCY_CATEGORIES.map((item) => <Pressable key={item} onPress={() => { setCategory(item); setError('') }} style={{ paddingHorizontal: 9, paddingVertical: 7, borderRadius: 16, backgroundColor: category === item ? blue : '#f1f5f9' }}><Text style={{ color: category === item ? '#fff' : ink, fontSize: 10, fontWeight: '800' }}>{item}</Text></Pressable>)}</View>
      {UNIVERSAL_REQUIRED.map((field) => render(field, true))}
      {UNIVERSAL_OPTIONAL.map((field) => render(field, false))}
      {config.required.map((field) => render(field, true))}
      <Text style={{ color: ink, fontSize: 12, fontWeight: '900', marginTop: 4 }}>Optional details</Text>
      {optional.map((field) => render(field, false))}
      {error ? <Text accessibilityRole="alert" style={{ color: '#b42318', fontSize: 11, fontWeight: '700' }}>{error}</Text> : null}
      <Pressable disabled={busy} onPress={() => void save()} style={{ minHeight: 45, borderRadius: 12, backgroundColor: blue, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.6 : 1 }}><Text style={{ color: '#fff', fontSize: 12, fontWeight: '900' }}>{busy ? 'Saving…' : 'Save changes'}</Text></Pressable>
    </ScrollView>
  </View></View></Modal>
}
