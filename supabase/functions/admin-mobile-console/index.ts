import { authenticate, isResponse, isAdminAllowed } from '../_shared/supabase.ts'
import { jsonResponse, optionsResponse, readJson } from '../_shared/http.ts'

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}
function text(value: unknown): string { return typeof value === 'string' ? value : '' }

async function allAuthUsers(client: any) {
  const users: any[] = []
  for (let page = 1; page <= 100; page += 1) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw error
    const batch = data?.users ?? []
    users.push(...batch)
    if (batch.length < 1000) return users
  }
  throw new Error('The user directory is too large to load in one request. Narrow the requested page size.')
}

async function loadUsers(admin: any) {
  const authUsers = await allAuthUsers(admin)
  const ids = authUsers.map((user) => user.id)
  const accountRows: any[] = []
  const profileRows: any[] = []
  const paymentRows: any[] = []
  for (let offset = 0; offset < ids.length; offset += 100) {
    const part = ids.slice(offset, offset + 100)
    const [accounts, profiles, payments] = await Promise.all([
      admin.from('user_accounts').select('user_id,email,name,phone,created_at,subscribed_until,is_admin,is_blocked,blocked_reason,blocked_at').in('user_id', part),
      admin.from('job_profiles').select('user_id,data').in('user_id', part),
      admin.from('subscription_payments').select('user_id,plan_id,plan_title,payment_status,paid_at,expires_at').in('user_id', part).eq('payment_status', 'paid').order('paid_at', { ascending: false }),
    ])
    if (accounts.error) throw accounts.error
    if (profiles.error) throw profiles.error
    if (payments.error) throw payments.error
    accountRows.push(...(accounts.data ?? []))
    profileRows.push(...(profiles.data ?? []))
    paymentRows.push(...(payments.data ?? []))
  }
  const accounts = new Map(accountRows.map((row) => [row.user_id, row]))
  const profiles = new Map(profileRows.map((row) => [row.user_id, asObject(row.data)]))
  const latestPayments = new Map<string, any>()
  for (const row of paymentRows) if (!latestPayments.has(row.user_id)) latestPayments.set(row.user_id, row)
  const now = Date.now()
  return authUsers.map((authUser) => {
    const account: any = accounts.get(authUser.id) ?? {}
    const profile = profiles.get(authUser.id) ?? {}
    const payment = latestPayments.get(authUser.id)
    const role = text(authUser.app_metadata?.role) || (authUser.app_metadata?.is_admin === true || authUser.app_metadata?.is_admin === 'true' ? 'admin' : 'job_seeker')
    const education = Array.isArray(profile.education) ? profile.education.map((item: unknown) => {
      const row = asObject(item)
      return [text(row.level) || text(row.degree), text(row.course) || text(row.field), text(row.institution), text(row.year)].filter(Boolean).join(' · ')
    }).filter(Boolean) : []
    const experience = Array.isArray(profile.experience) ? profile.experience : []
    const experienceDetails = experience.map((item: unknown) => {
      const row = asObject(item)
      return [text(row.companyName) || text(row.company), text(row.role) || text(row.title), text(row.hq), text(row.startDate), text(row.endDate), text(row.description)].filter(Boolean).join(' · ')
    }).filter(Boolean)
    const workStatus = text(profile.workStatus) || (experience.length ? 'experienced' : 'fresher')
    const expiry = text(account.subscribed_until)
    const subscribed = Boolean(expiry && Date.parse(expiry) > now)
    const address = text(profile.address)
    const city = text(profile.city)
    const state = text(profile.state)
    const pinCode = text(profile.pinCode) || text(profile.pincode) || text(profile.postalCode)
    const hq = text(profile.currentHq) || text(profile.preferredHq)
    return {
      id: authUser.id,
      name: text(account.name) || text(profile.full_name) || text(authUser.user_metadata?.full_name) || text(authUser.user_metadata?.name) || (authUser.email ?? '').split('@')[0] || 'User',
      email: authUser.email ?? text(account.email),
      phone: text(account.phone) || text(authUser.phone) || text(authUser.user_metadata?.phone) || '',
      role,
      isBlocked: account.is_blocked === true,
      blockedReason: text(account.blocked_reason),
      blockedAt: text(account.blocked_at),
      address,
      city,
      state,
      pinCode,
      hq,
      workStatus: workStatus.toLowerCase().includes('fresh') ? 'Fresher' : 'Experienced',
      education,
      experienceCount: experience.length,
      experienceDetails,
      profileData: profile,
      subscribed,
      subscribedUntil: expiry,
      planName: subscribed ? text(payment?.plan_title) || text(payment?.plan_id) || 'Active plan' : 'No active plan',
      joinedAt: authUser.created_at ?? account.created_at ?? '',
    }
  })
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return optionsResponse()
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405)
  const context = await authenticate(request)
  if (isResponse(context)) return context
  if (!await isAdminAllowed(context.adminClient, context.user.app_metadata, context.aal2)) {
    return jsonResponse({ error: 'Administrator access with the configured authenticator requirement is required.' }, 403)
  }
  const body = await readJson(request)
  const action = text(body?.action)
  try {
    const admin = context.adminClient as any
    const users = await loadUsers(admin)
    if (action === 'users') return jsonResponse({ users })
    if (action !== 'overview') return jsonResponse({ error: 'Unsupported admin console action.' }, 400)
    const now = new Date().toISOString()
    const [vacanciesResult, plansResult, ticketsResult, deletesResult] = await Promise.all([
      admin.from('vacancies').select('id,status,expires_at,data', { count: 'exact' }),
      admin.from('billing_plans').select('id,active', { count: 'exact' }),
      admin.from('support_requests').select('id,status', { count: 'exact' }).neq('status', 'resolved'),
      admin.from('account_delete_requests').select('id,status', { count: 'exact' }).eq('status', 'pending'),
    ])
    for (const result of [vacanciesResult, plansResult, ticketsResult, deletesResult]) if (result.error) throw result.error
    const vacancyRows = vacanciesResult.data ?? []
    const vacancies = { active: 0, onHold: 0, expired: 0, total: vacancyRows.length }
    for (const row of vacancyRows) {
      if (row.data?.deleted === true || row.data?.deleted === 'true') continue
      if (row.status === 'on_hold') vacancies.onHold += 1
      else if (row.status === 'expired' || (row.expires_at && Date.parse(row.expires_at) <= Date.now())) vacancies.expired += 1
      else if (row.status === 'active') vacancies.active += 1
    }
    return jsonResponse({
      stats: {
        totalUsers: users.length,
        activeUsers: users.filter((user) => !user.isBlocked).length,
        blockedUsers: users.filter((user) => user.isBlocked).length,
        totalVacancies: vacancies,
        activeSubscriptions: users.filter((user) => user.subscribed).length,
        activePlans: (plansResult.data ?? []).filter((plan: any) => plan.active).length,
        openTickets: ticketsResult.count ?? 0,
        pendingDeleteRequests: deletesResult.count ?? 0,
      },
      refreshedAt: now,
    })
  } catch (error) {
    console.error('Admin mobile console read failed:', error instanceof Error ? error.message : error)
    return jsonResponse({ error: error instanceof Error ? error.message : 'Admin data could not be loaded.' }, 500)
  }
})
