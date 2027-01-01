import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { formatMobile, isContactUnlocked, whatsappNumber, type Vacancy } from './supabase'

export type HiringContactChannel = 'email' | 'whatsapp' | 'call'
type Contact = { name: string; designation?: string; phone?: string; email?: string }

export default function HiringContactCard({
  job,
  adBusy,
  onWatchAd,
  onViewPlans,
  onApply,
}: {
  job: Vacancy
  adBusy: boolean
  onWatchAd: (job: Vacancy) => void
  onViewPlans: () => void
  onApply: (job: Vacancy, to: string, channel: HiringContactChannel, name: string) => void
}) {
  const unlocked = isContactUnlocked(job)
  const first = job.hiringContacts?.[0]
  const contacts: Contact[] = []
  if (job.manager || job.contact || job.cleanedPhone || job.managerEmail) {
    contacts.push({
      name: job.manager || first?.name || 'Hiring Manager',
      designation: job.managerDesignation || first?.designation,
      phone: job.cleanedPhone || job.contact || first?.phone,
      email: job.managerEmail || first?.email,
    })
  }
  if (job.managerAltPhone) contacts.push({ name: 'Alternate Contact', phone: job.managerAltPhone })
  for (const contact of job.hiringContacts ?? []) {
    if (contacts.some((item) => item.phone === contact.phone && item.email === contact.email && item.name === contact.name)) continue
    contacts.push(contact)
  }

  return <View style={styles.card}>
    <View style={styles.header}>
      <Ionicons name={unlocked ? 'shield-checkmark' : 'lock-closed'} size={20} color={unlocked ? colors.brand : colors.muted}/>
      <Text style={styles.title}>Hiring Contact</Text>
      {unlocked ? <View style={styles.verifiedBadge}><Ionicons name="checkmark-circle" size={15} color={colors.brand}/><Text style={styles.verifiedBadgeText}>Verified</Text></View> : null}
    </View>
    {!unlocked ? <>
      <MaskedField icon="person-outline" label="Name" value="••••••••••" accessibilityLabel="Hiring manager hidden"/>
      <MaskedField icon="call-outline" label="Phone" value="+91 ••••• •••••" accessibilityLabel="Phone number hidden"/>
      <MaskedField icon="mail-outline" label="Email" value="••••••@••••••.com" accessibilityLabel="Email address hidden"/>
      <Pressable accessibilityRole="button" accessibilityLabel="Unlock Contact (Watch Ad)" onPress={() => onWatchAd(job)} disabled={adBusy} style={({ pressed }) => [styles.primaryButton, pressed && !adBusy && styles.pressed, adBusy && styles.disabled]}>
        <Ionicons name="play-circle-outline" size={20} color={colors.white}/>
        <Text style={styles.primaryText}>{adBusy ? 'Checking reward…' : 'Unlock Contact (Watch Ad)'}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="View Plans" onPress={onViewPlans} style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}>
        <Ionicons name="diamond-outline" size={18} color={colors.brand}/><Text style={styles.secondaryText}>View Plans</Text>
      </Pressable>
      <Text style={styles.helper}>Free via 1 rewarded ad, or skip with Pro.</Text>
    </> : contacts.length ? <>
      {contacts.map((contact, index) => {
        const displayName = `${contact.name}${contact.designation ? ` (${contact.designation})` : ''}`
        const phone = contact.phone ? formatMobile(contact.phone) : ''
        const validPhone = /^[6-9]\d{9}$/.test(phone)
        return <View key={`${contact.name}-${contact.phone ?? ''}-${contact.email ?? ''}-${index}`} style={styles.contactBlock}>
          <MaskedField icon="person-circle-outline" label="Name" value={displayName} unlocked/>
          {contact.phone ? <MaskedField icon="call-outline" label="Phone" value={`+91 ${formatMobile(contact.phone)}`} unlocked iconColor="#16a765"/> : null}
          {contact.email ? <MaskedField icon="mail-outline" label="Email" value={contact.email} unlocked iconColor="#e36b43"/> : null}
          <View style={styles.actions}>
            {validPhone ? <ActionButton label="Call" icon="call" color={colors.brand} background="#eef3ff" border="#cad8ff" onPress={() => onApply(job, contact.phone!, 'call', contact.name)} accessibilityLabel={`Call ${displayName}`}/> : null}
            {validPhone && whatsappNumber(contact.phone) ? <ActionButton label="WhatsApp" icon="logo-whatsapp" color="#11865a" background="#e8f7ef" border="#bce9d2" onPress={() => onApply(job, contact.phone!, 'whatsapp', contact.name)} accessibilityLabel={`WhatsApp ${displayName}`}/> : null}
            {contact.email ? <ActionButton label="Email" icon="mail" color="#c64c28" background="#fff3ed" border="#f3d0c1" onPress={() => onApply(job, contact.email!, 'email', contact.name)} accessibilityLabel={`Email ${displayName}`}/> : null}
          </View>
        </View>
      })}
      <View style={styles.verifiedStatus}><Ionicons name="checkmark-circle" size={17} color={colors.brand}/><Text style={styles.verifiedStatusText}>Verified Hiring Manager</Text></View>
    </> : <View style={styles.empty}><Ionicons name="information-circle-outline" size={18} color={colors.muted}/><Text style={styles.emptyText}>No hiring contact details were supplied for this vacancy.</Text></View>}
  </View>
}

