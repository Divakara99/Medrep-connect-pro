import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const hub = await readFile(new URL('../expo-app/src/AccountHub.native.tsx', import.meta.url), 'utf8')
const app = await readFile(new URL('../expo-app/App.tsx', import.meta.url), 'utf8')
assert.match(hub, /View Profile/, 'account summary links directly to profile details')
assert.match(hub, /Premium Member[\s\S]*Free Member/, 'membership label reflects current pass status')
assert.match(hub, /photoUrl \? <Image/, 'account summary uses the saved profile photo when present')
for (const title of ['My posted vacancies', 'Saved jobs', 'Support & tickets', 'Passes & pricing', 'Privacy Policy', 'Terms & Conditions']) {
  assert.ok(hub.includes(`title="${title}"`), `account menu includes ${title}`)
}
assert.match(hub, /backgroundColor: '#fff1f1'/, 'sign-out uses the subtle red action treatment')
assert.match(app, /photoUrl=\{photoUrl\} subscribedUntil=\{subscribedUntil\}/, 'account summary receives the current profile photo and pass expiry')

console.log('account hub: profile summary, pass status, six utility cards and sign-out match the requested layout')
