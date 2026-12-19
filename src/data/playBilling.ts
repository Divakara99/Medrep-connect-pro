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
    // Raw Play codes ("ITEM_UNAVAILABLE", "BILLING_UNAVAILABLE", ...) mean
    // nothing on a phone, and "check your connection" is wrong advice while the
    // products are still in review — storeMessages.ts decides the sentence.
    return { ok: false, error: billingErrorMessage(cause).message }
  }

  if (transaction.purchaseState && transaction.purchaseState !== '1') {
    return { ok: false, pending: true, error: 'Your payment is pending in Google Play. Access starts once Google confirms it — reopen the app to finish.' }
  }
  const purchaseToken = transaction.purchaseToken
  if (!purchaseToken) {
    return { ok: false, error: 'Google Play did not return a purchase token. If you were charged, reopen the app to restore.' }
  }

  let result: Record<string, unknown>
  try {
    result = await invokeVerify({
      planId: plan.id,
      productId: plan.playProductId,
      purchaseToken,
      orderId: transaction.orderId,
    })
  } catch {
    return {
      ok: false,
      error: 'Google Play returned a purchase, but server verification did not complete. Access remains inactive; do not buy again if Play lists this order.',
    }
  }
  if (result.ok !== true) {
    return { ok: false, error: typeof result.message === 'string' ? result.message : 'The purchase could not be verified yet.' }
  }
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
          orderId: purchase.orderId,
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
