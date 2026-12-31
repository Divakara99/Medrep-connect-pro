import { useMemo, useState } from 'react'
import type { UnlockStage } from '../data/adConfig'
import { Badge, Button, Card, EmptyState, Select } from '../components/ui'
import { CreatorCredit } from '../components/CreatorCredit'
import { AboutPage } from './AboutPage'
import { JobCard } from '../components/JobCard'
import { CATEGORIES, cityOptions, filterJobs, hqOptions, jobStats, sortedJobs, type Job, type JobCategory } from '../data/jobs'
import type { User } from '../data/auth'
import { isSubscribed } from '../data/auth'
import { CREATOR } from '../data/creator'
import { JOB_TYPE_OPTIONS, matchesJobTypes, type JobTypeOption } from '../data/jobTypeFilter'

const EXP_OPTIONS = ['All', 'Fresher', '0–2 years', '2–5 years', '5+ years']

export function HomeScreen({
  user,
  jobs,
  savedJobIds,
  onToggleSaved,
  onOpenJob,
  onApply,
  onWatchUnlock,
  unlockingJobId,
  unlockStage,
}: {
  user: User
  jobs: Job[]
  savedJobIds: ReadonlySet<string>
  onToggleSaved: (job: Job) => void
  onOpenJob: (j: Job) => void
  onApply: (j: Job) => void
  onWatchUnlock?: (j: Job) => void
  unlockingJobId?: string | null
  unlockStage?: UnlockStage | null
}) {
  const [query, setQuery] = useState('')
  const [city, setCity] = useState('All')
  const [hq, setHq] = useState<string[]>([])
  const [category, setCategory] = useState<Exclude<JobCategory, 'All'>[]>([])
  const [experience, setExperience] = useState('All')
  const [jobTypes, setJobTypes] = useState<JobTypeOption[]>([])
  const [showFilters, setShowFilters] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const unlocked = isSubscribed(user)

  const stats = useMemo(() => jobStats(jobs), [jobs])
  const cities = useMemo(() => cityOptions(jobs), [jobs])
  const headquarters = useMemo(() => hqOptions(jobs), [jobs])

  const list = useMemo(() => {
    let filtered = filterJobs(jobs, {
      query,
      categories: category,
      city: city === 'All' ? '' : city,
      hqs: hq,
    })
    if (experience !== 'All') {
      filtered = filtered.filter((j) => {
        const e = (j.experience || '').toLowerCase()
        if (experience === 'Fresher') return e.includes('fresher') || e.includes('0')
        if (experience === '0–2 years') return /0|1|2/.test(e) && !e.includes('5')
        if (experience === '2–5 years') return /2|3|4|5/.test(e)
        if (experience === '5+ years') return /[5-9]|10/.test(e)
        return true
      })
    }
    filtered = filtered.filter((job) => matchesJobTypes(job, jobTypes))
    return sortedJobs(filtered)
  }, [jobs, query, category, experience, city, hq, jobTypes])

  function clearFilters() {
    setQuery(''); setCity('All'); setHq([]); setCategory([]); setExperience('All'); setJobTypes([])
  }

  const activeFilterCount =
    (category.length > 0 ? 1 : 0) +
    (experience !== 'All' ? 1 : 0) +
    (jobTypes.length > 0 ? 1 : 0) +
    (city !== 'All' ? 1 : 0) +
    (hq.length > 0 ? 1 : 0)

  const firstName = user.name.trim().split(' ')[0] || 'there'

  if (aboutOpen) return <AboutPage onClose={() => setAboutOpen(false)} />

  return (
    <div className="mx-auto max-w-3xl space-y-3 px-4 pb-8 pt-4">
      {/* Compact welcome banner: the greeting, one-line purpose and quick counts
          share a shallow card so the first few vacancies stay on screen. */}
      <section className="hero-mesh hairline relative overflow-hidden rounded-xl px-2.5 py-2 text-white shadow-[0_12px_24px_-22px_rgba(23,37,84,0.8)]">
        <div aria-hidden className="pointer-events-none absolute -right-12 -top-14 h-32 w-32 rounded-full border border-white/15" />
        <div className="relative flex min-w-0 items-center justify-between gap-1">
          <span className="min-w-0 truncate text-[9px] font-bold uppercase tracking-[0.08em] text-white/90">✦ India&apos;s pharma job network</span>
          <CreatorCredit variant="dark" size="sm" compact />
        </div>
        <div className="relative mt-0.5 flex min-w-0 items-baseline gap-1">
          <h1 className="shrink-0 text-[15px] font-extrabold leading-tight">
            Hi <span className="rounded-lg bg-amber-300 px-1.5 py-0.5 text-slate-900">{firstName}</span> 👋
          </h1>
          <p className="min-w-0 truncate text-[10px] leading-tight text-white/80">MR &amp; ABM first · genuine openings across India</p>
        </div>
        <div className="relative mt-1.5 flex items-center gap-1 text-[9px] font-semibold text-white/90">
          {[
            { value: stats.total, label: 'live jobs' },
            { value: stats.mr, label: 'MR roles' },
            { value: stats.pinned, label: 'pinned' },
          ].map((item, index) => (
            <div key={item.label} className="rounded-md bg-white/10 px-1.5 py-0.5 ring-1 ring-white/15">
              <span className="font-extrabold">{item.value}</span> <span className="text-white/75">{item.label}</span>
              {index < 2 && <span className="sr-only"> · </span>}
            </div>
          ))}
        </div>
      </section>

      {/* Search + filters live in one floating sheet. */}
      <div className="rounded-2xl border border-slate-300 bg-white/95 p-1.5 shadow-[0_10px_24px_-20px_rgba(15,23,42,0.55)]">
        <div className="flex items-center gap-1.5">
          <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.2-3.2" />
            </svg>
          </span>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search role, company, city…"
            aria-label="Search vacancies"
            className="min-w-0 flex-1 bg-transparent px-1 py-1.5 text-sm font-medium text-slate-900 outline-none placeholder:text-slate-400"
          />
          <Button
            variant={showFilters || activeFilterCount > 0 ? 'primary' : 'secondary'}
            className="shrink-0 rounded-xl px-2.5 py-2 text-sm"
            aria-expanded={showFilters}
            onClick={() => setShowFilters((v) => !v)}
          >
            <svg
              aria-hidden
              viewBox="0 0 24 24"
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4 5h16l-6.4 7.5V19l-3.2 1.6v-8.1L4 5Z" />
            </svg>
            <span className="hidden sm:inline">Filters</span>
            {activeFilterCount > 0 && (
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-white px-1 text-[11px] font-extrabold text-brand-700">
                {activeFilterCount}
              </span>
            )}
          </Button>
        </div>

        {showFilters && (
          <div className="mt-2 space-y-3 border-t border-slate-100 px-1 pb-1 pt-3 animate-fade-in">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Select aria-label="Filter by city" value={city} onChange={(e) => setCity(e.target.value)}>
                <option value="All">City: All</option>
                {cities.map((c) => <option key={c} value={c}>City: {c}</option>)}
              </Select>
              <fieldset className="rounded-xl border border-slate-200 p-2.5">
                <legend className="px-1 text-xs font-bold text-slate-700">HQ / Headquarter</legend>
                {headquarters.length ? <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{headquarters.map((item) => {
                  const checked = hq.includes(item)
                  return <label key={item} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200">
                    <input type="checkbox" checked={checked} onChange={() => setHq((current) => checked ? current.filter((hqItem) => hqItem !== item) : [...current, item])} aria-label={`Filter HQ ${item}`} className="h-4 w-4 accent-brand-700" />
                    {item}
                  </label>
                })}</div> : <p className="text-xs text-slate-500">HQ choices appear once vacancies include HQ details.</p>}
              </fieldset>
              <fieldset className="rounded-xl border border-slate-200 p-2.5">
                <legend className="px-1 text-xs font-bold text-slate-700">Category</legend>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{CATEGORIES.filter((item): item is Exclude<JobCategory, 'All'> => item !== 'All').map((item) => {
                  const checked = category.includes(item)
                  return <label key={item} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200">
                    <input type="checkbox" checked={checked} onChange={() => setCategory((current) => checked ? current.filter((value) => value !== item) : [...current, item])} aria-label={`Filter category ${item}`} className="h-4 w-4 accent-brand-700" />
                    {item}
                  </label>
                })}</div>
              </fieldset>
              <Select aria-label="Filter by experience" value={experience} onChange={(e) => setExperience(e.target.value)}>
                {EXP_OPTIONS.map((e) => <option key={e} value={e}>Exp: {e}</option>)}
              </Select>
            </div>
            <fieldset className="rounded-xl border border-slate-200 p-2.5">
              <legend className="px-1 text-xs font-bold text-slate-700">Job type</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {JOB_TYPE_OPTIONS.map((type) => {
                  const checked = jobTypes.includes(type)
                  return <label key={type} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200">
                    <input type="checkbox" checked={checked} onChange={() => setJobTypes((current) => checked ? current.filter((item) => item !== type) : [...current, type])} aria-label={`Filter job type ${type}`} className="h-4 w-4 accent-brand-700" />
                    {type}
                  </label>
                })}
              </div>
            </fieldset>
            {cities.length === 0 && headquarters.length === 0 && (
              <p className="px-1 text-xs font-semibold text-slate-500">
                City and HQ choices appear once vacancies are published.
              </p>
            )}
            <div className="flex justify-end">
              <Button variant="ghost" className="px-3 py-1.5 text-sm" onClick={clearFilters}>Clear all</Button>
            </div>
          </div>
        )}
      </div>

      {/* Category chips */}
      <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 pb-0.5">
        {CATEGORIES.map((c) => {
          const active = c === 'All' ? category.length === 0 : category.includes(c as Exclude<JobCategory, 'All'>)
          return (
            <button
              key={c}
              onClick={() => setCategory((current) => c === 'All' ? [] : current.includes(c as Exclude<JobCategory, 'All'>) ? current.filter((item) => item !== c) : [...current, c as Exclude<JobCategory, 'All'>])}
              aria-pressed={active}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold transition ${
                active
                  ? 'bg-gradient-to-b from-brand-500 to-brand-700 text-white shadow-[0_10px_22px_-14px_rgba(29,78,216,0.95)] ring-1 ring-brand-700/30'
                  : 'bg-white/90 text-slate-700 ring-1 ring-slate-200 hover:bg-white hover:ring-slate-300'
              }`}
            >
              {c === 'MR' && <span aria-hidden>💊 </span>}
              {c === 'ABM' && <span aria-hidden>🎯 </span>}
              {c === 'All' && <span aria-hidden>🌐 </span>}
              {c}
            </button>
          )
        })}
      </div>

      <div className="flex items-end justify-between gap-2">
        <div>
          <h2 className="text-lg font-extrabold leading-tight tracking-tight text-slate-900">
            {category.length === 0 ? 'Apply to these jobs' : `${category.join(', ')} openings`}
          </h2>
          <p className="mt-0.5 text-xs font-medium italic text-slate-500">
            {category.length === 0 ? `Top ${list.length} job${list.length === 1 ? '' : 's'} that match your profile` : 'Newest first'}
          </p>
        </div>
        <Badge color="brand">{list.length} roles</Badge>
      </div>

      <div className="space-y-4">
        {list.length === 0 ? (
          <Card className="p-6">
            <EmptyState
              icon="🗂"
              title={jobs.length === 0 ? 'No vacancies published yet' : 'Nothing matches these filters'}
              subtitle={jobs.length === 0 ? 'New openings are posted every week — check back soon.' : 'Try a wider city, HQ, category or experience.'}
            />
            <div className="flex justify-center">
              <Button variant="secondary" onClick={clearFilters}>Clear filters</Button>
            </div>
          </Card>
        ) : (
          list.map((j) => (
            <JobCard
              key={j.id}
              job={j}
              unlocked={unlocked}
              saved={savedJobIds.has(j.id)}
              onToggleSaved={onToggleSaved}
              onClick={() => onOpenJob(j)}
              onApply={onApply}
              onWatchUnlock={onWatchUnlock}
              unlockStage={unlockingJobId === j.id ? unlockStage : null}
            />
          ))
        )}
      </div>

      {/* Compact founder credit — keep the feed focused on vacancies. */}
      <footer className="pt-0.5">
        <div className="flex items-center justify-between gap-2 rounded-xl bg-white/80 px-3 py-2 ring-1 ring-slate-200/80">
          <div className="min-w-0 leading-tight">
            <div className="truncate text-xs font-extrabold text-slate-800">App by Mr. {CREATOR.name}</div>
            <div className="truncate text-[10px] font-medium text-slate-500">{CREATOR.role}</div>
          </div>
          <button
            type="button"
            onClick={() => setAboutOpen(true)}
            className="shrink-0 rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-bold text-brand-700"
          >
            About
          </button>
        </div>
        <p className="mt-1.5 text-center text-[10px] leading-tight text-slate-500">MedRep Connect Pro · {CREATOR.tagline}</p>
      </footer>
    </div>
  )
}
