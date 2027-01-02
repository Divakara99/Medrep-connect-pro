import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const nativeAdmin = await readFile(new URL('../expo-app/AdminPortal.native.tsx', import.meta.url), 'utf8')
const expoConfig = JSON.parse(await readFile(new URL('../expo-app/app.json', import.meta.url), 'utf8'))
assert.match(nativeAdmin, /function AdminProfilePanel/, 'admin Profile tab uses its dedicated profile dashboard')
assert.match(nativeAdmin, /secureTextEntry=\{!showPassword\}[\s\S]*accessibilityLabel=\{showPassword \? 'Hide password' : 'Show password'\}[\s\S]*eye-off-outline/, 'admin login includes an accessible password visibility toggle')
assert.match(nativeAdmin, /Active Sessions[\s\S]*Full Control[\s\S]*Tickets Resolved[\s\S]*Verification/, 'profile contains the four metric-driven summary cards')
assert.match(nativeAdmin, /Admin Status &amp; Sync[\s\S]*Last sync:/, 'profile shows real admin data sync status')
assert.match(nativeAdmin, /Account Information[\s\S]*infoRow\('♙', 'Name'[\s\S]*infoRow\('✉', 'Email'[\s\S]*infoRow\('◆', 'Role'[\s\S]*infoRow\('▦', 'Department'[\s\S]*infoRow\('▣', 'Joined'/, 'profile shows administrator account details')
assert.match(nativeAdmin, /Session Security[\s\S]*Protected Session \(Authenticated\)/, 'profile describes the authenticated admin session')
assert.match(nativeAdmin, /resolvedTicketsResult\.count \?\? 0/, 'resolved-ticket metric comes from the server count, not placeholder data')
assert.match(nativeAdmin, /mfaVerified = assurance\?\.currentLevel === 'aal2'/, '2FA status reflects the current Supabase assurance level')
assert.match(nativeAdmin, /tab === 'Settings'[\s\S]*<Pressable accessibilityRole="button" onPress=\{onExit\}[\s\S]*backgroundColor: '#fff1f0'[\s\S]*color: red[\s\S]*>Sign out<\/Text>/, 'Settings includes a red sign-out button using the secure admin exit flow')
assert.equal((nativeAdmin.match(/>Sign out<\/Text>/g) ?? []).length, 1, 'only one visible Admin sign-out button remains')
assert.doesNotMatch(nativeAdmin, /<Header[^>]*onExit=|onSignOut=\{onExit\}/, 'sign-out is not duplicated in the header or profile tab')
assert.match(nativeAdmin, /requestForegroundPermissionsAsync\(\)/, 'exact current location is shown only after foreground permission is granted')
assert.match(nativeAdmin, /Location\.Accuracy\.Highest/, 'device location uses highest available accuracy')
assert.match(nativeAdmin, /GPS coordinates: \{deviceLocation\.coordinates\}/, 'the exact coordinates are visible in the security card')
assert.match(nativeAdmin, /Location is not saved or shared\./, 'device location stays local to this profile')
assert.ok(expoConfig.expo.plugins.some((plugin) => Array.isArray(plugin) && plugin[0] === 'expo-location'), 'native builds declare an explicit foreground-location permission explanation')

console.log('admin profile: metric summary, account details, live sync, verified session, exact local device location and secure sign-out passed')
