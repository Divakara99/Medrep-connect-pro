import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')
const [legacySql, categorySql, metaSql, data, config, csv, webForm, webAdminForm, app, expo, expoAdminForm, admin] = await Promise.all([
  read('supabase/vacancy_submissions.sql'),
  read('supabase/vacancy_category_structure.sql'),
  read('supabase/vacancy_category_meta_allowlist.sql'),
  read('src/data/vacancySubmissions.ts'),
  read('src/data/vacancyCategories.ts'),
  read('src/data/vacancyCsv.ts'),
  read('src/components/VacancySuggestionForm.tsx'),
  read('src/components/VacancyForm.tsx'),
  read('src/App.tsx'),
  read('expo-app/App.tsx'),
  read('expo-app/AdminPortal.native.tsx'),
  read('src/screens/AdminScreen.tsx'),
])

assert.match(legacySql, /CREATE TABLE IF NOT EXISTS public\.vacancy_submissions/)
assert.match(legacySql, /ENABLE ROW LEVEL SECURITY/)
assert.match(legacySql, /FUNCTION public\.admin_list_vacancy_submissions[\s\S]*?NOT public\.is_app_admin\(\)/)
assert.match(legacySql, /FUNCTION public\.admin_review_vacancy_submission[\s\S]*?NOT public\.is_app_admin\(\)/)

for (const column of ['category text', 'job_title text', 'experience text', 'qualification text', 'contact_name text', 'phone text', 'email text', 'meta jsonb', 'created_by uuid']) {
  assert.ok(categorySql.includes(column), `typed vacancy schema includes ${column}`)
}
assert.match(categorySql, /NEW\.cleaned_phone := public\.normalize_indian_phone\(phone_text\)/)
assert.match(categorySql, /v_duplicate_phone boolean/)
assert.match(categorySql, /cleaned_phone = v_cleaned_phone/)
assert.match(categorySql, /NEW\.created_by := coalesce\(NEW\.created_by, auth\.uid\(\)\)/)
assert.match(categorySql, /v_status := 'active'/)
assert.match(categorySql, /VALUES \(v_user,coalesce\(auth\.jwt\(\) ->> 'email',''\),v_data,'approved',now\(\),v_id\)/)
assert.match(categorySql, /RETURN jsonb_build_object\('id',v_id,'status','published'/)
assert.match(categorySql, /'meta', v_meta/)
assert.match(metaSql, /CREATE TRIGGER vacancies_sanitize_category_meta/)
assert.match(metaSql, /WHERE key = ANY\(allowed\)/)
assert.match(categorySql, /status='active',expires_at=now\(\)\+interval '21 days'/)
assert.match(categorySql, /AND v\.status='active' AND v\.expires_at>now\(\)/)
assert.match(categorySql, /v\.meta-'company_name'-'email'/)
assert.match(categorySql, /admin_post_vacancy_from_source\(current_submission\.data/)
assert.match(data, /submit_public_vacancy/)
assert.match(config, /export const VACANCY_CATEGORIES/)
assert.match(config, /'MR \/ Business Executive'/)
assert.match(config, /'Delivery \/ Logistics'/)
assert.match(config, /'Others \/ General'/)
const csvHeaders = csv.slice(csv.indexOf('VACANCY_CSV_HEADERS'), csv.indexOf('] as const'))
assert.ok(csvHeaders.indexOf("'Contact number'") < csvHeaders.indexOf("'Manager email'"), 'CSV template places email after contact number')
assert.ok(csvHeaders.indexOf("'Manager email'") < csvHeaders.indexOf("'Alternate contact'"), 'CSV template keeps email immediately after contact number')
assert.match(webForm, /Add More Details \(Optional\)/)
assert.match(webForm, /UNIVERSAL_REQUIRED\.map/)
assert.match(webForm, /config\.required\.map/)
assert.ok(webForm.indexOf('UNIVERSAL_OPTIONAL.map') > webForm.indexOf('UNIVERSAL_REQUIRED.map'), 'web public form shows email directly after the required phone fields')
assert.match(webForm, /category, \.\.\.fields/)
assert.ok(webAdminForm.indexOf('UNIVERSAL_OPTIONAL.map') > webAdminForm.indexOf('UNIVERSAL_REQUIRED.map'), 'web admin form shows email after the phone field')
assert.match(app, /Vacancy published and visible to job seekers/)
assert.match(expo, /UNIVERSAL_REQUIRED\.map/)
assert.ok(expo.indexOf('UNIVERSAL_OPTIONAL.map((field)=>renderField(field,false))') > expo.indexOf('UNIVERSAL_REQUIRED.map((field)=>renderField(field,true))'), 'Expo public form shows email after phone')
assert.match(expo, /Add More Details \(Optional\)/)
assert.ok(expoAdminForm.indexOf('UNIVERSAL_OPTIONAL.map((field) => renderVacancyField(field, false))') > expoAdminForm.indexOf('UNIVERSAL_REQUIRED.map((field) => renderVacancyField(field, true))'), 'Expo admin form shows email after phone')
assert.match(expo, /now live and visible to job seekers/)
assert.match(admin, /j\.postedBy/)
console.log('vacancy submissions: category validation, metadata allowlist, immediate publication, and admin review controls — passed')
