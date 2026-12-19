import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')
const [sql, contactSql, emailOptionalSql, data, userForm, account, app, review, admin] = await Promise.all([
  read('supabase/vacancy_submissions.sql'),
  read('supabase/vacancy_submission_contact_fields.sql'),
  read('supabase/vacancy_submission_email_optional.sql'),
  read('src/data/vacancySubmissions.ts'),
  read('src/components/VacancySuggestionForm.tsx'),
  read('src/screens/AccountScreen.tsx'),
  read('src/App.tsx'),
  read('src/components/VacancySuggestionReview.tsx'),
  read('src/screens/AdminScreen.tsx'),
])

assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.vacancy_submissions/)
assert.match(sql, /ENABLE ROW LEVEL SECURITY/)
assert.match(sql, /REVOKE ALL ON TABLE public\.vacancy_submissions FROM PUBLIC, anon, authenticated/)
assert.match(sql, /FUNCTION public\.submit_vacancy_for_review[\s\S]*?auth\.uid\(\) IS NULL/)
assert.match(sql, /five vacancies waiting for review/)
assert.match(sql, /FUNCTION public\.admin_list_vacancy_submissions[\s\S]*?NOT public\.is_app_admin\(\)/)
assert.match(sql, /FUNCTION public\.admin_review_vacancy_submission[\s\S]*?NOT public\.is_app_admin\(\)/)
assert.match(sql, /employee_post_vacancy_from_source\(current_submission\.data,'manual',21\)/)
assert.match(sql, /current_submission\.status <> 'pending'/)
assert.match(data, /submit_vacancy_for_review/)
assert.match(data, /admin_list_vacancy_submissions/)
assert.match(data, /admin_review_vacancy_submission/)
assert.match(contactSql, /length\(v_manager\) NOT BETWEEN 2 AND 120/)
assert.match(contactSql, /v_email !~/)
assert.match(emailOptionalSql, /v_email <> '' AND v_email !~/)
assert.match(userForm, /Hiring contact email \(optional\)/)
assert.match(userForm, /Submit for admin approval/)
assert.match(userForm, /title, company, hiring name, and city/)
assert.match(userForm, /Hiring name/)
assert.match(userForm, /Hiring contact email/)
assert.match(userForm, /Hiring contact mobile/)
assert.match(userForm, /rolePosition: manualRole \? role : undefined/)
assert.match(app, /Post New Vacancy/)
assert.doesNotMatch(account, /Suggest vacancy/)
assert.match(review, /Hiring: \{row\.data\.manager/)
assert.match(review, /Approve & publish/)
assert.match(review, /Reject/)
assert.match(admin, /<VacancySuggestionReview onPublished=/)
console.log('vacancy submissions: isolated RLS submissions, authenticated submit validation, admin-only review and publish-on-approval flow — passed')
