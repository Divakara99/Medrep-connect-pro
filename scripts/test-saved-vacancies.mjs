import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')
const [sql, webData, nativeData, webCard, nativeApp, hiringContactCard, jobDetail, savedScreen, accountHub] = await Promise.all([
  read('supabase/saved_vacancies.sql'),
  read('src/data/savedVacancies.ts'),
  read('expo-app/src/savedVacancies.ts'),
  read('src/components/JobCard.tsx'),
  read('expo-app/App.tsx'),
  read('expo-app/src/HiringContactCard.tsx'),
  read('src/components/JobDetail.tsx'),
  read('src/screens/SavedJobsScreen.tsx'),
  read('expo-app/src/AccountHub.native.tsx'),
])

assert.match(sql, /PRIMARY KEY \(user_id, vacancy_id\)/, 'a user can save a vacancy only once')
assert.match(sql, /ENABLE ROW LEVEL SECURITY/)
assert.match(sql, /USING \(user_id = auth\.uid\(\)\)/, 'users can read and delete only their saved jobs')
assert.match(sql, /WITH CHECK \(user_id = auth\.uid\(\)\)/, 'users can save only for their own account')
for (const source of [webData, nativeData]) {
  assert.match(source, /listSavedVacancyIds/)
  assert.match(source, /setVacancySaved/)
  assert.match(source, /from\('saved_vacancies'\)/)
}
assert.match(webCard, /aria-label=\{saved \? 'Remove job from saved jobs' : 'Save job'\}/, 'web card bookmark is accessible')
assert.match(webCard, /<ShareJobButton job=\{job\} icon/, 'web card keeps its share icon')
assert.match(webCard, /absolute right-2 top-1\.5 flex items-center gap-0\.5/, 'web share and save symbols sit beside the job title')
assert.ok(webCard.indexOf('absolute right-2 top-1.5') < webCard.indexOf('Footer strip'), 'web card actions appear above the metadata footer')
assert.match(nativeApp, /accessibilityLabel=\{saved \? `Remove \$\{job\.title\} from saved jobs` : `Save \$\{job\.title\}`\}/, 'Expo bookmark is accessible and reflects saved state')
assert.match(nativeApp, /accessibilityLabel=\{`Share \$\{job\.title\}`\}/, 'Expo job card has an accessible share action')
assert.match(nativeApp, /<View style=\{s\.jobTop\}>[\s\S]*accessibilityLabel=\{saved \?[\s\S]*s\.cardIconButton[\s\S]*accessibilityLabel=\{`Share \$\{job\.title\}`\}/, 'Expo share and save symbols sit inline beside the company header')
assert.match(nativeApp, /const shareText = formatJobShare\(job\)/, 'Expo cards use the formatted share text builder')
assert.match(nativeApp, /\*Job Title:\* \$\{cleanJobTitle\(job\.title\)\}/, 'Expo share formats the title as a WhatsApp bold field')
assert.match(nativeApp, /\*Company:\* \$\{job\.company\.trim\(\)\}/, 'Expo share includes the now-public company name')
assert.match(nativeApp, /\*HQ \/ Area:\* /, 'Expo share includes HQ / area')
assert.match(nativeApp, /Apply now via MedRep Connect Pro!/, 'Expo share includes the application attribution')
assert.match(nativeApp, /if \(includeContacts && phone\)/, 'Expo share only includes contacts after server-authorized access')
assert.match(hiringContactCard, /accessibilityLabel="Hiring manager hidden"/, 'Expo labels the private hiring manager without exposing the value')
assert.match(hiringContactCard, /accessibilityLabel="Phone number hidden"/)
assert.match(hiringContactCard, /accessibilityLabel="Email address hidden"/)
assert.match(nativeApp, /blurredCompany:\{filter:'blur\(3px\)'\}/, 'Expo uses a visual blur style for confidential placeholders')
assert.match(jobDetail, /LockedValue label="Contact number"/)
assert.match(jobDetail, /LockedValue label="Manager email"/)
assert.match(savedScreen, /Saved jobs/)
assert.match(savedScreen, /savedJobIds\.has\(job\.id\)/, 'saved screen lists account bookmarks')
assert.match(accountHub, /title="Saved jobs"/, 'Expo account section links to a dedicated saved jobs screen')

console.log('saved vacancies: account bookmarks, dedicated saved jobs screens, card actions, and blurred contact placeholders passed')
