import { createClient } from '@supabase/supabase-js'
import mammoth from 'mammoth'
import { extractVacancyFields, normalizeVacancyEntryTableText } from '../../src/data/vacancyExtraction.ts'

type ParseRequest =
  | { type: 'text'; content: string }
  | { type: 'image'; imageBase64: string; mimeType: string }
  | { type: 'document'; fileBase64: string; fileName: string; mimeType: string }

type Vacancy = Record<string, string | string[]>

class UpstreamExtractionError extends Error {}

const MAX_BODY_BYTES = 12 * 1024 * 1024
const FIELDS = [
  'title', 'company', 'division', 'category', 'rolePosition', 'location', 'hq',
  'vacancyCount', 'experience', 'ageLimit', 'qualification', 'salary', 'manager',
  'managerDesignation', 'contact', 'managerAltPhone', 'managerEmail', 'additionalContacts', 'description',
] as const

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      // The bundled Capacitor app calls the Netlify function cross-origin.
      // It uses a bearer token, not cookies, so wildcard CORS is appropriate.
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization,content-type',
      'access-control-allow-methods': 'POST,OPTIONS',
    },
  })
}

async function throwProviderError(response: Response, provider: string): Promise<never> {
  const payload = await response.json().catch(() => ({})) as { error?: { message?: string } }
  const detail = typeof payload.error?.message === 'string'
    ? payload.error.message.replace(/AIza[\w-]{20,}/g, '[redacted]').slice(0, 240)
    : ''
  throw new UpstreamExtractionError(`${provider} extraction failed (${response.status})${detail ? `: ${detail}` : '.'}`)
}

function decodeBase64(value: string): Buffer {
  const raw = value.replace(/^data:[^,]*,/, '').replace(/\s/g, '')
  if (!raw || raw.length > MAX_BODY_BYTES * 1.4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(raw)) {
    throw new Error('File is empty or too large. Keep each file under 8 MB.')
  }
  return Buffer.from(raw, 'base64')
}

function normalizePhones(raw: unknown): string[] {
  if (typeof raw !== 'string') return []
  const parts = raw.split(/[,;|/\n]+/).map((value) => value.trim()).filter(Boolean)
  const numbers = parts.map((part) => {
    const digits = part.replace(/\D/g, '')
    if (digits.length === 14 && digits.startsWith('0091')) return digits.slice(-10)
    if (digits.length === 12 && digits.startsWith('91')) return digits.slice(-10)
    if (digits.length === 11 && digits.startsWith('0')) return digits.slice(-10)
    return digits.length === 10 ? digits : ''
  }).filter((value) => /^[6-9]\d{9}$/.test(value))
  return [...new Set(numbers)]
}

function normalizeVacancy(input: unknown): Vacancy {
  const source = input && typeof input === 'object' && !Array.isArray(input)
    ? input as Record<string, unknown>
    : {}
  const value: Vacancy = {}
  for (const field of FIELDS) {
    const raw = source[field]
    if (typeof raw === 'string' && raw.trim()) value[field] = raw.trim().slice(0, field === 'description' ? 4000 : 300)
  }
  const phoneSource = [source.contact, source.managerAltPhone, source.contact_phone, source.phone]
    .filter((item): item is string => typeof item === 'string').join(',')
  const phones = normalizePhones(phoneSource)
  if (phones[0]) value.contact = phones[0]
  else delete value.contact
  if (phones[1]) value.managerAltPhone = phones[1]
  else if (!source.managerAltPhone) delete value.managerAltPhone
  if (phones.length > 2 && !value.additionalContacts) value.additionalContacts = phones.slice(2).map((phone, index) => `Hiring contact ${index + 3} | | ${phone}`).join('; ')
  if (phones.length) value.phones = phones
  return value
}

