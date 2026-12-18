import { registerPlugin } from '@capacitor/core'
import type { NativePurchasesPlugin as NativePurchasesApi, PURCHASE_TYPE as PurchaseType } from '@capgo/native-purchases'
import { billingErrorMessage } from './storeMessages'
import { isAndroidApp } from './platform'
import { supabase } from './supabase'
import type { Plan } from './plans'

/**
 * Google Play Billing (Android app only), via @capgo/native-purchases
 * (Play Billing Library 9).
 *
 * Flow, mirroring the Razorpay guarantees:
 *   1. Play charges the user for the plan's one-time "N-day pass" product.
 *   2. The purchase token goes to the verify-google-play-purchase Edge
 *      Function, which checks it against the Google Play Developer API,
 *      prices/dates it from public.billing_plans (never from the device),
 *      extends subscribed_until exactly like the Razorpay flow, records the
 *      payment idempotently, and only then acknowledges + consumes it.
 *   3. The app refreshes the server subscription. A success toast in the app
 *      never activates anything by itself.
 *
 * The native proxy is registered synchronously and never returned through a
 * Promise: Capacitor's Proxy intercepts `then`, so Promise assimilation can
 * hang before any billing method is dispatched. Android-only functions remain
 * gated by isAndroidApp(); the website never invokes billing methods.
 * `autoFinishTransactions` is disabled in capacitor.config.ts, so nothing is
 * acknowledged before the server has verified the token.
 */

// Register the Capacitor proxy synchronously. It is a JavaScript Proxy whose
// property trap also intercepts `then`; returning it from an async function or
// Promise callback triggers thenable assimilation and can leave that promise
// pending forever. Keep loadPlugin() synchronous and never await its result.
type NativePurchasesPlugin = NativePurchasesApi
const NativePurchases = registerPlugin<NativePurchasesPlugin>('NativePurchases')
const IN_APP_PRODUCT_TYPE = 'inapp' as PurchaseType

function loadPlugin(): NativePurchasesPlugin | null {
  return isAndroidApp() ? NativePurchases : null
}

/** Localised Play prices for the plans that have a Play product, keyed by plan id. */
export async function loadPlayPrices(plans: Plan[]): Promise<Map<string, string>> {
  const prices = new Map<string, string>()
  const NativePurchases = loadPlugin()
  if (!NativePurchases) return prices
  const withProducts = plans.filter((plan) => plan.playProductId)
  if (withProducts.length === 0) return prices
  try {
    const { products } = await NativePurchases.getProducts({
      productIdentifiers: withProducts.map((plan) => plan.playProductId as string),
      productType: IN_APP_PRODUCT_TYPE,
    })
    for (const product of products) {
      const plan = withProducts.find((candidate) => candidate.playProductId === product.identifier)
      if (plan && product.priceString) prices.set(plan.id, product.priceString)
    }
  } catch {
    // The catalog ₹ price stays on screen; checkout reports real errors.
  }
  return prices
}

/** Read the native billing stage for on-screen troubleshooting after a timeout. */
export async function getPlayBillingDiagnostic(): Promise<string | null> {
  const NativePurchases = loadPlugin()
  if (!NativePurchases) return null
  try {
    const plugin = NativePurchases as NativePurchasesPlugin & {
      getBillingDiagnostic?: () => Promise<{ stage?: string }>
    }
    if (typeof plugin.getBillingDiagnostic !== 'function') return null
    const result = await plugin.getBillingDiagnostic()
    return typeof result?.stage === 'string' ? result.stage : null
  } catch {
    return null
  }
}

export type PlayBillingDiagnosticListener = { remove: () => Promise<void> }

/**
 * Subscribe to native billing stages before checkout starts. The native plugin
 * emits the asynchronous Play callback and purchase-result stages here, which
 * lets us distinguish "launchBillingFlow returned OK" from an actual purchase
 * callback and from the JavaScript/server verification steps that follow.
 */
