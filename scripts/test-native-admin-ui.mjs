import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')
const admin = await read('expo-app/AdminPortal.native.tsx')
const app = await read('expo-app/App.tsx')
const account = await read('expo-app/src/AccountHub.native.tsx')
const version = await read('expo-app/src/appVersion.ts')
const appJson = JSON.parse(await read('expo-app/app.json'))
const packageJson = JSON.parse(await read('expo-app/package.json'))
const gradle = await read('expo-app/android/app/build.gradle')

assert.match(admin, /const nav = <Modal visible=\{menuOpen\}[\s\S]*tabs\.map\(\(item\)/, 'native admin section links live in a hamburger drawer')
assert.match(admin, /onMenu=\{\(\) => setMenuOpen\(true\)\}/, 'admin header opens the menu')
assert.doesNotMatch(admin, />Open Profile<\/Text>/, 'Settings does not repeat the Profile navigation option')
assert.match(admin, /Posted by \{posterName\}[\s\S]*formatVacancyPostDate\(postedAt\)[\s\S]*vacancyAgeLabel\(postedAt\)/, 'vacancy cards identify the poster and show a posted date and listing age')
assert.match(admin, /Hiring contact: \{posterPhone\}[\s\S]*Call contact[\s\S]*callVacancyContact\(item\)/, 'vacancy cards show a hiring contact and provide a direct call action')
assert.match(admin, /following up on your support ticket[\s\S]*Your message: \$\{ticket\.message\}/, 'ticket email replies open with the user and request details prefilled')
assert.match(app, /locationPermissionPromptedAtLaunch[\s\S]*Platform\.OS !== 'android'[\s\S]*Location\.requestForegroundPermissionsAsync\(\)/, 'Android asks for foreground location on first app launch, before sign-in')
assert.match(app, /MedRep Connect Pro · \{APP_VERSION_LABEL\}/, 'the user app menu/header displays its shipped version')
assert.match(account, /APP_VERSION_LABEL[\s\S]*accessibilityLabel=\{`App version/, 'the user Account section displays the app version')
assert.match(version, /Constants\.expoConfig\?\.version[\s\S]*Constants\.expoConfig\?\.android\?\.versionCode/, 'the displayed version and build number come from Expo config')
assert.equal(appJson.expo.version, '1.1.4')
assert.equal(appJson.expo.android.versionCode, 33)
assert.equal(packageJson.version, appJson.expo.version)
assert.match(gradle, /versionCode 33\s+versionName "1\.1\.4"/, 'the checked-in Android project matches the Expo version and code')

console.log('native admin UI: hamburger menu, vacancy poster/date/age/call, prefilled ticket replies, first-launch location prompt, and version 1.1.4 (33) passed')
