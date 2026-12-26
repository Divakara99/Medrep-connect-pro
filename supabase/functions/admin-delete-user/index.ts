import { createClient } from 'npm:@supabase/supabase-js@2'
import { adminAccessAllowed, adminMfaRequired, hasVerifiedAal2 } from '../_shared/supabase.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function isAdmin(metadata: Record<string, unknown> | null | undefined): boolean {
  return metadata?.role === 'admin' || metadata?.is_admin === true || metadata?.is_admin === 'true'
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405)

  const authorization = request.headers.get('Authorization')
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) return jsonResponse({ error: 'A Supabase Auth session is required.' }, 401)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: 'The account deletion service is not configured.' }, 500)
  }

  // Validate the caller's JWT with Auth. Never trust a role supplied in the
  // request body or user-editable user_metadata.
  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
  const { data: { user: actor }, error: authError } = await authClient.auth.getUser(token)
  if (authError || !actor) return jsonResponse({ error: 'The Supabase session is invalid or expired.' }, 401)
  // Two independent requirements for this destructive call: the trusted admin
  // role claim, and an access token whose `aal` claim is `aal2`, which Supabase
  // Auth only issues after the administrator verifies a TOTP challenge.
  if (!isAdmin(actor.app_metadata)) {
    return jsonResponse({ error: 'An administrator account is required.' }, 403)
  }
  // The owner can switch the sign-in code off from the admin console, and the
  // database's is_app_admin() honours the same flag — so this must too. The
  // switch is read with the service role; it fails safe to "code required".
  const switchClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  if (!adminAccessAllowed(hasVerifiedAal2(token, actor.id), await adminMfaRequired(switchClient))) {
    return jsonResponse({ error: 'Verify your authenticator code (MFA) before using administrator tools.' }, 403)
  }

  let body: { userId?: unknown; requestId?: unknown }
  try {
    body = await request.json() as { userId?: unknown; requestId?: unknown }
  } catch {
    return jsonResponse({ error: 'A valid account ID is required.' }, 400)
  }
  const targetId = typeof body.userId === 'string' ? body.userId : ''
  const requestId = typeof body.requestId === 'string' ? body.requestId : ''
  let pendingDeleteRequest: { id: string; user_id: string | null } | null = null
  if (requestId) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
      return jsonResponse({ error: 'A valid deletion request ID is required.' }, 400)
    }
    const requestAdmin = createClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } })
    const { data: requestRow, error: requestError } = await requestAdmin.from('account_delete_requests')
      .select('id,user_id,status').eq('id', requestId).maybeSingle()
    if (requestError || !requestRow) return jsonResponse({ error: 'The deletion request could not be verified.' }, 404)
    if (requestRow.status !== 'pending' || requestRow.user_id !== targetId) return jsonResponse({ error: 'This deletion request is no longer pending for that account.' }, 409)
    pendingDeleteRequest = requestRow
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetId)) {
    return jsonResponse({ error: 'A valid account ID is required.' }, 400)
  }
  if (targetId === actor.id) return jsonResponse({ error: 'You cannot delete the active administrator account.' }, 409)

  // This client is server-only. Its key is never returned to the browser; all
  // destructive requests are guarded by the verified administrator JWT above.
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: { user: target }, error: targetError } = await adminClient.auth.admin.getUserById(targetId)
  if (targetError) return jsonResponse({ error: 'Could not verify the target account.' }, 500)
  if (!target) return jsonResponse({ error: 'The account no longer exists.' }, 404)
  if (isAdmin(target.app_metadata)) {
    return jsonResponse({ error: 'Administrator accounts are protected from this action.' }, 409)
  }

  // Profile photos live in a private Storage bucket rather than inside the
  // profile JSON. Remove every object in this account's own folder before
  // deleting Auth so account deletion does not leave private files orphaned.
  const { data: profilePhotos, error: photoListError } = await adminClient.storage
    .from('profile-photos')
    .list(targetId, { limit: 1000 })
  if (photoListError) {
    return jsonResponse({ error: 'Could not prepare the profile photo for account deletion.' }, 500)
  }
  const photoPaths = (profilePhotos ?? [])
    .filter((photo) => Boolean(photo.id))
    .map((photo) => `${targetId}/${photo.name}`)
  if (photoPaths.length > 0) {
    const { error: photoDeleteError } = await adminClient.storage.from('profile-photos').remove(photoPaths)
    if (photoDeleteError) {
      return jsonResponse({ error: 'Could not remove the profile photo; the account was not deleted.' }, 500)
    }
  }

  const { error: deleteError } = await adminClient.auth.admin.deleteUser(targetId)
  if (deleteError) return jsonResponse({ error: 'Supabase could not delete this account.' }, 500)
  if (pendingDeleteRequest) {
    const { error: reviewError } = await adminClient.from('account_delete_requests').update({
      status: 'approved', reviewed_at: new Date().toISOString(), reviewed_by: actor.id,
      admin_note: 'Approved; account permanently deleted by administrator.',
    }).eq('id', pendingDeleteRequest.id).eq('status', 'pending')
    if (reviewError) return jsonResponse({ error: 'The account was deleted, but its request could not be marked approved. Review the request record.' }, 500)
  }

  return jsonResponse({ ok: true })
})
