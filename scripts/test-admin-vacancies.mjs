import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { duplicateRemovalIds, groupDuplicateVacancies } from '../src/data/vacancyDuplicateGroups.ts'
import { parseCsv, VACANCY_CSV_HEADERS } from '../src/data/vacancyCsv.ts'
import { generateVacancyDescriptionDraft, findConfidentialContact } from '../src/data/jobDescription.ts'

/**
 * Admin vacancy list: one back step, one deleted row, no auto-created columns,
 * and duplicates that are previewed before anything is removed.
 */

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')
const mobileAdmin = await read('expo-app/AdminPortal.native.tsx')
const expoApp = await read('expo-app/App.tsx')
const vacancyCategories = await read('src/data/vacancyCategories.ts')
const mobileAdminFunction = await read('supabase/functions/admin-mobile-console/index.ts')
assert.match(mobileAdmin, /const nav = <Modal visible=\{menuOpen\}/, 'native admin sections are presented in a drawer menu')
assert.match(mobileAdmin, /accessibilityLabel="Open administrator menu"/, 'the hamburger header button opens the section menu')
assert.doesNotMatch(mobileAdmin, /<ScrollView horizontal style=\{\{ flexGrow: 0, flexShrink: 0, height: 48 \}\}/, 'the old sliding horizontal admin navigation is removed')
assert.match(mobileAdmin, /flexBasis: '47%'[\s\S]*minHeight: 76/, 'mobile overview statistic cards remain compact and tappable')
assert.match(mobileAdmin, /statCard\('Open tickets',[\s\S]*'Tickets'\)/, 'live overview statistics navigate to their management section')
assert.match(mobileAdmin, /Download Excel/, 'admin can export visible user details to an Excel workbook')
assert.match(mobileAdmin, /function buildUsersWorkbook[\s\S]*zipSync/, 'the export is a real zipped Excel workbook rather than a CSV renamed as XLSX')
assert.match(mobileAdmin, /setSelectedTicket\(ticket\)/, 'support tickets open their query and reply details')
assert.match(mobileAdmin, /setSelectedVacancy\(item\)/, 'vacancy cards open detail view')
assert.match(mobileAdmin, /setSelectedUser\(user\)/, 'user cards open compact user detail view')
assert.match(mobileAdmin, /'Settings'[\s\S]*'Profile'/, 'admin navigation includes Settings and Profile')
assert.match(mobileAdmin, /function userExperienceDetails[\s\S]*companyName', 'company_name', 'company', 'employer'/, 'user work-history fields accept common profile storage shapes')
assert.match(vacancyCategories, /\| 'Other'/, 'vacancy category choices include the clearly named Other option')
assert.match(expoApp, /if \(isAdministratorSession\(data\.session\)\) setAdminPortal\(true\)/, 'a persisted admin session restores directly into the admin portal after app relaunch')
assert.match(expoApp, /isAdministratorSession\(nextSession\) && !skipAdminAutoRoute\.current/, 'admin session refreshes keep the app routed to the admin portal')
assert.match(expoApp, /skipAdminAutoRoute\.current = authMode === 'signin'/, 'job-seeker credential submission cannot auto-route from its auth event')
assert.match(expoApp, /if \(logoTapCount\.current > 5\)/, 'admin entry requires six deliberate logo taps')
assert.match(expoApp, /await supabase\.auth\.signOut\(\{ scope: 'local' \}\)[\s\S]*throw new Error\('Invalid email or password\.'\)/, 'admin credentials entered on the job-seeker form get a generic invalid-login message')
assert.match(mobileAdmin, /getReadableError\(cause, 'Admin dashboard could not be refreshed\.'/, 'mobile admin surfaces server-provided Edge Function error details')
assert.match(mobileAdminFunction, /function requireAdmin[\s\S]*admin_mfa_required[\s\S]*signedAal2/, 'admin console data is gated by admin role and configured MFA')
assert.match(mobileAdminFunction, /action !== 'overview' && action !== 'users'/, 'the admin service accepts only explicit dashboard actions')

const generatedDescription = generateVacancyDescriptionDraft({
  title: 'Territory Sales Executive', rolePosition: 'Key Account Manager', category: 'Field',
  location: 'Bengaluru', hq: 'Bengaluru HQ\nMysuru HQ', experience: '1-3 years',
  qualification: 'B.Pharm', salary: '₹4 LPA', vacancyCount: '2 openings',
})
assert.match(generatedDescription, /Key Account Manager/)
assert.match(generatedDescription, /Bengaluru HQ, Mysuru HQ/)
assert.match(generatedDescription, /Qualification: B\.Pharm/)
assert.equal(findConfidentialContact(generatedDescription), null, 'the generated public draft includes no contact details')

// ---------------------------------------------------------------- duplicates
const base = {
  title: 'Medical Representative',
  company: 'Meyer Organics Pvt Ltd',
  location: 'Bengaluru',
  category: 'MR',
  contact: '9052053050',
  manager: 'Dharaneesh B',
  hq: 'BENGALURU',
  description: 'Field sales\nDoctor calls',
  pinned: false,
  postedAt: 1_000,
}

const rows = [
  { ...base, id: 'a', postedAt: 3_000 },
  { ...base, id: 'b', postedAt: 1_000 },
  { ...base, id: 'c', postedAt: 2_000, title: '  medical   representative ' },
  // A genuinely different opening: same role and company, different city.
  { ...base, id: 'd', location: 'Hyderabad' },
]

const groups = groupDuplicateVacancies(rows)
assert.equal(groups.length, 1, 'only the three identical posts form a group')
assert.deepEqual(groups[0].remove.map((job) => job.id).sort(), ['a', 'c'], 'the oldest post is kept, the rest are removed')
assert.equal(groups[0].keep.id, 'b')
assert.deepEqual(duplicateRemovalIds(groups).sort(), ['a', 'c'])

// A pinned copy wins over the oldest, so pinning protects a listing.
const pinned = groupDuplicateVacancies([
  { ...base, id: 'old', postedAt: 1_000 },
  { ...base, id: 'pinned', postedAt: 5_000, pinned: true },
])
assert.equal(pinned[0].keep.id, 'pinned')
assert.deepEqual(pinned[0].remove.map((job) => job.id), ['old'])

// No duplicates -> nothing to preview and nothing to delete.
assert.deepEqual(groupDuplicateVacancies([{ ...base, id: 'a' }]), [])
assert.deepEqual(groupDuplicateVacancies([]), [])

// ------------------------------------------------------------- CSV batches
assert.deepEqual(VACANCY_CSV_HEADERS.slice(4, 7), ['Contact number', 'Manager email', 'Alternate contact'], 'email follows the contact number in template columns')
const csvRows = parseCsv('Title,Company,Category,Contact number,Manager email,Alternate contact,City,HQ / Area,Job description\r\nMR,Acme,MR,9876543210,hr@acme.com,9123456780,Hyderabad,Hyderabad HO,"Doctors, clinics and stockists"\r\n')
const rolePositionRows = parseCsv('Title,Company,Role/Position,Contact number,City\nMR,Acme,MR,9876543210,Hyderabad\n')
assert.equal(rolePositionRows[0].rolePosition, 'MR', 'Role/Position is the visible CSV label')
const customPositionRows = parseCsv('Title,Company,Role/Position,Contact number,City\nArea Sales Lead,Acme,Key Account Manager,9876543210,Hyderabad\n')
assert.equal(customPositionRows[0].rolePosition, 'Key Account Manager', 'CSV Role/Position preserves a manually entered value')
const completeCsvValues = ['Territory Sales Executive', 'Acme Pharma', 'Key Account Manager', 'Asha Nair', '9876543210', 'asha@example.com', '9123456780', '', 'Bengaluru', 'Bengaluru HQ', 'Pharma', '₹4 LPA', '1-3 years', 'B.Pharm', 'Below 30 years', '2', 'Promote products']
const completeCsv = parseCsv(`${VACANCY_CSV_HEADERS.join(',')}\n${completeCsvValues.map((value) => `"${value.replaceAll('"', '""')}"`).join(',')}\n`)[0]
assert.deepEqual(
  [completeCsv.title, completeCsv.company, completeCsv.rolePosition, completeCsv.manager, completeCsv.contact, completeCsv.managerEmail, completeCsv.alternateContact, completeCsv.additionalContacts, completeCsv.city, completeCsv.hq, completeCsv.division, completeCsv.salary, completeCsv.experience, completeCsv.qualification, completeCsv.ageLimit, completeCsv.vacancyCount, completeCsv.description],
  completeCsvValues,
  'every CSV template column is mapped to the intended field in header order',
)
assert.equal(csvRows.length, 1, 'one vacancy is parsed per CSV data row')
assert.equal(csvRows[0].contact, '9876543210')
assert.equal(csvRows[0].alternateContact, '9123456780')
assert.equal(csvRows[0].managerEmail, 'hr@acme.com')
assert.equal(csvRows[0].description, 'Doctors, clinics and stockists', 'quoted commas inside cell data are preserved')
assert.throws(() => parseCsv('Title,Company\nA,B'), /Missing required columns/, 'the batch importer refuses incomplete templates')
assert.throws(() => parseCsv('Title,Company\nA,B'), /Role\/Position/, 'CSV validation uses the user-facing Role/Position label')

// ------------------------------------------------------------ one row delete
const jobs = await read('src/data/jobs.ts')
const deleteJob = jobs.slice(jobs.indexOf('export async function deleteJob'))
const deleteBody = deleteJob.slice(0, deleteJob.indexOf('\n}\n') + 3)

assert.match(deleteBody, /\.eq\('id', id\)/, 'the delete is scoped to the clicked primary key')
assert.doesNotMatch(deleteBody, /\.single\(\)/, 'a delete must not rely on single(), which throws whenever nothing matched')
assert.match(deleteBody, /\.select\('id'\)/, 'the delete asks the database which row changed')
assert.match(deleteBody, /changed !== 1/, 'exactly one changed row is required before the list is updated')
assert.match(deleteBody, /const previous = jobs\.find/, 'only a vacancy the admin can see can be deleted')
assert.match(deleteBody, /\.\.\.previous/, 'the tombstone keeps the rest of the row instead of blanking it')
assert.match(deleteBody, /jobs = jobs\.filter\(\(job\) => job\.id !== id\)/, 'only that one row leaves the local list')

// ------------------------------------------------------------------- undo
const restoreStart = jobs.indexOf('export async function restoreJob')
assert.ok(restoreStart > 0, 'a delete can be undone from the database')
const restoreBody = jobs.slice(restoreStart, jobs.indexOf('\n}', restoreStart) + 2)
assert.match(restoreBody, /supabase\.rpc\('restore_vacancy', \{ p_id: id \}\)/, 'restore uses the server-checked RPC')
assert.doesNotMatch(restoreBody, /\.from\('vacancies'\)\.update/, 'the client cannot bypass the server restore deadline')
assert.match(restoreBody, /if \(error\) throw new Error/, 'server-side restore failures are shown to the admin')
assert.match(jobs, /export async function loadDeletedVacancies/, 'the bin can be listed')

// ------------------------------------------------------------- back navigation
const admin = await read('src/screens/AdminScreen.tsx')
const app = await read('src/App.tsx')
const auth = await read('src/data/auth.ts')
assert.match(admin, /onClick=\{\(\) => \{\s*setAdminMenuOpen\(false\)\s*onExit\(\)\s*\}\}/, 'the admin-menu logout button reaches the app exit handler')
assert.match(app, /function onLogout\(\) \{[\s\S]*?setView\(portalLoginView\)[\s\S]*?void doLogout\(\)\.catch/, 'logout returns to the correct portal immediately and handles sign-out failure')
assert.match(auth, /supabase\.auth\.signOut\(\{ scope: 'local' \}\)/, 'logout clears this device without waiting on a global sign-out request')
const dashboardStart = admin.indexOf('function DashboardTab(')
const dashboardEnd = admin.indexOf('function SupabaseSyncStatus()', dashboardStart)
const dashboard = admin.slice(dashboardStart, dashboardEnd)
const recentPayments = dashboard.slice(dashboard.indexOf('Recent payments'))
assert.doesNotMatch(dashboard, /Current Heavy|layoutMode|setLayoutMode/, 'the expanded layout toggle is removed')
assert.match(dashboard, /grid grid-cols-2 gap-2\.5/, 'compact metrics use the tight two-column mobile grid')
assert.match(dashboard, /compactLabel="ACTIVE SUBS"/, 'long metric labels are shortened in compact mode')
assert.match(recentPayments, /space-y-1\.5/, 'recent payments use a compact stack of single-line boxes')
assert.match(recentPayments, /className="flex min-w-0 items-center gap-2 rounded-lg border/, 'each recent transaction is a one-line box')
assert.match(recentPayments, /All payments →/, 'the recent-payments panel has a compact all-payments button')
assert.match(recentPayments, /onClick=\{\(\) => onNavigate\('payments'\)\}[\s\S]*Open →/, 'each payment box has a compact action button')
assert.doesNotMatch(recentPayments, /<table/, 'recent payments do not overflow as a table on phones')
assert.match(admin, /const stepBack = useCallback\(\(\) => \{/, 'the admin panel has one back step')
assert.match(admin, /if \(tab !== 'dashboard'\) \{\s*setTab\('dashboard'\)/, 'back from a section returns to the dashboard')
assert.match(admin, /useBackHandler\(true, stepBack\)/, 'the phone back button follows the same steps')
assert.match(admin, /\{tab !== 'dashboard' && \(\s*<button[\s\S]*?onClick=\{stepBack\}[\s\S]*?aria-label="Back to previous page"/, 'the visible back button is hidden on the dashboard and shown on other admin pages')
assert.match(admin, /useBackHandler\(true, stepBack\)/, 'the phone back button remains available on every admin page')
assert.ok(admin.includes('setTabHistory((history) => [...history, tab])'), 'admin navigation remembers the previous page')
assert.match(admin, /const previous = tabHistory\[tabHistory\.length - 1\][\s\S]*setTabHistory\(\(history\) => history\.slice\(0, -1\)\)/, 'the back button returns through page history')
assert.doesNotMatch(admin, /<div className="min-h-\[100dvh\] bg-slate-50" key=\{version\}>/, 'data refreshes must not remount and reset the entire admin interface')
assert.match(admin, /<Wordmark size="text-sm" \/>/, 'the compact admin header retains the app name')
assert.match(admin, /<BulkVacancyUpload onComplete=\{onBulkComplete\} \/>/, 'the vacancies page offers batch CSV upload')
assert.match(admin, /<div className="relative min-w-\[12rem\] flex-1">[\s\S]*?<svg aria-hidden="true"[\s\S]*?<Input[\s\S]*?aria-label="Search vacancies"/, 'the vacancy search icon stays inside its search field')
const bulkUpload = await read('src/components/BulkVacancyUpload.tsx')
const bulkTemplate = await read('public/templates/vacancy-bulk-template.csv')
assert.match(bulkUpload, /await addJob\(draft\)/, 'one batch submission posts each validated vacancy')
assert.match(bulkUpload, /await checkVacancyDuplicates\(duplicateFields\(row\.draft\)\)/, 'batch posts pass the existing duplicate review first')
assert.match(bulkUpload, /one number per phone column/, 'phone columns accept one number each')
assert.match(bulkUpload, /at least one HQ is required for every category/, 'batch upload requires HQ values for all categories')
assert.match(bulkUpload, /const rolePosition = row\.rolePosition\.trim\(\) \|\| category/, 'batch import supports current and legacy Role/Position columns')
assert.match(bulkUpload, /findConfidentialContact\(rolePosition\)/, 'custom CSV Role/Position rejects contact details')
assert.match(bulkUpload, /rolePosition: validCategory \? undefined : rolePosition/, 'custom CSV roles persist apart from the internal filter group')
const vacancyForm = await read('src/components/VacancyForm.tsx')
assert.match(vacancyForm, /<option value="__manual_role_position__">Other<\/option>/, 'the form offers the Other category and manual Role/Position option')
assert.match(vacancyForm, /rolePosition: manualRolePosition \? customRolePosition\.trim\(\) : undefined/, 'the form saves the manually entered Role/Position')
assert.match(vacancyForm, /✨ Generate draft/, 'the form can draft a description from its vacancy details')
assert.match(vacancyForm, /no external AI service is called/, 'description drafting does not leak data to an unconfigured AI service')
assert.ok((vacancyForm.match(/<summary[^>]*>Read more<\/summary>/g) ?? []).length >= 2, 'paste-review help and extra-field help remain collapsible under Read more')
assert.match(vacancyForm, /<details[^>]*>[\s\S]*?<summary[^>]*>Vacancy upload guidance<\/summary>[\s\S]*?Paste vacancy notice text or upload a completed CSV, then review suggested values/,
  'multi-line vacancy upload guidance stays collapsed until requested')
assert.deepEqual(bulkTemplate.trim().split(','), VACANCY_CSV_HEADERS, 'the downloadable CSV template has distinct contact and email columns')
const paymentsStart = admin.indexOf('function PaymentsTab(')
const paymentsEnd = admin.indexOf('\nfunction ', paymentsStart + 1)
const paymentsTab = admin.slice(paymentsStart, paymentsEnd)
const paymentData = await read('src/data/payments.ts')
assert.ok(paymentsStart >= 0 && paymentsEnd > paymentsStart, 'the payments page is available for layout checks')
assert.doesNotMatch(paymentsTab, /<table|overflow-x-auto/, 'all payments no longer uses a wide table')
assert.match(paymentsTab, /type="month"[\s\S]*?aria-label="Filter payments by month"/, 'admin payments can be filtered by calendar month')
assert.match(paymentsTab, /const periodPayments = monthFilter === 'all'/, 'payment totals and lists use the chosen month')
assert.match(paymentData, /\.range\(offset, offset \+ pageSize - 1\)/, 'monthly revenue loads every payment page instead of silently stopping at 200 rows')
assert.match(admin, /REVENUE THIS MONTH/, 'the dashboard revenue card is monthly')
assert.match(paymentsTab, /space-y-1\.5[\s\S]*?shown\.map\(\(payment\)/, 'all payments uses a compact stack of transaction boxes')
assert.match(paymentsTab, /className="flex min-w-0 items-center gap-1\.5 rounded-lg border/, 'each all-payments transaction is a single-line box')
assert.match(paymentsTab, /aria-label=\{`Payment details for \$\{customer\}`\}/, 'payment details remain available in each row')
assert.match(paymentsTab, /setDecision\(\{ payment, approve: false \}\)[\s\S]*setDecision\(\{ payment, approve: true \}\)/, 'manual payments retain reject and verify actions')

// The list itself is server-backed, so an emptied cache cannot look like a
// deleted catalogue.
assert.match(admin, /const \[jobs, setJobs\] = useState<Job\[\]>\(\(\) => sortedJobs\(getJobs\(\)\)\)/, 'the tab keeps its own list')
assert.match(admin, /void loadAdminJobs\(\)/, 'the tab re-reads the catalogue when it opens')
assert.match(admin, /async function reload\(\): Promise<Job\[\]> \{\s*const list = sortedJobs\(await loadAdminJobs\(\)\)/, 'every change re-reads the catalogue from the server')
assert.match(admin, /await deleteJob\(target\.id, reason\)/, 'the single delete still targets one primary key')

// One delete = one vacancy, and the admin is told exactly what happened.
assert.match(admin, /This deletes this one vacancy only\. The other \{Math\.max\(jobs\.length - 1, 0\)\} vacancies stay published\./)
assert.match(admin, /Deleted 1 vacancy — “\$\{target\.title\}”\. \$\{after \?\? Math\.max\(before - 1, 0\)\} vacancies remain\./, 'the banner reports exactly how many vacancies remain')
assert.match(admin, /after < before - 1/, 'a drop of more than one row is called out instead of hidden')
assert.match(admin, /Deleted vacancies/, 'the warning points at the deletion log')

// Duplicates: preview + confirmation, one row at a time.
assert.match(admin, /Remove duplicates \(\{duplicateIds\.length\}\)/, 'the list offers a duplicate clean-up')
assert.match(admin, /Nothing is removed until you press the button below\./, 'the duplicate sheet is a preview, not a silent sweep')
assert.match(admin, /text-\[10px\] font-bold uppercase tracking-wider text-emerald-700">Keep</, 'the preview names the copy that is kept')
assert.match(admin, /for \(const id of ids\) \{\s*await deleteJob\(id, duplicateReason\)/, 'duplicates are deleted one row at a time')
assert.match(admin, /deleteReasonProblem\(duplicateReason\)/, 'duplicate removal carries the same audited reason')

// ------------------------------------------------------- pasted text is opt-in
const form = await read('src/components/VacancyForm.tsx')
const csvDownloadAsset = await read('public/templates/medrep_vacancy_template.csv')
const textDownloadAsset = await read('public/templates/medrep_vacancy_template.txt')
assert.ok(csvDownloadAsset.startsWith('job_title,company_name,role,'), 'the downloadable CSV asset is present with its header row')
assert.ok(textDownloadAsset.trim().length > 0, 'the downloadable text template asset is present')
assert.doesNotMatch(form, /vacancy-template\.(?:jpg|docx)|Download JPG reference|Download editable Word template/,
  'JPG and Word upload templates are no longer offered')
assert.doesNotMatch(form, /templates\/medrep_vacancy_template\.csv/,
  'the CSV download is not duplicated in the parent upload panel')
assert.equal((form.match(/Download text template/g) ?? []).length, 1,
  'the text template download appears once in the text-paste panel')
assert.equal((bulkUpload.match(/Download CSV template/g) ?? []).length, 1,
  'the CSV template download appears once in the bulk CSV panel')
assert.doesNotMatch(bulkUpload, /medrep_vacancy_template\.txt/,
  'the text template is not duplicated in the CSV panel')
assert.match(bulkUpload, /<details[^>]*>[\s\S]*?<summary[^>]*>CSV posting instructions<\/summary>[\s\S]*?Fill one vacancy per CSV row/,
  'multi-line CSV posting instructions are collapsed')
assert.match(bulkUpload, /<details[^>]*>[\s\S]*?<summary[^>]*>CSV rules and file limit<\/summary>[\s\S]*?Keep Contact number,[\s\S]*?Maximum \{MAX_ROWS\}/,
  'multi-line CSV format guidance and limits are collapsed')
assert.match(form, /Paste vacancy notice text or upload a completed CSV/,
  'the import panel explains the remaining supported input methods')
assert.match(form, /normalizeVacancyEntryTableText\(sourceText\.trim\(\)\)/, 'pasted Word tables are normalized from Data/Entry columns before extraction')
assert.doesNotMatch(form, /applyExtractedFields\((?:extracted|fields)\)(?!\s*\))/, 'reading text must not fill the form by itself')
assert.match(form, /setReview\(\{ fields: extracted, picked, extras \}\)/, 'the reader only lists what it found, with any extra details')
assert.match(form, /for \(const \{ key \} of found\) picked\[key\] = !draftValue\(key\)\.trim\(\)/, 'fields the admin already typed start unticked')
assert.match(form, /function applyReviewedFields\(\)/, 'only ticked values are written')
assert.match(form, /const next = current\.length > 0 \? \[\.\.\.current\] : \[''\]/, 'HQ text never adds a new HQ box')
assert.match(form, /if \(!next\[0\]\.trim\(\) && hqText\) next\[0\] = hqText/, 'HQ text fills the first box only')
assert.doesNotMatch(form, /if \(fields\.hq\?\.trim\(\)\) \{\s*const entries = parseHeadquarters/, 'the old HQ box-spawning path is gone')

// The panel offers Undo twice: in the banner right after a delete, and per row
// in the Deleted list.
assert.match(admin, /label: '↩ Undo', run: \(\) => undoDelete\(target\)/, 'the delete banner carries an Undo action')
assert.match(admin, /Deleted vacancies \(\{deleted\.length\}\)/, 'the Vacancies tab lists what was deleted')
assert.match(admin, /\{undoBusyId === item\.id \? 'Restoring…' : '↩ Restore'\}/, 'each deleted vacancy has its own Restore')
assert.match(admin, /const restoredTitle = await restoreJob\(target\.id\)/, 'Undo restores through the database helper')
assert.match(admin, /action\?: \{ label: string; run: \(\) => void \}/, 'the notice can carry one action')

// ------------------------------------------------- the list reads as a table
assert.match(admin, />\s*Vacancy\s*<\/span>\s*<span>City<\/span>\s*<span>Role\/Position<\/span>\s*<span>Posted<\/span>/, 'the vacancy list has user-facing Role/Position column headings')
assert.match(admin, /sm:grid-cols-\[minmax\(0,2\.2fr\)_minmax\(0,1fr\)_minmax\(0,1fr\)_minmax\(0,0\.8fr\)_auto\]/, 'each row uses the same column tracks as the heading')
assert.match(admin, /function postedOn\(ms: number\): string/, 'the Posted column has one shared date format')
assert.doesNotMatch(admin, /w-10 h-10 rounded-lg bg-brand-100/, 'the stacked avatar card is gone')

console.log('admin vacancies: single compact dashboard and page-history back buttons, payment boxes, one-row delete/undo, opt-in text review, duplicate preview, and supported text/CSV imports — passed')
