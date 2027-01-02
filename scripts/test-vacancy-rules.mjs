import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  deleteReasonProblem,
  headquartersProblem,
  isWithinVacancyRestoreWindow,
  paymentMonthKey,
  VACANCY_RESTORE_WINDOW_MS,
  isPharmaSalesCategory,
  requiredHeadquartersProblem,
  normalizeIndianMobile,
  normalizeWhatsAppNumber,
  parseHeadquarters,
  serializeHeadquarters,
  paymentStatusLabel,
  paymentStatusTone,
  paymentTotals,
  paymentTypeLabel,
} from '../src/data/vacancyRules.ts'

/**
 * Pure vacancy and payments rules:
 *   - a delete reason must be 5 to 300 characters
 * *   - every payment gets one plain type label and one plain status label
 */

assert.match(deleteReasonProblem('') ?? '', /at least 5/)
assert.match(deleteReasonProblem('    ab  ') ?? '', /at least 5/)
assert.equal(deleteReasonProblem('Position filled'), null)
assert.match(deleteReasonProblem('x'.repeat(301)) ?? '', /under 300/)
assert.equal(isWithinVacancyRestoreWindow(1_000, 1_000 + VACANCY_RESTORE_WINDOW_MS - 1), true)
assert.equal(isWithinVacancyRestoreWindow(1_000, 1_000 + VACANCY_RESTORE_WINDOW_MS), false)
assert.equal(isWithinVacancyRestoreWindow(2_000, 1_999), false, 'a future deletion timestamp cannot be restored')
assert.equal(paymentMonthKey(Date.parse('2026-10-31T18:29:59Z')), '2026-10', 'month aggregation uses India time')
assert.equal(paymentMonthKey(Date.parse('2026-10-31T18:30:00Z')), '2026-11', 'the Indian calendar month boundary is respected')

assert.deepEqual(parseHeadquarters('Hyderabad HO'), ['Hyderabad HO'], 'existing single-string HQs remain supported')
assert.deepEqual(parseHeadquarters('Hyderabad HO\r\nBengaluru HQ'), ['Hyderabad HO', 'Bengaluru HQ'])
assert.equal(serializeHeadquarters([' Hyderabad HO ', '', ' Bengaluru HQ ']), 'Hyderabad HO\nBengaluru HQ')
assert.equal(headquartersProblem(['x'.repeat(119)]), null)
assert.match(headquartersProblem(['x'.repeat(120), 'y']) ?? '', /within 120 characters/)
assert.equal(isPharmaSalesCategory('MR'), true)
assert.equal(isPharmaSalesCategory('ABM'), true)
assert.equal(isPharmaSalesCategory('Finance'), false)
assert.match(requiredHeadquartersProblem('MR', ['']) ?? '', /at least one HQ/)
assert.match(requiredHeadquartersProblem('ABM', ['  ']) ?? '', /at least one HQ/)
assert.equal(requiredHeadquartersProblem('MR', ['Hyderabad HO']), null)
assert.equal(requiredHeadquartersProblem('Finance', ['']), null, 'HQ is not required for non-pharma roles')
assert.equal(normalizeIndianMobile('+91 90352 80940'), '9035280940')
assert.equal(normalizeIndianMobile('09066411078'), '9066411078')
assert.equal(normalizeIndianMobile('9066411078'), '9066411078')
assert.equal(normalizeWhatsAppNumber('9066411078'), '919066411078')
assert.equal(normalizeWhatsAppNumber('+91 90352 80940'), '919035280940')
assert.equal(normalizeWhatsAppNumber('invalid'), '')

assert.equal(paymentTypeLabel('Razorpay'), 'Online (Razorpay)')
assert.equal(paymentTypeLabel('UPI'), 'UPI transfer (bank check)')
assert.equal(paymentTypeLabel('Manual grant'), 'Free grant by admin')
assert.equal(paymentTypeLabel(undefined), 'Unknown type')

assert.equal(paymentStatusLabel({ status: 'success' }), 'Paid')
assert.equal(paymentStatusLabel({ status: 'pending' }), 'Pending')
assert.equal(paymentStatusLabel({ status: 'failed' }), 'Failed')
assert.equal(paymentStatusLabel({ status: 'rejected' }), 'Rejected')
assert.equal(paymentStatusLabel({ status: 'pending', manualReview: true, paymentMethod: 'UPI' }), 'Waiting bank check')
assert.equal(paymentStatusTone({ status: 'success' }), 'green')
assert.equal(paymentStatusTone({ status: 'failed' }), 'red')
assert.equal(paymentStatusTone({ status: 'pending', manualReview: true }), 'amber')

const totals = paymentTotals([
  { status: 'success', amount: 149 },
  { status: 'success', amount: 299 },
  { status: 'pending', amount: 99 },
  { status: 'failed', amount: 99 },
  { status: 'rejected', amount: 99 },
  { status: 'pending', amount: 499, manualReview: true },
])
assert.deepEqual(totals, { paidCount: 2, paidAmount: 448, pendingCount: 1, waitingBankCheck: 1, failedCount: 2 })

const [form, card, detail] = await Promise.all([
  readFile(new URL('../src/components/VacancyForm.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/components/JobCard.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/components/JobDetail.tsx', import.meta.url), 'utf8'),
])
assert.match(form, /admin-vacancy-category/, 'admin vacancy entry starts with the category selector')
assert.match(form, /UNIVERSAL_REQUIRED\.map/, 'universal required fields are shown for every category')
assert.match(form, /entryConfig\.required\.map/, 'only the selected category required fields render')
assert.match(form, /Add More Details \(Optional\)/, 'category optional fields are collapsible')
assert.match(form, /entryOptionalFields\.map/, 'only the selected category optional fields render')
assert.match(card, /const hqEntries = parseHeadquarters\(job\.hq\)/, 'the list card parses HQ entries for every category')
assert.match(card, /HQ: \{hqEntries\.join\(', '\)\}/, 'the list card labels all available HQ entries')
assert.match(detail, /isPharmaSalesCategory\(job\.category\)[\s\S]*hqItems\.map\(\(hq, index\) => \(\{[\s\S]*`HQ \$\{index \+ 1\}`/, 'multiple HQs receive individual HQ 1, HQ 2 labels in the detail view')
assert.match(detail, /isPharmaSalesCategory\(job\.category\)[\s\S]*label: 'Division'/, 'the detail view shows pharma-only division fields')
assert.match(detail, /\.filter\(\(field\) => field\.value\.trim\(\)\)/, 'empty optional detail fields are omitted instead of shown as dashes')

console.log('vacancy rules: dynamic category forms, non-empty details, delete reasons and payment totals passed')
