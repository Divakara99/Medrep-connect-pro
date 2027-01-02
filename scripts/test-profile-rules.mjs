import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PROFILE_BIO_MIN_LENGTH, profileCompletionIssues } from '../src/data/profileRules.ts'

const completeProfile = {
  phone: '+91 98765 43210',
  city: ' Bengaluru ',
  state: 'Karnataka',
  languages: ['English'],
  skills: ['Medical sales'],
  preferredRoles: ['MR'],
  education: [{ degree: 'B.Pharm', institution: 'City College', year: '2025' }],
  bio: 'Motivated pharma graduate with strong communication skills.',
  // Freshers can apply without experience; these fields are intentionally optional.
  experience: [],
}

assert.equal(PROFILE_BIO_MIN_LENGTH, 20)
assert.deepEqual(profileCompletionIssues(completeProfile), [], 'a job-ready profile is complete without optional fields')
assert.deepEqual(profileCompletionIssues({ ...completeProfile, phone: undefined }, '09876543210'), [], 'a valid account phone can fill the contact requirement')
assert.deepEqual(profileCompletionIssues({ ...completeProfile, phone: '58765 43210' }).includes('a valid phone number'), true)

const emptyIssues = profileCompletionIssues({})
assert.deepEqual(emptyIssues, [
  'a valid phone number',
  'your city',
  'your state',
  'at least one language',
  'at least one skill',
  'at least one preferred role',
  'one education entry with degree, institution, and pass-out year',
  `a short profile summary (at least ${PROFILE_BIO_MIN_LENGTH} characters)`,
])

assert.ok(profileCompletionIssues({
  ...completeProfile,
  languages: ['  '],
  skills: [],
  preferredRoles: [''],
  education: [{ degree: 'B.Pharm', institution: ' ', year: '2025' }],
  bio: 'too short',
}).length > 0, 'whitespace-only entries and incomplete education are not accepted')

assert.deepEqual(profileCompletionIssues({
  ...completeProfile,
  bio: 'x'.repeat(PROFILE_BIO_MIN_LENGTH),
}), [], 'the minimum-length bio is accepted')

const editor = await readFile(new URL('../src/components/ProfileEditor.tsx', import.meta.url), 'utf8')
const account = await readFile(new URL('../src/screens/AccountScreen.tsx', import.meta.url), 'utf8')
const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8')
const nativeApp = await readFile(new URL('../expo-app/App.tsx', import.meta.url), 'utf8')
assert.match(editor, /EditLabel label="Subject"/, 'education calls the field Subject')
assert.match(editor, /EditLabel label="Pass-out year"/, 'education labels the completion year clearly')
assert.match(editor, /<SearchableDropdown[\s\S]*id="profile-city"[\s\S]*INDIAN_CITY_SUGGESTIONS\.map/, 'city is searchable and retains a custom-town option')
assert.match(editor, /<SearchableDropdown[\s\S]*id="profile-state"[\s\S]*INDIAN_STATES_AND_UTS\.map/, 'state is searchable across Indian states and union territories')
assert.match(editor, /<MultiSelectDropdown[\s\S]*id="profile-languages"[\s\S]*INDIAN_LANGUAGES/, 'languages are selected from a searchable checklist')
assert.match(editor, /<MultiSelectDropdown[\s\S]*id="profile-skills"[\s\S]*PROFILE_SKILLS/, 'skills are selected from a searchable checklist')
assert.match(editor, /setRolesText\(e\.target\.value\); update\(\{ preferredRoles: split\(e\.target\.value\) \}\)/, 'preferred-role input preserves a trailing comma while typing')
assert.match(editor, /aria-controls="application-profile-fields"/, 'the application profile summary can collapse the profile form')
assert.match(editor, /<fieldset className="m-0 min-w-0 space-y-4 border-0 p-0">/, 'profile fields stay directly editable after saving')
assert.doesNotMatch(editor, /readOnly|Edit profile|PencilIcon|disabled=\{readOnly\}/, 'the profile editor has no edit gate or pencil-only mode')
assert.doesNotMatch(account, /profileEditing|onRequestEdit|onProfileReady/, 'the account screen does not put saved profile details behind edit mode')
assert.match(account, /onSaved=\{\(profile\) => \{\s*onSubscribed/, 'saving keeps profile editing available')
assert.doesNotMatch(account, /disabled=\{!profileEditing\}|Tap Edit profile above/, 'the profile-wide save action is not locked behind an edit button')
assert.doesNotMatch(nativeApp, /editingEducationId|editingPreviousId|setEditingEducationId|setEditingPreviousId/, 'native education and company entries do not require a separate edit toggle')
assert.match(nativeApp, /education\.map\(\(entry\) => <View key=\{entry\.id\}[\s\S]*?Course \/ Class \/ Stream/, 'saved education fields stay visible and directly editable')
assert.match(nativeApp, /previousCompanies\.map\(\(entry\) => <View key=\{entry\.id\}[\s\S]*?companyFields\(entry,\s*\(patch\)\s*=>\s*updatePrevious/, 'saved previous-company fields stay visible and directly editable')
assert.match(nativeApp, /Resume &amp; Documents[\s\S]*accordion\('personal', 'Personal Details'[\s\S]*accordion\('career', 'Career & Skills'[\s\S]*accordion\('education', 'Education & Experience'/, 'native profile uses progressive card sections')
const nativeAccountScreen = nativeApp.slice(nativeApp.indexOf('function AccountScreen('), nativeApp.indexOf('function PlansScreen('))
assert.match(nativeAccountScreen, /accessibilityLabel=\{editing \? 'Profile editing enabled' : 'Edit profile'\} onPress=\{\(\) => setEditing\(\(value\) => !value\)\}/, 'native profile has a pencil button that toggles edit mode')
assert.match(nativeAccountScreen, /editable=\{editing\}/, 'profile text inputs stay read-only until edit mode is activated')
assert.match(nativeAccountScreen, /disabled=\{!editing \|\| props\.profileBusy\}/, 'profile can only be saved after entering edit mode')
assert.match(nativeApp, /Complete \$\{remainingSections\} more section/, 'native profile completion banner reflects missing sections')
assert.match(nativeApp, /Save Profile[\s\S]*Sign out/, 'native profile keeps save and sign-out in its bottom action bar')
assert.match(account, /!keyboardOpen && <>[\s\S]*💾 Save profile[\s\S]*🚪 Logout/, 'Save and Logout are hidden while the keyboard is open')
assert.match(account, /whitespace-nowrap text-sm font-bold text-slate-900">MedRep Connect Pro/, 'the profile footer shows the app name on one line')
assert.match(account, /<Badge color="brand">\{APP_VERSION_LABEL\}<\/Badge>/, 'the profile footer shows the app version')
const accountBranding = account.slice(account.indexOf('About card:'), account.indexOf('{/* The paragraphs behind this card'))
assert.doesNotMatch(accountBranding, /PR #|CREATOR\.|APP_BUILD_LABEL|pull request|request id|code/i, 'the profile branding footer does not show an ID, code, or build stamp')
assert.match(account, /onClick=\{\(\) => editorRef\.current\?\.save\(\)\}/, 'the existing single profile-wide save action persists all profile changes')
assert.match(app, /setSelectedJob\(job\)[\s\S]*Profile saved — back to the job[\s\S]*'success'/, 'a completed profile returns to the job with a green success toast')

console.log('profile rules: required job-ready details, phone formats, education, bio, and fresher path passed')
