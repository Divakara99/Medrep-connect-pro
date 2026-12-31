import { useCallback, useEffect, useState } from 'react'
import { Badge, Button, Card, Select } from './ui'
import { listVacancySuggestions, reviewVacancySuggestion, type VacancySuggestion } from '../data/vacancySubmissions'

export function VacancySuggestionReview({ onPublished }: { onPublished: () => Promise<void> }) {
  const [rows, setRows] = useState<VacancySuggestion[]>([])
  const [status, setStatus] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const reload = useCallback(async () => {
    setLoading(true)
    try {
      setRows(await listVacancySuggestions(status))
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Suggestions could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [status])

  useEffect(() => {
    queueMicrotask(() => { void reload() })
  }, [reload])

  async function decide(row: VacancySuggestion, decision: 'approve' | 'reject') {
    setBusyId(row.id)
    setError(null)
    setNotice(null)
    try {
      const result = await reviewVacancySuggestion(row.id, decision)
      if (decision === 'approve') {
        setNotice(`Approved and published “${row.data.title}”.`)
        await onPublished()
      } else {
        setNotice(`Rejected the suggestion for “${row.data.title}”.`)
      }
      await reload()
      if (result.publishedVacancyId) setNotice(`Approved and published “${row.data.title}”.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The review could not be saved.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Card className="space-y-3 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Public vacancy suggestions</h3>
          <p className="text-xs text-slate-600">This queue is for older submissions created before immediate publishing. New public vacancies are live at once and can be edited or removed from Vacancies.</p>
        </div>
        <div className="flex items-center gap-2">
          <Select aria-label="Filter vacancy suggestions" className="w-auto text-xs" value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
            <option value="pending">Pending review</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="all">All submissions</option>
          </Select>
          <Button type="button" variant="secondary" className="px-3 py-1.5 text-xs" disabled={loading} onClick={() => { void reload() }}>Refresh</Button>
        </div>
      </div>
      {notice && <p role="status" className="rounded-lg bg-emerald-50 p-2 text-xs font-semibold text-emerald-800">{notice}</p>}
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs font-semibold text-rose-800">{error}</p>}
      {loading && rows.length === 0 ? <p className="text-xs text-slate-500">Loading suggestions…</p> : rows.length === 0 ? <p className="rounded-lg bg-slate-50 p-3 text-center text-xs text-slate-600">No {status === 'pending' ? 'pending ' : ''}suggestions.</p> : (
        <div className="space-y-2">
          {rows.map((row) => (
            <div key={row.id} className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-slate-900">{row.data.title}</div>
                  <div className="text-sm text-slate-700">{row.data.company} · {row.data.location}</div>
                </div>
                <Badge color={row.status === 'approved' ? 'green' : row.status === 'rejected' ? 'red' : 'amber'}>{row.status === 'pending' ? 'Pending' : row.status}</Badge>
              </div>
              <div className="mt-1 text-xs text-slate-600">{row.data.rolePosition || row.data.category} · {row.data.contact}</div>
              <div className="text-xs text-slate-600">Hiring: {row.data.manager || '—'} · {row.data.managerEmail || '—'}</div>
              <div className="text-[11px] text-slate-500">Submitted by {row.submittedEmail || 'signed-in user'} · {row.submittedAt ? new Date(row.submittedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : ''}</div>
              {row.reviewNote && <p className="mt-1 text-xs text-slate-600">Review note: {row.reviewNote}</p>}
              {row.status === 'pending' && <div className="mt-2 flex flex-wrap gap-2">
                <Button type="button" className="px-3 py-1.5 text-xs" disabled={busyId === row.id} onClick={() => { void decide(row, 'approve') }}>{busyId === row.id ? 'Reviewing…' : 'Approve & publish'}</Button>
                <Button type="button" variant="danger" className="px-3 py-1.5 text-xs" disabled={busyId === row.id} onClick={() => { void decide(row, 'reject') }}>Reject</Button>
              </div>}
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}
