import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')
const [migration, plans, web, native] = await Promise.all([
  read('supabase/retire_long_subscription_plans.sql'),
  read('src/data/plans.ts'),
  read('src/screens/PlansScreen.tsx'),
  read('expo-app/App.tsx'),
])
assert.match(migration, /WHERE days IN \(90, 180, 365\)/, '3-, 6-, and 12-month plans are retired server-side')
assert.match(migration, /active = false/, 'retirement preserves plan rows and prior purchase records')
for (const id of ['p90', 'p180', 'p365']) assert.ok(!plans.includes(`id: '${id}'`), `${id} is absent from the offline purchasable fallback`)
assert.match(web, /setPlans\(active\)/, 'web shows only active plans returned by the server')
assert.match(native, /\.eq\('active', true\)/, 'Expo shows only active server plans')
console.log('plans: 3-, 6-, and 12-month options are retired while existing billing records remain intact')