function splitText(text: string): string[] {
  const normalized = normalizeVacancyEntryTableText(text).replace(/\r\n?/g, '\n').trim()
  const pieces = normalized.split(/(?=^\s*(?:VACANCY\s*(?:#|NO\.?\s*)?\d+|JOB\s+OPENING\s*#?\d+|-{3,})\s*$)/gim)
    .map((part) => part.trim()).filter(Boolean)
  return (pieces.length ? pieces : [normalized]).slice(0, 20)
}

function regexExtract(text: string): Vacancy[] {
  return splitText(text).map((piece) => normalizeVacancy(extractVacancyFields(piece)))
    .filter((item) => Object.keys(item).some((key) => key !== 'phones'))
}

function parseModelJson(text: string): unknown[] {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  const parsed = JSON.parse(cleaned) as unknown
  if (Array.isArray(parsed)) return parsed
  if (parsed && typeof parsed === 'object') {
    const value = parsed as Record<string, unknown>
    if (Array.isArray(value.vacancies)) return value.vacancies
    return [value]
  }
  throw new Error('AI returned an unsupported extraction format.')
}

function prompt(text: string): string {
  return `Extract one or more Indian pharmaceutical vacancies from this content. Return only valid JSON: {"vacancies":[{...}]}. Use exactly these optional string keys: ${FIELDS.join(', ')}. Never invent missing values. Put role/position (MR, ABM, etc.) in category or rolePosition; job title in title; city in location; HQ/territories in hq; contact person in manager; contact job title in managerDesignation; phones in contact and managerAltPhone, keeping each distinct number. Put any further named hiring contacts in additionalContacts as Name | Designation | Phone | Email, separated by semicolons; email and designation may be blank. Keep salary, experience, ageLimit, qualification, vacancyCount and description as written. Content follows:\n${text}`
}

async function parseWithGemini(apiKey: string, text: string, image?: { mimeType: string; data: string }, jsonMode = true): Promise<Vacancy[]> {
  const parts: Record<string, unknown>[] = [{ text: prompt(text || 'Read the attached vacancy flyer.') }]
  if (image) parts.push({ inline_data: { mime_type: image.mimeType, data: image.data } })
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash'
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts }], generationConfig: jsonMode
      ? { responseMimeType: 'application/json', temperature: 0.1 }
      : { temperature: 0.1 } }),
  })
  if (response.status === 400 && jsonMode) {
    // Some provider/model configurations reject constrained JSON mode even
    // though the prompt still requests JSON. Retry once without that option.
    return parseWithGemini(apiKey, text, image, false)
  }
  if (!response.ok) await throwProviderError(response, 'Gemini')
  const result = await response.json() as { candidates?: { content?: { parts?: { text?: string }[] } }[] }
  const output = result.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('') ?? ''
  return parseModelJson(output).map(normalizeVacancy).filter((item) => Object.keys(item).length > 0).slice(0, 20)
}

async function parseWithOpenAI(apiKey: string, text: string, image?: { mimeType: string; data: string }): Promise<Vacancy[]> {
  const userContent: Record<string, unknown>[] = [{ type: 'text', text: prompt(text || 'Read the attached vacancy flyer.') }]
  if (image) userContent.push({ type: 'image_url', image_url: { url: `data:${image.mimeType};base64,${image.data}`, detail: 'high' } })
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST', headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: process.env.OPENAI_MODEL || 'gpt-4o-mini', temperature: 0, response_format: { type: 'json_object' }, messages: [
      { role: 'system', content: 'Extract vacancy fields faithfully. Return JSON with a vacancies array. Never invent values.' },
      { role: 'user', content: userContent },
    ] }),
  })
  if (!response.ok) await throwProviderError(response, 'OpenAI')
  const result = await response.json() as { choices?: { message?: { content?: string } }[] }
  return parseModelJson(result.choices?.[0]?.message?.content ?? '').map(normalizeVacancy).filter((item) => Object.keys(item).length > 0).slice(0, 20)
}

