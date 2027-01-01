import { Pressable, ScrollView, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'

const navy = '#172554'
const blue = '#1D4ED8'
const muted = '#64748b'
const line = '#e2e8f0'

function AccountRow({ icon, title, detail, onPress }: { icon: keyof typeof Ionicons.glyphMap; title: string; detail: string; onPress: () => void }) {
  return <Pressable onPress={onPress} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 15, borderRadius: 16, borderWidth: 1, borderColor: line, backgroundColor: '#ffffff', opacity: pressed ? 0.8 : 1 })}>
    <View style={{ width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#edf3ff' }}><Ionicons name={icon} size={21} color={blue}/></View>
    <View style={{ flex: 1, gap: 3 }}><Text style={{ color: navy, fontSize: 14, fontWeight: '900' }}>{title}</Text><Text style={{ color: muted, fontSize: 11 }}>{detail}</Text></View>
    <Ionicons name="chevron-forward" size={19} color={muted}/>
  </Pressable>
}

export default function AccountHub({ name, email, onProfile, onSupport, onPlans, onMyVacancies, onSavedJobs, onPrivacy, onTerms, onSignOut }: { name: string; email: string; onProfile: () => void; onSupport: () => void; onPlans: () => void; onMyVacancies: () => void; onSavedJobs: () => void; onPrivacy: () => void; onTerms: () => void; onSignOut: () => void }) {
  return <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
    <View style={{ gap: 5, paddingVertical: 5 }}><Text style={{ color: muted, fontSize: 13 }}>Manage your profile, support, access passes and legal preferences.</Text></View>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 18, backgroundColor: '#ffffff', borderWidth: 1, borderColor: line }}>
      <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: '#edf3ff', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="person" size={24} color={blue}/></View>
      <View style={{ flex: 1 }}><Text numberOfLines={1} style={{ color: navy, fontWeight: '900', fontSize: 15 }}>{name || 'Your profile'}</Text><Text numberOfLines={1} style={{ color: muted, fontSize: 12 }}>{email}</Text></View>
    </View>
    <AccountRow icon="person-outline" title="Your profile" detail="Personal details, education, experience, and account deletion" onPress={onProfile}/>
    <AccountRow icon="briefcase-outline" title="My posted vacancies" detail="View, edit, or delete vacancies posted from your account" onPress={onMyVacancies}/>
    <AccountRow icon="bookmark-outline" title="Saved jobs" detail="Return to vacancies bookmarked to your account" onPress={onSavedJobs}/>
    <AccountRow icon="chatbubbles-outline" title="Support & tickets" detail="Get help and follow replies to your support requests" onPress={onSupport}/>
    <AccountRow icon="card-outline" title="Passes & pricing" detail="See active access and securely purchase a pass" onPress={onPlans}/>
    <AccountRow icon="shield-checkmark-outline" title="Privacy Policy" detail="Data use, applications, advertising and your choices" onPress={onPrivacy}/>
    <AccountRow icon="document-text-outline" title="Terms & Conditions" detail="App usage, vacancy responsibilities and disclaimers" onPress={onTerms}/>
    <Pressable onPress={onSignOut} style={{ alignSelf: 'flex-start', paddingVertical: 11, paddingHorizontal: 14, borderRadius: 11, borderWidth: 1, borderColor: '#fecaca', flexDirection: 'row', alignItems: 'center', gap: 7 }}><Ionicons name="log-out-outline" size={17} color="#b42318"/><Text style={{ color: '#b42318', fontSize: 12, fontWeight: '800' }}>Sign out</Text></Pressable>
  </ScrollView>
}
