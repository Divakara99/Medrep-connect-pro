import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const billingPatch = await readFile(new URL('../patches/@capgo+native-purchases+8.9.6.patch', import.meta.url), 'utf8')
assert.match(billingPatch, /Billing flow launch result:[\s\S]*?billingResult2\.getResponseCode\(\) != BillingClient\.BillingResponseCode\.OK[\s\S]*?call\.reject\(message, responseCode\)/,
  'an immediate Play Billing launch failure rejects the purchase promise instead of leaving the UI spinning')
assert.match(billingPatch, /catch \(RuntimeException e\)[\s\S]*?call\.reject\(message, "BILLING_OPERATION_FAILED"\)/,
  'native billing runtime failures are returned to the app')
assert.match(billingPatch, /Google Play checkout could not open[\s\S]*?call\.reject\(message, "BILLING_FLOW_FAILED"\)/,
  'exceptions while launching Play UI reject the pending purchase')
assert.match(billingPatch, /activity\.runOnUiThread\(\(\) -> \{[\s\S]*?billingClient\.launchBillingFlow\(activity, billingFlowParams\)/,
  'Play Billing UI is launched on the Android activity thread')
assert.match(billingPatch, /Google Play could not load this product:[\s\S]*?call\.reject\(message, responseCode\)/,
  'product-query errors are surfaced instead of leaving checkout pending')
assert.match(billingPatch, /Google Play checkout could not prepare the purchase:[\s\S]*?call\.reject\(message, "BILLING_PRODUCT_DETAILS_FAILED"\)/,
  'native errors while preparing product details reject the purchase')
assert.match(billingPatch, /getBillingDiagnostic[\s\S]*?lastBillingDiagnostic/,
  'native billing stage is available to the app for troubleshooting')
assert.match(billingPatch, /onPurchasesUpdated[\s\S]*?Play purchase callback received[\s\S]*?handlePurchase\(purchases\.get\(0\), purchaseCall\)/,
  'the native purchase callback records its status before resolving the JavaScript purchase call')
assert.match(billingPatch, /Play returned a pending purchase[\s\S]*?Play returned a non-purchased state/,
  'native diagnostics distinguish pending and non-purchased callback states')
assert.match(billingPatch, /case BillingClient\.BillingResponseCode\.OK:[\s\S]*?return "OK"/,
  'successful response code zero is labelled OK instead of UNKNOWN_0')
assert.match(billingPatch, /notifyListeners\("billingDiagnostic"/,
  'native billing stages are streamed to the app before checkout resolves')
assert.match(billingPatch, /Log\.i\(TAG, "Checkout diagnostic: " \+ stage\)/,
  'a minimal billing breadcrumb is written to production Android bug reports without enabling verbose plugin logs')
assert.match(billingPatch, /Checking Google Play Billing availability[\s\S]*?Google Play Billing availability check succeeded/,
  'native diagnostics include the initial BillingClient availability check')
assert.match(billingPatch, /Billing connected; requesting product details[\s\S]*?launchBillingFlow returned response/,
  'native diagnostics identify the product query and launch stages')
const playBillingSource = await readFile(new URL('../src/data/playBilling.ts', import.meta.url), 'utf8')
assert.match(playBillingSource, /registerPlugin<NativePurchasesPlugin>\('NativePurchases'\)/,
  'the Android billing proxy is registered synchronously')
assert.ok(!playBillingSource.includes("import('@capgo/native-purchases')"),
  'billing methods do not depend on a lazy native-purchases module import')
assert.match(playBillingSource, /function loadPlugin\(\): NativePurchasesPlugin \| null/,
  'the Capacitor plugin proxy is returned synchronously, not through a Promise')
assert.ok(!playBillingSource.includes('await loadPlugin()') && !playBillingSource.includes('loadPlugin().then'),
  'callers do not trigger Promise assimilation of the plugin proxy’s then property')
const purchaseFlow = playBillingSource.split('export async function buyPlanWithGooglePlay')[1]?.split('export async function restorePlayPurchases')[0] ?? ''
assert.ok(!purchaseFlow.includes('onStage') && !purchaseFlow.includes('billing diagnostic'),
  'purchase failures are not exposed as diagnostic stage messages')
assert.ok(purchaseFlow.includes('server verification did not complete')
  && purchaseFlow.includes('do not buy again'),
  'users get a clear payment-safety message if server verification fails')
assert.match(purchaseFlow, /orderId: transaction\.orderId/,
  'verification cross-check receives the Google Play order ID, not the purchase token stored as transactionId')
assert.ok(!purchaseFlow.includes('orderId: transaction.transactionId'),
  'the purchase token is never mislabeled and sent as the Play order ID')
const restoreFlow = playBillingSource.split('export async function restorePlayPurchases')[1] ?? ''
assert.match(restoreFlow, /orderId: purchase\.orderId/,
  'restore sends the native Google Play order ID for the same server-side cross-check')
assert.ok(!restoreFlow.includes('orderId: purchase.transactionId'),
  'restore never sends a purchase token as the Play order ID')
assert.ok(purchaseFlow.includes('NativePurchases.purchaseProduct('),
  'the purchase flow invokes the native purchase method')
assert.ok(!purchaseFlow.includes('NativePurchases.isBillingSupported('),
  'checkout skips the extra BillingClient preflight that stalled before the purchase request')
const plansScreenSource = await readFile(new URL('../src/screens/PlansScreen.tsx', import.meta.url), 'utf8')
assert.ok(!plansScreenSource.toLowerCase().includes('diagnos'),
  'the customer checkout UI does not expose diagnostic controls or status')
assert.ok(!plansScreenSource.includes('Native callback:') && !plansScreenSource.includes('Native stage'),
  'internal native billing stages are not shown to customers')
const checkoutFlow = plansScreenSource.split('async function startPlayCheckout()')[1]?.split('// Never leave checkout locked')[0] ?? ''
assert.match(checkoutFlow, /buyPlanWithGooglePlay\(selected, user\.id\)/,
  'checkout directly starts the verified Google Play purchase flow')
assert.ok(!checkoutFlow.includes('probePlayBillingBridge') && !checkoutFlow.includes('diagnos'),
  'checkout does not block the purchase behind a troubleshooting preflight')
const timeoutBody = plansScreenSource.match(/const timer = window\.setTimeout\(\(\) => \{([\s\S]*?)\}, 180_000\)/)?.[1]
assert.ok(timeoutBody, 'the Android checkout timeout remains bounded')
assert.ok(timeoutBody.includes('do not pay again') && timeoutBody.includes('reopen Plans to restore'),
  'a timeout gives customers safe, actionable guidance without internal diagnostic detail')
assert.ok(!timeoutBody.toLowerCase().includes('diagnos'),
  'timeout messages do not reveal internal diagnostic details')

const db = new PGlite()
const userId = '33333333-3333-4333-8333-333333333333'

try {
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY);
    INSERT INTO auth.users VALUES ('${userId}');
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    CREATE TABLE public.user_accounts (user_id uuid PRIMARY KEY REFERENCES auth.users(id), subscribed_until timestamptz);
    INSERT INTO public.user_accounts VALUES ('${userId}', NULL);
    CREATE TABLE public.billing_plans (
      id text PRIMARY KEY, title text NOT NULL, days integer NOT NULL, amount_paise bigint NOT NULL,
      tagline text NOT NULL DEFAULT '', popular boolean NOT NULL DEFAULT false,
      active boolean NOT NULL DEFAULT true, updated_at timestamptz NOT NULL DEFAULT now(),
      updated_by uuid
    );
    INSERT INTO public.billing_plans (id, title, days, amount_paise) VALUES ('p5', '5 Days Trial', 5, 4900);
    CREATE TABLE public.subscription_payments (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
      plan_id text NOT NULL, plan_title text NOT NULL,
      plan_days integer NOT NULL CHECK (plan_days BETWEEN 1 AND 3650),
      amount_paise bigint NOT NULL CHECK (amount_paise > 0),
      currency text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
      payment_method text NOT NULL CHECK (payment_method IN ('razorpay', 'upi_manual')),
      payment_status text NOT NULL DEFAULT 'pending'
        CHECK (payment_status IN ('pending', 'manual_review', 'paid', 'failed', 'rejected')),
      razorpay_order_id text UNIQUE, razorpay_payment_id text UNIQUE, upi_reference text UNIQUE,
      utr text, gateway_method text,
      created_at timestamptz NOT NULL DEFAULT now(), paid_at timestamptz, expires_at timestamptz,
      reviewed_by uuid, reviewed_at timestamptz, failure_reason text,
      CONSTRAINT subscription_payments_method_reference_check CHECK (
        (payment_method = 'razorpay' AND razorpay_order_id IS NOT NULL AND upi_reference IS NULL)
        OR (payment_method = 'upi_manual' AND upi_reference IS NOT NULL AND razorpay_order_id IS NULL)
      )
    );
  `)
  const billing = await readFile(new URL('../supabase/google_play_billing.sql', import.meta.url), 'utf8')
  await db.exec(billing)
  await db.exec(billing) // idempotent re-run

  const { rows: [plan] } = await db.query(`SELECT play_product_id FROM public.billing_plans WHERE id = 'p5'`)
  assert.equal(plan.play_product_id, 'medrep_pass_5d', 'plan seeded with its Play product')

  const args = `('${userId}', 'p5', 'medrep_pass_5d', 'GPA.1', 'hash-token-1')`
  const { rows: [first] } = await db.query(`SELECT public.confirm_google_play_subscription_payment${args} AS result`)
  assert.equal(first.result.alreadyConfirmed, false)
  const expiry1 = first.result.expiresAt
  assert.ok(new Date(expiry1).getTime() > Date.now() + 4 * 86400_000, 'expiry extended by the plan days')

  // Idempotent replay: same token never extends twice.
  const { rows: [replay] } = await db.query(`SELECT public.confirm_google_play_subscription_payment${args} AS result`)
  assert.equal(replay.result.alreadyConfirmed, true)
  assert.equal(replay.result.expiresAt, expiry1, 'replay returns the original expiry')

  // Wrong product for the plan is refused (price/duration come from the catalog).
  await assert.rejects(
    db.query(`SELECT public.confirm_google_play_subscription_payment('${userId}', 'p5', 'medrep_pass_365d', 'GPA.2', 'hash-token-2')`),
    /not available on Google Play/,
  )

  // Finalise flags are recorded.
  await db.query(`SELECT public.mark_google_play_purchase_finalised('hash-token-1', true, true)`)

  // Refund of the latest grant claws the days back.
  const { rows: [voided] } = await db.query(`SELECT public.handle_google_play_voided_purchase('hash-token-1', 'refunded') AS result`)
  assert.equal(voided.result.clawedBack, true)
  const { rows: [account] } = await db.query(`SELECT subscribed_until FROM public.user_accounts WHERE user_id = '${userId}'`)
  assert.ok(new Date(account.subscribed_until).getTime() < Date.now() + 86400_000, 'refunded days are removed')
  const { rows: [again] } = await db.query(`SELECT public.handle_google_play_voided_purchase('hash-token-1', 'refunded') AS result`)
  assert.equal(again.result.alreadyHandled, true, 'double void is a no-op')

  console.log('play billing: catalog-priced activation, token idempotency, finalise flags, refund claw-back — passed')
} finally {
  await db.close()
}
