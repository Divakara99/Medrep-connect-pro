import { Image, Pressable, ScrollView, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { APP_VERSION_LABEL } from './appVersion'

const navy = '#172554'
const blue = '#1D4ED8'
const muted = '#64748b'
const line = '#e2e8f0'

function AccountRow({ icon, title, detail, onPress }: { icon: keyof typeof Ionicons.glyphMap; title: string; detail: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ minHeight: 88, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 15, borderRadius: 18, borderWidth: 1, borderColor: '#d9e0e9', backgroundColor: '#ffffff', shadowColor: '#182b4c', shadowOpacity: 0.035, shadowRadius: 5, elevation: 1, opacity: pressed ? 0.82 : 1 })}>
    <View style={{ width: 52, height: 52, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: '#edf3ff' }}><Ionicons name={icon} size={25} color={blue}/></View>
    <View style={{ flex: 1, minWidth: 0, gap: 4 }}><Text style={{ color: '#101828', fontSize: 14, fontWeight: '800' }}>{title}</Text><Text style={{ color: muted, fontSize: 11, lineHeight: 16 }}>{detail}</Text></View>
    <Ionicons name="chevron-forward" size={20} color="#64748b"/>
  </Pressable>
}

export default function AccountHub({ name, email, photoUrl, subscribedUntil, onProfile, onSupport, onPlans, onMyVacancies, onSavedJobs, onPrivacy, onTerms, onSignOut }: { name: string; email: string; photoUrl?: string | null; subscribedUntil?: string | null; onProfile: () => void; onSupport: () => void; onPlans: () => void; onMyVacancies: () => void; onSavedJobs: () => void; onPrivacy: () => void; onTerms: () => void; onSignOut: () => void }) {
  const premiumMember = Boolean(subscribedUntil && Number.isFinite(Date.parse(subscribedUntil)) && Date.parse(subscribedUntil) > Date.now())
  return <ScrollView contentContainerStyle={{ gap: 12, paddingTop: 3, paddingBottom: 20 }}>
    <View style={{ minHeight: 104, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 15, borderRadius: 18, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#d9e0e9', shadowColor: '#182b4c', shadowOpacity: 0.035, shadowRadius: 5, elevation: 1 }}>
      {photoUrl ? <Image source={{ uri: photoUrl }} accessibilityLabel={`${name || 'Account'} profile photo`} style={{ width: 62, height: 62, borderRadius: 31, backgroundColor: '#edf3ff' }}/> : <View style={{ width: 62, height: 62, borderRadius: 31, backgroundColor: '#edf3ff', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="person" size={30} color={blue}/></View>}
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text numberOfLines={1} style={{ color: '#101828', fontWeight: '900', fontSize: 16 }}>{name || 'Your profile'}</Text>
        <Text numberOfLines={1} style={{ color: muted, fontSize: 11 }}>{email}</Text>
        <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 14, backgroundColor: '#f1f4f8' }}><Ionicons name={premiumMember ? 'shield-checkmark-outline' : 'person-outline'} size={12} color={premiumMember ? blue : muted}/><Text style={{ color: '#475467', fontSize: 9, fontWeight: '700' }}>{premiumMember ? 'Premium Member' : 'Free Member'}</Text></View>
      </View>
      <Pressable accessibilityRole="button" onPress={onProfile} style={{ minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 9, borderRadius: 18, borderWidth: 1, borderColor: '#d9e0e9', backgroundColor: '#fff' }}><Text style={{ color: blue, fontSize: 10, fontWeight: '700' }}>View Profile</Text><Ionicons name="chevron-forward" size={14} color={blue}/></Pressable>
    </View>
    <AccountRow icon="briefcase-outline" title="My posted vacancies" detail="View, edit, or delete vacancies posted from your account" onPress={onMyVacancies}/>
    <AccountRow icon="bookmark-outline" title="Saved jobs" detail="Return to vacancies bookmarked to your account" onPress={onSavedJobs}/>
    <AccountRow icon="chatbubbles-outline" title="Support & tickets" detail="Get help and follow replies to your support requests" onPress={onSupport}/>
    <AccountRow icon="card-outline" title="Passes & pricing" detail="See active access and securely purchase a pass" onPress={onPlans}/>
    <AccountRow icon="shield-checkmark-outline" title="Privacy Policy" detail="Data use, applications, advertising and your choices" onPress={onPrivacy}/>
    <AccountRow icon="document-text-outline" title="Terms & Conditions" detail="App usage, vacancy responsibilities and disclaimers" onPress={onTerms}/>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 2, paddingTop: 3 }}><Pressable accessibilityRole="button" onPress={onSignOut} style={({ pressed }) => ({ alignSelf: 'flex-start', minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: '#f0caca', backgroundColor: '#fff1f1', opacity: pressed ? 0.75 : 1 })}><Ionicons name="log-out-outline" size={17} color="#b42318"/><Text style={{ color: '#b42318', fontSize: 12, fontWeight: '800' }}>Sign out</Text></Pressable><Text accessibilityLabel={`App version ${APP_VERSION_LABEL}`} style={{ color: muted, fontSize: 10, fontWeight: '700' }}>{APP_VERSION_LABEL}</Text></View>
  </ScrollView>
}