async function extractDocument(buffer: Buffer, fileName: string, mimeType: string): Promise<string> {
  const ext = fileName.toLowerCase().split('.').pop() ?? ''
  if (ext === 'txt' || mimeType === 'text/plain') return buffer.toString('utf8').slice(0, 100_000)
  if (ext === 'docx' || mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    const result = await mammoth.extractRawText({ buffer })
    return result.value.slice(0, 100_000)
  }
  if (ext === 'pdf' || mimeType === 'application/pdf') {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true, disableFontFace: true }).promise
    const pages: string[] = []
    for (let page = 1; page <= Math.min(doc.numPages, 40); page += 1) {
      const content = await (await doc.getPage(page)).getTextContent()
      pages.push(content.items.map((item: { str?: string }) => item.str ?? '').join(' '))
    }
    return pages.join('\n').slice(0, 100_000)
  }
  throw new Error('Supported documents are DOCX, PDF, and TXT.')
}

async function authorize(request: Request): Promise<boolean> {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY
  if (!token || !url || !key) return false
  const client = createClient(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } })
  const { data: { user }, error } = await client.auth.getUser(token)
  if (error || !user) return false
  const [{ data: admin }, { data: employee }] = await Promise.all([
    client.rpc('is_app_admin'), client.rpc('is_vacancy_editor'),
  ])
  return admin === true || employee === true
}

export default async function handler(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'POST,OPTIONS' } })
  if (request.method !== 'POST') return json({ error: 'Use POST to parse a vacancy.' }, 405)
  try {
    const raw = await request.text()
    if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) return json({ error: 'Request is too large. Keep each file under 8 MB.' }, 413)
    if (!await authorize(request)) return json({ error: 'Sign in with an administrator or vacancy-team account to extract vacancies.' }, 401)
    const input = JSON.parse(raw) as ParseRequest
    let text = ''
    let image: { mimeType: string; data: string } | undefined
    if (input.type === 'text') {
      if (typeof input.content !== 'string' || !input.content.trim()) return json({ error: 'Paste vacancy text first.' }, 400)
      text = input.content.slice(0, 100_000)
    } else if (input.type === 'image') {
      if (!['image/jpeg', 'image/png'].includes(input.mimeType)) return json({ error: 'Upload a JPG or PNG flyer.' }, 400)
      const buffer = decodeBase64(input.imageBase64)
      if (buffer.length > 8 * 1024 * 1024) return json({ error: 'Keep each image under 8 MB.' }, 413)
      image = { mimeType: input.mimeType, data: buffer.toString('base64') }
    } else if (input.type === 'document') {
      const buffer = decodeBase64(input.fileBase64)
      if (buffer.length > 8 * 1024 * 1024) return json({ error: 'Keep each document under 8 MB.' }, 413)
      text = await extractDocument(buffer, input.fileName, input.mimeType)
      if (!text.trim()) return json({ error: 'No selectable text was found. Scanned PDF files need image extraction with an AI key.' }, 422)
    } else return json({ error: 'Choose text, image, or document input.' }, 400)

    const geminiKey = process.env.GEMINI_API_KEY
    const openAiKey = process.env.OPENAI_API_KEY
    let vacancies: Vacancy[]
    let engine: 'ai' | 'regex'
    if (geminiKey) {
      try {
        vacancies = await parseWithGemini(geminiKey, text, image)
      } catch (cause) {
        if (!openAiKey) throw cause
        vacancies = await parseWithOpenAI(openAiKey, text, image)
      }
      engine = 'ai'
    } else if (openAiKey) { vacancies = await parseWithOpenAI(openAiKey, text, image); engine = 'ai' }
    else if (image) return json({ error: 'Image extraction needs GEMINI_API_KEY or OPENAI_API_KEY on the server. Text and text-based documents work without an AI key.' }, 503)
    else { vacancies = regexExtract(text); engine = 'regex' }

    return json({ ok: true, engine, sourceType: input.type === 'text' ? 'whatsapp_text' : input.type === 'image' ? 'flyer_image' : 'document_upload', vacancies })
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : 'Vacancy extraction failed.'
    return json({ error: message.slice(0, 300) }, cause instanceof UpstreamExtractionError ? 502 : 400)
  }
}
