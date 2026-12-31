import { useCallback, useEffect, useState } from 'react'
import { Badge, Button, Card } from './ui'
import { deleteMyPostedVacancy, listMyPostedVacancies, type PostedVacancy } from '../data/myPostedVacancies'
import { VacancySuggestionForm } from './VacancySuggestionForm'

export function MyPostedVacancies({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [rows, setRows] = useState<PostedVacancy[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [editing, setEditing] = useState<PostedVacancy | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const reload = useCallback(async () => {
    setLoading(true)
    setError('')
    try { setRows(await listMyPostedVacancies()) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Your vacancies could not be loaded.') }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { void reload() }, [reload])

  async function remove(row: PostedVacancy) {
    const title = row.data.title ?? row.data.job_title ?? 'this vacancy'
    if (!window.confirm(`Remove “${title}” from published vacancies?`)) return
    setBusyId(row.id); setError(''); setNotice('')
    try {
      await deleteMyPostedVacancy(row.id)
      setRows((current) => current.filter((item) => item.id !== row.id))
      setNotice('Vacancy removed from the published list.')
      onChanged()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The vacancy could not be removed.') }
    finally { setBusyId(null) }
  }

  async function afterEdit() {
    setEditing(null)
    setNotice('Vacancy updated.')
    await reload()
    onChanged()
  }

  return <div className="mx-auto max-w-3xl space-y-3 px-4 pb-24 pt-4">
    <div className="flex items-center gap-2">
      <Button type="button" variant="secondary" className="px-3 py-2" onClick={onClose}>← Back</Button>
      <div><h1 className="text-lg font-extrabold text-slate-900">My posted vacancies</h1><p className="text-xs text-slate-600">Edit or remove vacancies posted from your account.</p></div>
      <Button type="button" variant="secondary" className="ml-auto px-3 py-2" disabled={loading} onClick={() => { void reload() }}>Refresh</Button>
    </div>
    {notice && <p role="status" className="rounded-lg bg-emerald-50 p-2 text-xs font-semibold text-emerald-800">{notice}</p>}
    {error && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs font-semibold text-rose-800">{error}</p>}
    {loading && rows.length === 0 ? <Card className="p-4 text-sm text-slate-600">Loading your vacancies…</Card> : rows.length === 0 ? <Card className="p-5 text-center"><div className="font-bold text-slate-900">No vacancies posted yet</div><p className="mt-1 text-xs text-slate-600">Vacancies you submit will appear here so you can manage them.</p></Card> : <div className="space-y-2">{rows.map((row) => {
      const title = row.data.title ?? row.data.job_title ?? 'Untitled vacancy'
      const company = typeof row.data.company === 'string' && row.data.company ? row.data.company : 'Company details'
      const location = typeof row.data.location === 'string' ? row.data.location : ''
      return <Card key={row.id} className="space-y-2 p-3">
        <div className="flex items-start justify-between gap-2"><div className="min-w-0"><h2 className="break-words text-sm font-extrabold text-slate-900">{title}</h2><p className="text-xs text-slate-600">{company}{location ? ` · ${location}` : ''}</p><p className="text-[11px] text-slate-500">{row.data.category} · {row.status}</p></div><Badge color={row.status === 'active' ? 'green' : 'amber'}>{row.status}</Badge></div>
        <div className="flex gap-2"><Button type="button" className="flex-1 px-3 py-2 text-xs" onClick={() => setEditing(row)}>Edit vacancy</Button><Button type="button" variant="danger" className="px-3 py-2 text-xs" disabled={busyId === row.id} onClick={() => { void remove(row) }}>{busyId === row.id ? 'Removing…' : 'Delete'}</Button></div>
      </Card>
    })}</div>}
    <VacancySuggestionForm key={editing?.id ?? 'no-edit'} editing={editing} open={Boolean(editing)} onClose={() => setEditing(null)} onSubmitted={() => { void afterEdit() }} />
  </div>
}
