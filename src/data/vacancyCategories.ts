export type VacancyCategory =
  | 'MR / Business Executive'
  | 'ASM / ABM'
  | 'RSM / RM'
  | 'ZSM / NSM'
  | 'E-Commerce / Quick Commerce'
  | 'FMCG Sales (SO / TSI / DSR)'
  | 'Part-Time / Freelance'
  | 'Work From Home (WFH)'
  | 'Hospital / Institutional (KAM)'
  | 'Delivery / Logistics'
  | 'Other'
  | 'Others / General'

export type VacancyField = {
  key: string
  label: string
  kind?: 'text' | 'select' | 'textarea' | 'email' | 'tel' | 'multi'
  options?: readonly string[]
  placeholder?: string
}

const f = (key: string, label: string, kind: VacancyField['kind'] = 'text', options?: readonly string[], placeholder?: string): VacancyField => ({ key, label, kind, options, placeholder })

export const VACANCY_CATEGORIES: readonly VacancyCategory[] = [
  'MR / Business Executive', 'ASM / ABM', 'RSM / RM', 'ZSM / NSM',
  'E-Commerce / Quick Commerce', 'FMCG Sales (SO / TSI / DSR)', 'Part-Time / Freelance',
  'Work From Home (WFH)', 'Hospital / Institutional (KAM)', 'Delivery / Logistics', 'Other', 'Others / General',
]

export const UNIVERSAL_REQUIRED: readonly VacancyField[] = [
  f('job_title', 'Job title', 'text', undefined, 'e.g. Medical Representative'),
  f('experience', 'Experience', 'select', ['Fresher', '0–1 years', '1–3 years', '3–5 years', '5–10 years', '10+ years']),
  f('qualification', 'Qualification', 'text', undefined, 'e.g. B.Pharm / Any degree'),
  f('contact_name', 'Contact name', 'text', undefined, 'Hiring contact person'),
  f('phone', 'Phone', 'tel', undefined, '10-digit mobile number'),
]
export const UNIVERSAL_OPTIONAL: readonly VacancyField[] = [f('email', 'Email', 'email', undefined, 'name@company.com')]

const company = f('company_name', 'Company name')
const division = f('division', 'Division')
const hq = f('hq', 'HQ')
const city = f('city', 'City')
const state = f('state', 'State')
const salary = f('salary', 'Salary')
const desc = f('job_description', 'Job description', 'textarea', undefined, 'Responsibilities and role details')
const team = f('team_size_handled', 'Team size handled')
const age = f('age_limit', 'Age limit')
const notice = f('notice_period', 'Notice period')
const workMode = f('work_mode', 'Work mode', 'select', ['On-site', 'Hybrid', 'Remote'])

