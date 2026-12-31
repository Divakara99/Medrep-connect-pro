import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')
const [sql, webService, expoService, account, webList, nativeList, nativeHub] = await Promise.all([
  read('supabase/my_posted_vacancies.sql'),
  read('src/data/myPostedVacancies.ts'),
  read('expo-app/src/myPostedVacancies.ts'),
  read('src/screens/AccountScreen.tsx'),
  read('src/components/MyPostedVacancies.tsx'),
  read('expo-app/src/MyPostedVacancies.native.tsx'),
  read('expo-app/src/AccountHub.native.tsx'),
])
assert.match(sql, /WHERE v\.created_by = auth\.uid\(\)/, 'list only returns vacancies owned by the signed-in user')
assert.match(sql, /WHERE id = p_id AND created_by = v_user FOR UPDATE/, 'edits lock and check the owner row')
assert.match(sql, /FROM public\.vacancies WHERE id = p_id AND created_by = v_user FOR UPDATE/, 'deletes lock and check the owner row')
assert.match(sql, /REVOKE ALL ON FUNCTION public\.edit_my_posted_vacancy\(text, jsonb\) FROM PUBLIC, anon/)
assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.delete_my_posted_vacancy\(text\) TO authenticated/)
for (const source of [webService, expoService]) {
  assert.match(source, /list_my_posted_vacancies/)
  assert.match(source, /edit_my_posted_vacancy/)
  assert.match(source, /delete_my_posted_vacancy/)
}
assert.match(account, /My posted vacancies/)
assert.match(webList, /Edit vacancy/)
assert.match(webList, /Delete/)
assert.match(nativeHub, /My posted vacancies/)
assert.match(nativeList, /Edit vacancy/)
assert.match(nativeList, /Delete/)
console.log('my posted vacancies: account entry, owner-scoped list/edit/delete RPCs, and web/Expo management UIs passed')