function MaskedField({ icon, label, value, unlocked = false, iconColor, accessibilityLabel }: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string; unlocked?: boolean; iconColor?: string; accessibilityLabel?: string }) {
  return <View style={styles.field}>
    <Ionicons name={icon} size={17} color={iconColor ?? (unlocked ? colors.brand : colors.muted)}/>
    <View style={{ flex: 1, minWidth: 0 }}><Text style={styles.fieldLabel}>{label}</Text><Text accessibilityLabel={accessibilityLabel ?? value} numberOfLines={2} style={[styles.fieldValue, unlocked && styles.unlockedValue]}>{value}</Text></View>
  </View>
}

function ActionButton({ label, icon, color, background, border, onPress, accessibilityLabel }: { label: string; icon: keyof typeof Ionicons.glyphMap; color: string; background: string; border: string; onPress: () => void; accessibilityLabel: string }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} style={({ pressed }) => [styles.actionButton, { backgroundColor: background, borderColor: border }, pressed && styles.pressed]}>
    <Ionicons name={icon} size={16} color={color}/><Text numberOfLines={1} style={[styles.actionText, { color }]}>{label}</Text>
  </Pressable>
}

const colors = { brand: '#1748dc', muted: '#64748b', line: '#e2e8f0', ink: '#172554', white: '#ffffff' }
const styles = StyleSheet.create({
  card: { padding: 16, borderRadius: 12, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, shadowColor: '#14284c', shadowOpacity: 0.09, shadowRadius: 10, elevation: 3, gap: 11 },
  header: { minHeight: 28, flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontSize: 16, fontWeight: '900', color: colors.ink },
  verifiedBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 14, backgroundColor: '#edf4ff' },
  verifiedBadgeText: { fontSize: 10, fontWeight: '800', color: colors.brand },
  field: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  fieldLabel: { fontSize: 10, color: colors.muted, marginBottom: 2 },
  fieldValue: { fontSize: 13, fontWeight: '700', letterSpacing: 0.4, color: '#8793a8' },
  unlockedValue: { color: colors.ink, letterSpacing: 0, fontWeight: '800' },
  primaryButton: { minHeight: 49, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12, borderRadius: 12, backgroundColor: colors.brand, shadowColor: colors.brand, shadowOpacity: 0.2, shadowRadius: 7, elevation: 2 },
  primaryText: { fontSize: 12, fontWeight: '900', color: colors.white },
  secondaryButton: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  secondaryText: { fontSize: 12, fontWeight: '800', color: colors.brand },
  helper: { fontSize: 10, color: colors.muted, textAlign: 'center' },
  contactBlock: { padding: 10, borderRadius: 11, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: colors.line, gap: 3 },
  actions: { flexDirection: 'row', gap: 6, marginTop: 8 },
  actionButton: { minHeight: 40, minWidth: 68, flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 7, borderRadius: 10, borderWidth: 1 },
  actionText: { fontSize: 10, fontWeight: '900' },
  verifiedStatus: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 5 },
  verifiedStatusText: { fontSize: 11, fontWeight: '800', color: colors.brand },
  empty: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10, backgroundColor: '#f4f7fb' },
  emptyText: { flex: 1, fontSize: 12, lineHeight: 18, color: colors.muted },
  pressed: { opacity: 0.82 },
  disabled: { opacity: 0.6 },
})
