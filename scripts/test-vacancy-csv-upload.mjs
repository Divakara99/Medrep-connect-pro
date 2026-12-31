import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const [jobs, bulk] = await Promise.all([
  readFile(new URL('../src/data/jobs.ts', import.meta.url), 'utf8'),
  readFile(new URL('../src/components/BulkVacancyUpload.tsx', import.meta.url), 'utf8'),
])

assert.match(jobs, /const code = error\.code \? ` \[\$\{error\.code\}\]` : ''/)
assert.match(jobs, /const detail = error\.message\.trim\(\)\.slice\(0, 220\)/)
assert.match(jobs, /Vacancy could not be saved\$\{code\}\$\{detail \? `: \$\{detail\}`/)
assert.match(bulk, /CSV row \$\{row\.rowNumber\} failed: \$\{reason\}/)
assert.match(bulk, /await addJob\(draft\)/, 'admin CSV rows use the same vacancy save path as manual posts')
assert.doesNotMatch(bulk, /teamBulkPostVacancies|mode === 'team'/, 'CSV upload has only the administrator posting path')

console.log('bulk CSV posting: row failures retain safe Supabase diagnostics — passed')