export async function listenForPlayBillingDiagnostic(
  onStage: (stage: string) => void,
  timeoutMs = 5_000,
): Promise<PlayBillingDiagnosticListener | null> {
  const NativePurchases = loadPlugin()
  if (!NativePurchases) return null
  const plugin = NativePurchases as unknown as {
    addListener?: (
      eventName: 'billingDiagnostic',
      listener: (event: { stage?: unknown }) => void,
    ) => Promise<PlayBillingDiagnosticListener>
  }
  if (typeof plugin.addListener !== 'function') return null

  let timer: ReturnType<typeof setTimeout> | undefined
  let expired = false
  const registration = plugin.addListener('billingDiagnostic', (event) => {
    if (typeof event?.stage !== 'string') return
    try {
      onStage(event.stage)
    } catch {
      // Diagnostics must never interrupt the purchase callback.
    }
  }).then((listener) => {
    if (expired) {
      void listener.remove().catch(() => undefined)
      return null
    }
    return listener
  }).catch(() => null)

  const listener = await Promise.race([
    registration,
    new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        expired = true
        resolve(null)
      }, timeoutMs)
    }),
  ])
  if (timer) clearTimeout(timer)
  if (!listener) expired = true
  return listener
}

/**
 * Read-only Google Play diagnostics for one configured in-app product.
 * This checks native plugin dispatch and Play product lookup, but never invokes
 * purchaseProduct, so it cannot open a payment sheet or charge the user.
 */
export async function diagnosePlayBillingProduct(productIdentifier: string, timeoutMs = 20_000): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined
  let stage = 'checking the native purchases plugin bridge'
  const diagnostic = (async () => {
    const NativePurchases = loadPlugin()
    if (!NativePurchases) return 'The native purchases plugin is unavailable in this app.'

    stage = 'calling the native plugin version method'
    const versionResult = await NativePurchases.getPluginVersion()
    const version = typeof versionResult?.version === 'string' ? versionResult.version : 'unknown'

    stage = `querying Google Play for product ${productIdentifier}`
    const { products } = await NativePurchases.getProducts({
      productIdentifiers: [productIdentifier],
      productType: IN_APP_PRODUCT_TYPE,
    })
    const product = products.find((candidate) => candidate.identifier === productIdentifier)
    if (product) {
      return `Native plugin ${version} answered; Google Play returned this product${product.priceString ? ` at ${product.priceString}` : ''}. No purchase was started.`
    }
    return `Native plugin ${version} answered, but Google Play returned no details for this product (${products.length} product(s) returned). No purchase was started.`
  })()

  try {
    return await Promise.race([
      diagnostic.catch((cause: unknown) => {
        const error = cause as Error & { code?: unknown }
        const code = error && typeof error.code === 'string' ? ` [${error.code}]` : ''
        const message = error instanceof Error && error.message ? error.message : 'unknown native error'
        return `Read-only check failed while ${stage}${code}: ${message.slice(0, 240)}. No purchase was started.`
      }),
      new Promise<string>((resolve) => {
        timer = setTimeout(() => resolve(`Read-only check timed out while ${stage} after ${timeoutMs / 1000} seconds. No purchase was started.`), timeoutMs)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * Verify the Capacitor-to-Android purchases bridge before invoking checkout.
 * This is a read-only native call; if it cannot return, no purchase is started.
 */
export async function probePlayBillingBridge(timeoutMs = 8_000): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const NativePurchases = loadPlugin()
  const pluginVersion = await Promise.race([
    NativePurchases
      ? NativePurchases.getPluginVersion()
        .then((result) => typeof result?.version === 'string' && result.version ? result.version : null)
        .catch(() => null)
      : Promise.resolve(null),
    new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), timeoutMs)
    }),
  ])
  if (timer) clearTimeout(timer)
  if (!pluginVersion) {
    throw new Error('The Android Google Play plugin did not answer its safe version check. No purchase was started; do not retry checkout until the app is updated.')
  }
  return pluginVersion
}

export type PlayPurchaseOutcome =
  | { ok: true; expiresAt?: string }
  | { ok: false; error: string; pending?: boolean }

async function invokeVerify(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.functions.invoke('verify-google-play-purchase', { body })
  if (error) {
    const context = (error as Error & { context?: unknown }).context
    if (context instanceof Response) {
      try {
        const payload = await context.clone().json() as { error?: string }
        if (payload.error) throw new Error(payload.error)
      } catch (cause) {
        if (cause instanceof Error && cause.message && !(cause instanceof SyntaxError)) throw cause
      }
    }
    throw new Error(error.message || 'Play purchase verification is unavailable.')
  }
  if (!data || typeof data !== 'object') throw new Error('Play purchase verification returned no response.')
  if (typeof (data as { error?: unknown }).error === 'string') {
    throw new Error((data as { error: string }).error)
  }
  return data as Record<string, unknown>
}

