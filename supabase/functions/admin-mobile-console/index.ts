import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}
function text(value: unknown): string { return typeof value === 'string' ? value : '' }
function signedAal2(token: string, userId: string): boolean {
  try {
    const encoded = token.split('.')[1]
    if (!encoded) return false
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/')
    const claims = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))) as Record<string, unknown>
    return claims.sub === userId && claims.aal === 'aal2'
  } catch { return false }
}

async function requireAdmin(request: Request) {
  const token = request.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) return { error: jsonResponse({ error: 'A signed-in administrator session is required.' }, 401) } as const

  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !anonKey || !serviceKey) return { error: jsonResponse({ error: 'The secure admin service is not configured.' }, 503) } as const

  const authClient = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
  const { data: { user }, error: authError } = await authClient.auth.getUser(token)
  if (authError || !user) return { error: jsonResponse({ error: 'Your session is invalid or expired. Please sign in again.' }, 401) } as const
  const isAdmin = user.app_metadata?.role === 'admin' || user.app_metadata?.is_admin === true || user.app_metadata?.is_admin === 'true'
  if (!isAdmin) return { error: jsonResponse({ error: 'Administrator access is required.' }, 403) } as const

  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } })
  const { data: mfaRequired, error: mfaError } = await admin.rpc('admin_mfa_required')
  if ((mfaError || mfaRequired !== false) && !signedAal2(token, user.id)) {
    return { error: jsonResponse({ error: 'Complete the administrator authenticator check, then retry.' }, 403) } as const
  }
  return { admin, user } as const
}

async function allAuthUsers(admin: any) {
  const users: any[] = []
  for (let page = 1; page <= 100; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw error
    const batch = data?.users ?? []
    users.push(...batch)
    if (batch.length < 1000) return users
  }
  throw new Error('The user directory is too large to load in one request.')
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
    return {
      id: authUser.id,
      name: text(account.name) || text(profile.full_name) || text(authUser.user_metadata?.full_name) || text(authUser.user_metadata?.name) || (authUser.email ?? '').split('@')[0] || 'User',
      email: authUser.email ?? text(account.email),
      phone: text(account.phone) || text(authUser.phone) || text(authUser.user_metadata?.phone) || '',
      role,
      isBlocked: account.is_blocked === true,
      blockedReason: text(account.blocked_reason),
      blockedAt: text(account.blocked_at),
      address: text(profile.address),
      city: text(profile.city),
      state: text(profile.state),
      pinCode: text(profile.pinCode) || text(profile.pincode) || text(profile.postalCode),
      hq: text(profile.currentHq) || text(profile.preferredHq),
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
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405)
  try {
    const context = await requireAdmin(request)
    if ('error' in context) return context.error
    let body: Record<string, unknown> = {}
    try {
      const value: unknown = await request.json()
      if (value && typeof value === 'object' && !Array.isArray(value)) body = value as Record<string, unknown>
    } catch { return jsonResponse({ error: 'A valid JSON action is required.' }, 400) }
    const action = text(body.action)
    if (action === 'presence') {
      const cutoff = new Date(Date.now() - 90_000).toISOString()
      const [presenceCleanup, locationCleanup] = await Promise.all([
        context.admin.from('user_app_presence').delete().lt('last_seen_at', cutoff),
        context.admin.from('user_live_locations').delete().lt('last_seen_at', cutoff),
      ])
      if (presenceCleanup.error) throw presenceCleanup.error
      if (locationCleanup.error) throw locationCleanup.error
      const { data: onlineUsers, error: onlineError } = await context.admin.from('user_app_presence')
        .select('user_id,last_seen_at').eq('is_online', true).gte('last_seen_at', cutoff)
        .order('last_seen_at', { ascending: false })
      if (onlineError) throw onlineError
      const onlineIds = (onlineUsers ?? []).map((row: { user_id: string }) => row.user_id)
      let locations: any[] = []
      if (onlineIds.length) {
        const { data, error: locationError } = await context.admin.from('user_live_locations')
          .select('user_id,latitude,longitude,accuracy_m,last_seen_at,location_updated_at')
          .eq('sharing_enabled', true).gte('last_seen_at', cutoff).in('user_id', onlineIds)
          .order('last_seen_at', { ascending: false })
        if (locationError) throw locationError
        locations = data ?? []
      }
      return jsonResponse({ onlineUsers: onlineUsers ?? [], locations, refreshedAt: new Date().toISOString() })
    }
    if (action !== 'overview' && action !== 'users') return jsonResponse({ error: 'Unsupported admin console action.' }, 400)

    const users = await loadUsers(context.admin)
    if (action === 'users') return jsonResponse({ users })
    const [vacanciesResult, plansResult, ticketsResult, deletesResult] = await Promise.all([
      context.admin.from('vacancies').select('id,status,expires_at,data', { count: 'exact' }),
      context.admin.from('billing_plans').select('id,active', { count: 'exact' }),
      context.admin.from('support_requests').select('id,status', { count: 'exact' }).neq('status', 'resolved'),
      context.admin.from('account_delete_requests').select('id,status', { count: 'exact' }).eq('status', 'pending'),
    ])
    for (const result of [vacanciesResult, plansResult, ticketsResult, deletesResult]) if (result.error) throw result.error
    const vacancies = { active: 0, onHold: 0, expired: 0, total: vacanciesResult.count ?? 0 }
    for (const row of vacanciesResult.data ?? []) {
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
      refreshedAt: new Date().toISOString(),
    })
  } catch (error) {
    console.error('Admin mobile console read failed:', error instanceof Error ? error.message : error)
    return jsonResponse({ error: error instanceof Error ? error.message : 'Admin data could not be loaded.' }, 500)
  }
})
