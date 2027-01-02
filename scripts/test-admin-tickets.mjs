import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')
const nativeAdmin = await read('expo-app/AdminPortal.native.tsx')
const webAdmin = await read('src/screens/AdminScreen.tsx')
const supportData = await read('src/data/supportRequests.ts')
const supportSql = await read('supabase/support_requests.sql')
const supportApp = await read('expo-app/App.tsx')

assert.match(nativeAdmin, /ticketFilter, setTicketFilter[\s\S]*'Pending'[\s\S]*'Resolved'[\s\S]*'All'/, 'native admin can switch between pending, resolved, and all ticket lists')
assert.match(nativeAdmin, /const pendingTickets = tickets\.filter\(\(ticket\) => ticket\.status !== 'resolved'\)/, 'native pending list includes open and in-progress tickets')
assert.match(nativeAdmin, /Raised by \{ticketUser\?\.name/, 'native ticket cards identify the Supabase account that raised each ticket')
assert.match(nativeAdmin, /Email user[\s\S]*Call user/, 'native ticket cards provide email and phone actions')
assert.match(nativeAdmin, /const body = `Hello \$\{user\.name[\s\S]*Your message: \$\{ticket\.message\}/, 'native email body includes the ticket context')
assert.match(nativeAdmin, /mailto:\$\{encodeURIComponent\(user\.email\.trim\(\)\)\}\?subject=\$\{encodeURIComponent\(subject\)\}&body=\$\{encodeURIComponent\(body\)\}/, 'native email composer opens with the prepared subject and body')
assert.match(nativeAdmin, /ticket\.subject\.replace\(\/expo app\/gi, 'MedRep Pro app'\)[\s\S]*submitted in the MedRep Pro app[\s\S]*MedRep Pro Support/, 'legacy Expo wording is corrected to the product name in native admin follow-up emails')
assert.match(webAdmin, /r\.subject\.replace\(\/expo app\/gi, 'MedRep Pro app'\)[\s\S]*submitted in the MedRep Pro app[\s\S]*MedRep Pro Support/, 'legacy Expo wording is corrected to the product name in web admin follow-up emails')
assert.match(nativeAdmin, /tel:\$\{rawPhone\.replace/, 'native call action opens the ticket raiser phone number')
assert.match(nativeAdmin, /supabase\.rpc\('admin_update_support_request'/, 'native status changes and replies are persisted through Supabase RPC')

assert.match(webAdmin, /statusFilter, setStatusFilter[\s\S]*pendingRequests[\s\S]*resolvedRequests/, 'web admin separates pending and resolved requests')
assert.match(webAdmin, /role="tablist" aria-label="Ticket status filter"/, 'web ticket filters are accessible')
assert.match(webAdmin, /mailto:\$\{encodeURIComponent\(requestEmail\(r\)\)\}/, 'web admin can email the request owner with a prefilled reply')
assert.match(webAdmin, /tel:\$\{r\.details\.phone\.replace/, 'web admin can call the request owner')
assert.match(supportApp, /client: 'MedRep Connect Pro'/, 'support ticket details identify the product instead of the Expo implementation framework')
assert.match(supportData, /\.from\('support_requests'\)[\s\S]*\.rpc\('admin_update_support_request'/, 'ticket data and admin updates use Supabase')
assert.match(supportSql, /CREATE POLICY support_requests_admin_select[\s\S]*public\.is_app_admin\(\)/, 'Supabase restricts all-ticket reads to the trusted admin')
assert.match(supportSql, /CREATE OR REPLACE FUNCTION public\.admin_update_support_request[\s\S]*public\.is_app_admin\(\)/, 'Supabase checks admin authorization when changing ticket status or reply')

console.log('admin tickets: pending/resolved filters, ticket raiser identity, email/call actions, prefilled email and Supabase updates passed')