export const CATEGORY_FIELDS: Record<VacancyCategory, { required: readonly VacancyField[]; optional: readonly VacancyField[] }> = {
  'MR / Business Executive': { required: [company, division, hq, city, state], optional: [salary, f('two_wheeler_required', 'Two-wheeler required', 'select', ['Yes', 'No']), f('no_of_vacancies', 'Number of vacancies'), desc] },
  'ASM / ABM': { required: [company, division, hq, city, state, team], optional: [salary, age, notice, f('vehicle_required', 'Vehicle required', 'select', ['Yes', 'No']), desc] },
  'RSM / RM': { required: [company, division, f('regional_hq', 'Regional HQ'), city, f('states_zones_covered', 'States / zones covered'), f('prior_managerial_exp', 'Prior managerial experience'), team], optional: [salary, f('hospital_key_accounts', 'Hospital key accounts'), f('travel_percentage', 'Travel percentage'), age, notice, desc] },
  'ZSM / NSM': { required: [company, division, f('base_location', 'Base location'), f('zone_region', 'Zone / region'), f('experience_10_plus', '10+ years experience', 'select', ['Yes', 'No']), team], optional: [salary, f('industry_segment', 'Industry segment'), f('relocation_allowed', 'Relocation allowed', 'select', ['Yes', 'No']), f('email', 'Email', 'email', undefined, 'name@company.com'), desc] },
  'E-Commerce / Quick Commerce': { required: [f('platforms_handled', 'Platforms handled', 'multi', ['Amazon', 'Flipkart', 'Blinkit', 'Zepto', 'Instamart']), f('role_focus', 'Role focus'), city, state], optional: [salary, f('skills', 'Skills', 'multi', ['Ads / PPC', 'Catalog', 'Inventory']), workMode, age, f('email', 'Email', 'email', undefined, 'name@company.com'), desc] },
  'FMCG Sales (SO / TSI / DSR)': { required: [company, hq, city, state, f('channel_type', 'Channel type', 'select', ['GT', 'MT', 'HoReCa']), f('role_type', 'Role type', 'select', ['SO', 'TSI', 'DSR', 'ASM'])], optional: [salary, f('incentives_ta_da', 'Incentives / TA / DA'), f('two_wheeler_required', 'Two-wheeler required', 'select', ['Yes', 'No']), f('distributor_exp', 'Distributor experience'), f('no_of_vacancies', 'Number of vacancies'), desc] },
  'Part-Time / Freelance': { required: [f('working_hours_shift', 'Working hours / shift'), f('payout_structure', 'Payout structure', 'select', ['Hourly', 'Daily', 'Commission %']), f('location', 'Location (or Remote)')], optional: [company, f('fixed_stipend_commission', 'Fixed stipend / commission'), f('days_per_week', 'Days per week'), age, f('qualification', 'Qualification'), desc] },
  'Work From Home (WFH)': { required: [f('work_mode', 'Work mode', 'select', ['Remote', 'Hybrid']), f('languages_required', 'Languages required'), f('shift_timing', 'Shift timing'), f('equipment_required', 'Equipment required', 'multi', ['Laptop', 'Phone', 'Wi-Fi'])], optional: [company, salary, f('fixed_vs_variable', 'Fixed vs variable'), f('location_preference', 'Location preference'), f('email', 'Email', 'email', undefined, 'name@company.com'), desc] },
  'Hospital / Institutional (KAM)': { required: [company, division, f('hospital_type', 'Hospital type', 'select', ['Corporate', 'Nursing Home', 'Govt']), hq, city, state], optional: [salary, f('specialty_exposure', 'Specialty exposure', 'text', undefined, 'e.g. ICU, Oncology'), f('tender_contract_exp', 'Tender / contract experience'), desc] },
  'Delivery / Logistics': { required: [company, f('hub_station_name', 'Hub / station name'), f('pincode_zone', 'Pincode / zone'), f('shift_window', 'Shift window'), f('vehicle_type', 'Vehicle type', 'select', ['Bike', 'Cycle', 'EV']), f('driving_license_required', 'Driving license required', 'select', ['Yes', 'No']), f('pay_type', 'Pay type')], optional: [f('joining_bonus', 'Joining bonus'), f('fuel_allowance', 'Fuel allowance'), f('smartphone_required', 'Smartphone required', 'select', ['Yes', 'No']), f('kyc_docs_required', 'KYC documents required', 'multi', ['Aadhaar', 'PAN']), desc] },
  'Other': { required: [f('department_unit', 'Department / unit'), workMode, city, state], optional: [company, salary, f('employment_type', 'Employment type', 'select', ['Full-time', 'Contract', 'Intern']), f('working_days', 'Working days'), age, f('email', 'Email', 'email', undefined, 'name@company.com'), desc] },
  'Others / General': { required: [f('department_unit', 'Department / unit'), workMode, city, state], optional: [company, salary, f('employment_type', 'Employment type', 'select', ['Full-time', 'Contract', 'Intern']), f('working_days', 'Working days'), age, f('email', 'Email', 'email', undefined, 'name@company.com'), desc] },
}

export function allVacancyFields(category: VacancyCategory): VacancyField[] {
  const config = CATEGORY_FIELDS[category]
  return [...UNIVERSAL_REQUIRED, ...UNIVERSAL_OPTIONAL, ...config.required, ...config.optional]
}

export function isVacancyCategory(value: string): value is VacancyCategory {
  return (VACANCY_CATEGORIES as readonly string[]).includes(value)
}
