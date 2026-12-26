import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { parseCsv } from '../src/data/vacancyCsv.ts'

const migration = await readFile(new URL('../supabase/vacancy_hiring_contacts.sql', import.meta.url), 'utf8')
const jobs = await readFile(new URL('../src/data/jobs.ts', import.meta.url), 'utf8')
const form = await readFile(new URL('../src/components/VacancyForm.tsx', import.meta.url), 'utf8')
const detail = await readFile(new URL('../src/components/JobDetail.tsx', import.meta.url), 'utf8')
const parser = await readFile(new URL('../netlify/functions/parse-vacancy.ts', import.meta.url), 'utf8')
const csvTemplate = await readFile(new URL('../public/templates/vacancy-bulk-template.csv', import.meta.url), 'utf8')

assert.match(jobs, /managerAltPhone\?: string[\s\S]*?managerEmail\?: string[\s\S]*?hiringContacts\?: HiringContact\[\]/, 'legacy fields remain and the additional contact collection is optional')
assert.match(form, /\+ Add contact/, 'admins and team users can add named contact rows')
assert.match(detail, /phoneOptions\.map/, 'each unlocked hiring number gets its own WhatsApp action')
assert.match(detail, /emailOptions\.map/, 'each supplied hiring email gets its own email action')
assert.match(migration, /WHEN can_view_private OR EXISTS[\s\S]*?'hiringContacts'/, 'the array is returned only inside the existing subscriber/per-job private contact branch')
assert.match(migration, /normalize_hiring_contacts\(p_fields -> 'hiringContacts'\)/, 'team and approved suggestion paths normalize private contacts server-side')
assert.match(migration, /employee_bulk_post_vacancies/, 'CSV team posting supports the same new field')
assert.match(parser, /additionalContacts/, 'text extraction can carry additional named contacts')
assert.match(csvTemplate.split('\n')[0], /additional_contacts/, 'downloadable CSV template has the additional contacts column')

const csv = parseCsv('Title,Company,Role/Position,Contact number,City,additional_contacts\nMR,Acme,MR,9876543210,Bengaluru,"Ravi | HR | 9123456780 | ravi@example.test; Maya | Recruiter | 9987654321 | "\n')
assert.equal(csv[0].additionalContacts.trim(), 'Ravi | HR | 9123456780 | ravi@example.test; Maya | Recruiter | 9987654321 |')

const sqlStart = migration.indexOf('CREATE OR REPLACE FUNCTION public.normalize_hiring_contacts')
const sqlEnd = migration.indexOf('$$;', sqlStart) + 3
assert.ok(sqlStart >= 0 && sqlEnd > sqlStart, 'the migration contains the server-side contact normalizer')
const db = new PGlite()
try {
  await db.exec(migration.slice(sqlStart, sqlEnd))
  const { rows: [normalized] } = await db.query(`SELECT public.normalize_hiring_contacts(
    '[{"name":" Ravi ","designation":"HR","phone":"+91 91234 56780","email":"ravi@example.test"},{"name":"Maya","phone":"9987654321"}]'::jsonb
  ) AS contacts`)
  assert.deepEqual(normalized.contacts, [
    { name: 'Ravi', designation: 'HR', phone: '9123456780', email: 'ravi@example.test' },
    { name: 'Maya', phone: '9987654321' },
  ])
  await assert.rejects(
    db.query(`SELECT public.normalize_hiring_contacts('[{"name":"No number","phone":"123"}]'::jsonb)`),
    /valid Indian mobile number/,
  )
  const tooMany = JSON.stringify(Array.from({ length: 11 }, (_, i) => ({ name: `Contact ${i}`, phone: '9876543210' })))
  await assert.rejects(db.query('SELECT public.normalize_hiring_contacts($1::jsonb)', [tooMany]), /no more than 10/)
} finally {
  await db.close()
}

console.log('vacancy hiring contacts: backward compatibility, private projection, CSV/text/team/suggestion paths, validation and per-contact apply actions passed')
