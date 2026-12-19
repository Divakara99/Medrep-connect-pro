import { supabase } from './supabase'
import { extractVacancyFields, normalizeVacancyEntryTableText } from './vacancyExtraction'
import type { VacancyExtraction } from './vacancyExtraction'

export type VacancyParseInput =
  | { type: 'text'; content: string }
  | { type: 'image'; imageBase64: string; mimeType: string }
  | { type: 'document'; fileBase64: string; fileName: string; mimeType: string }

export type VacancyParseResult = { vacancies: VacancyExtraction[]; engine: 'ai' | 'regex' | 'offline' }

export function fileToBase64(file: File): Promise<string> {
  return file.arrayBuffer().then((buffer) => {
    const bytes = new Uint8Array(buffer)
    let binary = ''
    const chunk = 0x8000
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
    }
    return btoa(binary)
  })
}

export async function parseVacancyInput(input: VacancyParseInput): Promise<VacancyParseResult> {
  const { data: { session } } = await supabase.auth.getSession()
  const response = await fetch('/api/parse-vacancy', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(session?.access_token ? { authorization: `Bearer ${session.access_token}` } : {}),
    },
    body: JSON.stringify(input),
  })
  if (response.ok) {
    const result = await response.json() as { vacancies?: VacancyExtraction[]; engine?: string }
    if (Array.isArray(result.vacancies) && result.vacancies.length > 0) {
      return { vacancies: result.vacancies, engine: result.engine === 'ai' ? 'ai' : 'regex' }
    }
    throw new Error('No vacancy fields were detected. Check the source or enter the details manually.')
  }
  if (input.type === 'text' && (response.status === 404 || response.status === 405 || response.status === 502)) {
    const extracted = extractVacancyFields(normalizeVacancyEntryTableText(input.content))
    if (Object.keys(extracted).length) return { vacancies: [extracted], engine: 'offline' }
  }
  const payload = await response.json().catch(() => ({})) as { error?: string }
  throw new Error(payload.error || 'Vacancy extraction is temporarily unavailable.')
}
