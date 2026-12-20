import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const [client, handler, deployConfig, vacancyForm, bulkUpload] = await Promise.all([
  readFile(new URL('../src/data/vacancyParse.ts', import.meta.url), 'utf8'),
  readFile(new URL('../netlify/functions/parse-vacancy.ts', import.meta.url), 'utf8'),
  readFile(new URL('../netlify.toml', import.meta.url), 'utf8'),
  readFile(new URL('../src/components/VacancyForm.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/components/BulkVacancyUpload.tsx', import.meta.url), 'utf8'),
])

assert.match(client, /isNativeApp\(\)\s*\|\|\s*import\.meta\.env\.DEV\s*\?\s*`\$\{WEB_APP_ORIGIN\}\/api\/parse-vacancy`\s*:\s*'\/api\/parse-vacancy'/,
  'native and dev-preview requests use the production API while deployed web requests remain same-origin')
assert.match(vacancyForm, /parseVacancyInput\(\{ type: 'text'/,
  'pasted text extraction uses the shared API client')
assert.match(vacancyForm, /\['text', 'Paste WhatsApp Text'\].*\['csv', 'Bulk CSV'\]/s,
  'the vacancy import panel keeps only text and CSV options')
assert.doesNotMatch(vacancyForm, /Upload Image|Upload Document|Choose vacancy flyer images|Choose vacancy documents/,
  'the unsupported image and document upload options are removed')
assert.match(bulkUpload, /parseCsv\(await file\.text\(\)\)/,
  'bulk CSV templates use their independent in-browser parser')
assert.match(client, /response\.headers\.get\('content-type'\)[\s\S]*?includes\('application\/json'\)/,
  'response bodies are only parsed as JSON when their content type is JSON')
assert.match(client, /returned an unexpected response[\s\S]*?HTTP \$\{response\.status\}/,
  'HTML and other non-JSON responses produce a helpful error instead of a JSON parse exception')
assert.match(handler, /'access-control-allow-origin': '\*'/,
  'the cross-origin native app can read JSON responses from the function')
assert.match(handler, /'access-control-allow-headers': 'authorization,content-type'/,
  'the function permits the native bearer token and JSON request headers')
assert.match(handler, /'access-control-allow-methods': 'POST,OPTIONS'/,
  'the function permits the extraction request and its preflight')
assert.match(handler, /payload\.error\?\.message[\s\S]*?replace\(\/AIza/,
  'provider errors expose a useful explanation without leaking Gemini API keys')
assert.match(handler, /cause instanceof UpstreamExtractionError \? 502 : 400/,
  'AI provider failures are reported as upstream errors, not bad user input')
assert.match(handler, /if \(!openAiKey\) throw cause/,
  'OpenAI is tried as a fallback when Gemini rejects a request and both keys are configured')
assert.match(handler, /response\.status === 400 && jsonMode[\s\S]*?parseWithGemini\(apiKey, text, image, false\)/,
  'Gemini retries once without constrained JSON mode after a request validation error')
assert.match(deployConfig, /from = "\/api\/parse-vacancy"[\s\S]*?to = "\/.netlify\/functions\/parse-vacancy"/,
  'the same-origin website API path is rewritten to the Netlify function')

console.log('vacancy parse endpoint: native routing, CORS, and non-JSON errors — passed')
