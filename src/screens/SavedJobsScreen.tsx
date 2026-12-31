import { Button, Card, EmptyState } from '../components/ui'
import { JobCard } from '../components/JobCard'
import type { User } from '../data/auth'
import { isSubscribed } from '../data/auth'
import type { Job } from '../data/jobs'

export function SavedJobsScreen({ user, jobs, savedJobIds, onToggleSaved, onOpenJob, onClose }: {
  user: User
  jobs: Job[]
  savedJobIds: ReadonlySet<string>
  onToggleSaved: (job: Job) => void
  onOpenJob: (job: Job) => void
  onClose: () => void
}) {
  const saved = jobs.filter((job) => savedJobIds.has(job.id))
  return <div className="mx-auto max-w-3xl space-y-3 px-4 pb-24 pt-4">
    <div className="flex items-center gap-2"><Button type="button" variant="secondary" className="px-3 py-2" onClick={onClose}>← Back</Button><div><h1 className="text-lg font-extrabold text-slate-900">Saved jobs</h1><p className="text-xs text-slate-600">Vacancies saved to your account</p></div><span className="ml-auto rounded-full bg-brand-50 px-2.5 py-1 text-xs font-bold text-brand-800">{saved.length}</span></div>
    {saved.length === 0 ? <Card className="p-5"><EmptyState icon="🔖" title="No saved jobs yet" subtitle="Tap the bookmark on a vacancy to keep it here."/><div className="flex justify-center"><Button variant="secondary" onClick={onClose}>Browse jobs</Button></div></Card> : <div className="space-y-3">{saved.map((job) => <JobCard key={job.id} job={job} unlocked={isSubscribed(user)} saved onToggleSaved={onToggleSaved} onClick={() => onOpenJob(job)} />)}</div>}
  </div>
}
