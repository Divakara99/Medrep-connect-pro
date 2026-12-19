import { supabase } from './supabase'
import { isNativeApp, WEB_APP_ORIGIN } from './platform'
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
  // Capacitor serves bundled UI from https://localhost and Vite previews do
  // not run Netlify functions, so a relative API URL returns a local 404/HTML.
  // Native apps and dev previews call the production function; deployed web
  // builds stay same-origin and use the rewrite in netlify.toml.
  const endpoint = isNativeApp() || import.meta.env.DEV
    ? `${WEB_APP_ORIGIN}/api/parse-vacancy`
    : '/api/parse-vacancy'
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(session?.access_token ? { authorization: `Bearer ${session.access_token}` } : {}),
    },
    body: JSON.stringify(input),
  })
  const isJson = response.headers.get('content-type')?.toLowerCase().includes('application/json') ?? false
  let payload: { vacancies?: VacancyExtraction[]; engine?: string; error?: string } = {}
  if (isJson) {
    payload = await response.json().catch(() => ({})) as typeof payload
  } else {
    // A hosting 404 or SPA fallback is often HTML, not JSON. Keep the
    // text-only offline fallback, but never leak a confusing JSON parse error.
    await response.text()
    if (input.type === 'text' && (response.status === 404 || response.status === 405 || response.status === 502)) {
      const extracted = extractVacancyFields(normalizeVacancyEntryTableText(input.content))
      if (Object.keys(extracted).length) return { vacancies: [extracted], engine: 'offline' }
    }
    throw new Error(response.ok
      ? 'The vacancy extraction service returned an unexpected response. Please try again later.'
      : `Vacancy extraction is unavailable (HTTP ${response.status}). Please try again later.`)
  }
  if (response.ok) {
    if (Array.isArray(payload.vacancies) && payload.vacancies.length > 0) {
      return { vacancies: payload.vacancies, engine: payload.engine === 'ai' ? 'ai' : 'regex' }
    }
    throw new Error('No vacancy fields were detected. Check the source or enter the details manually.')
  }
  if (input.type === 'text' && (response.status === 404 || response.status === 405 || response.status === 502)) {
    const extracted = extractVacancyFields(normalizeVacancyEntryTableText(input.content))
    if (Object.keys(extracted).length) return { vacancies: [extracted], engine: 'offline' }
  }
  throw new Error(payload.error || 'Vacancy extraction is temporarily unavailable.')
}
