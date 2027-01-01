import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')
const [helper, web, native] = await Promise.all([
  read('src/data/jobTypeFilter.ts'),
  read('src/screens/HomeScreen.tsx'),
  read('expo-app/App.tsx'),
])
for (const type of ['Full-time', 'Part-time', 'Contract', 'Internship']) assert.ok(helper.includes(`'${type}'`), `job type option ${type} exists`)
assert.match(helper, /selected\.length === 0 \|\| selected\.includes/, 'multiple selected job types use OR matching')
assert.match(web, /type="checkbox" checked=\{checked\}/, 'web job type choices are checkboxes')
assert.match(native, /accessibilityRole="checkbox" accessibilityState=\{\{ checked \}\}/, 'Expo job type choices are accessible checkboxes')
assert.match(native, /value\.jobType\.filter\(/, 'Expo toggles each type independently')
assert.match(web, /aria-label=\{`Filter HQ \$\{item\}`\}/, 'web HQ choices are checkboxes')
assert.match(web, /aria-label=\{`Filter category \$\{item\}`\}/, 'web category choices are checkboxes')
assert.match(native, /value\.hq\.includes\(/, 'Expo HQ choices are independently selectable')
assert.match(native, /split\(\/\\r\?\\n\//, 'Expo derives separate HQ checkbox values from multiline HQ entries')
assert.match(native, /value\.category\.includes\(/, 'Expo category choices are independently selectable')
assert.match(native, /function FilterAccordion\(/, 'Expo filter sections use a reusable collapsible heading component')
for (const title of ['Category', 'Location', 'HQ / Headquarter', 'Experience level', 'Job type']) assert.ok(native.includes(`title="${title}"`), `Expo ${title} section is collapsible`)
assert.match(native, /accessibilityState=\{\{ expanded \}\}/, 'collapsible filter sections expose their expanded state accessibly')
assert.match(native, /category: false, location: false, hq: false, experience: false, jobType: false/, 'Category and all other Expo filter sections can start collapsed')
assert.ok(!/Job type · select any/.test(web + native), 'job-type filter no longer includes the select-any prompt')
console.log('job filters: multi-select HQ, category, and job-type checkbox controls on web and Expo passed')