/**
 * Buy `plan` through Google Play and activate it server-side.
 * Consumable one-time passes: the server consumes the token after granting,
 * so the same pass can be bought again (renewal) later.
 */
export async function buyPlanWithGooglePlay(
  plan: Plan,
  appAccountToken?: string,
  onStage?: (stage: string) => void,
): Promise<PlayPurchaseOutcome> {
  const NativePurchases = loadPlugin()
  if (!NativePurchases) return { ok: false, error: 'Google Play Billing is available in the Android app only.' }
  if (!plan.playProductId) {
    return { ok: false, error: 'This plan is not available on Google Play yet. Please try another plan or contact support.' }
  }
  let transaction: Awaited<ReturnType<typeof NativePurchases.purchaseProduct>>
  try {
    // purchaseProduct performs its own BillingClient connection and reports
    // concrete setup failures. Avoid the separate isBillingSupported preflight:
    // it opens a second client and can hang before the real purchase path starts.
    transaction = await NativePurchases.purchaseProduct({
      productIdentifier: plan.playProductId,
      productType: IN_APP_PRODUCT_TYPE,
      isConsumable: true,
      autoAcknowledgePurchases: false,
      ...(appAccountToken ? { appAccountToken } : {}),
    })
  } catch (cause) {
    onStage?.('The native purchase call failed before a purchase result reached the app.')
    // Raw Play codes ("ITEM_UNAVAILABLE", "BILLING_UNAVAILABLE", ...) mean
    // nothing on a phone, and "check your connection" is wrong advice while the
    // products are still in review — storeMessages.ts decides the sentence.
    return { ok: false, error: billingErrorMessage(cause).message }
  }

  onStage?.('The native purchase result reached the app.')
  if (transaction.purchaseState && transaction.purchaseState !== '1') {
    onStage?.('Google Play returned a pending purchase; server verification has not started.')
    return { ok: false, pending: true, error: 'Your payment is pending in Google Play. Access starts once Google confirms it — reopen the app to finish.' }
  }
  const purchaseToken = transaction.purchaseToken
  if (!purchaseToken) {
    onStage?.('The native result contained no purchase token; server verification has not started.')
    return { ok: false, error: 'Google Play did not return a purchase token. If you were charged, reopen the app to restore.' }
  }

  onStage?.('Submitting the purchase token for server verification.')
  let result: Record<string, unknown>
  try {
    result = await invokeVerify({
      planId: plan.id,
      productId: plan.playProductId,
      purchaseToken,
      orderId: transaction.transactionId,
    })
  } catch {
    onStage?.('The native result reached the app, but the server verification request failed before activation.')
    return {
      ok: false,
      error: 'Google Play returned a purchase, but server verification did not complete. Access remains inactive; do not buy again if Play lists this order.',
    }
  }
  if (result.ok !== true) {
    onStage?.('The server did not confirm the purchase; access remains inactive.')
    return { ok: false, error: typeof result.message === 'string' ? result.message : 'The purchase could not be verified yet.' }
  }
  onStage?.('The server verified the purchase and confirmed activation.')
  return { ok: true, expiresAt: typeof result.expiresAt === 'string' ? result.expiresAt : undefined }
}

/**
 * Re-verify any purchase Play still holds for this device (app reopened
 * after a pending/interrupted purchase). Already-consumed passes are gone
 * from Play by design, so this only finds un-consumed ones.
 */
export async function restorePlayPurchases(plans: Plan[]): Promise<{ restored: number }> {
  const NativePurchases = loadPlugin()
  if (!NativePurchases) return { restored: 0 }
  try {
    const { purchases } = await NativePurchases.getPurchases({ productType: IN_APP_PRODUCT_TYPE })
    let restored = 0
    for (const purchase of purchases ?? []) {
      if (!purchase.purchaseToken || (purchase.purchaseState && purchase.purchaseState !== '1')) continue
      const plan = plans.find((candidate) => candidate.playProductId === purchase.productIdentifier)
      if (!plan?.playProductId) continue
      try {
        const result = await invokeVerify({
          planId: plan.id,
          productId: plan.playProductId,
          purchaseToken: purchase.purchaseToken,
          orderId: purchase.transactionId,
        })
        if (result.ok === true) restored += 1
      } catch {
        // Leave the token for the next restore attempt.
      }
    }
    return { restored }
  } catch {
    return { restored: 0 }
  }
}
