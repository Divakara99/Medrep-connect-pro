import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, Platform, Pressable, Text, View } from 'react-native'
import { useIAP, type Purchase } from 'react-native-iap'
import RazorpayCheckout from 'react-native-razorpay'
import { supabase } from './supabase'

type Plan = { id: string; title: string; play_product_id?: string }
type CheckoutProps = { plan: Plan; userId: string; onActivated: () => void }
const ANDROID_BILLING_CHANNEL = process.env.EXPO_PUBLIC_ANDROID_BILLING_CHANNEL ?? 'razorpay'

export default function PlanCheckout(props: CheckoutProps) {
  // Keep Google Play as the only purchase channel in Play-distributed builds.
  // Sideload/test builds can offer both channels; Play Billing is enabled only
  // when Google recognizes the installation/account as eligible for the app.
  if (ANDROID_BILLING_CHANNEL === 'google_play') return <GooglePlayPlanCheckout {...props} />
  return <View style={{ gap: 12 }}>
    <Text style={{ color: '#334155', fontSize: 12, fontWeight: '800' }}>Choose a payment method</Text>
    <View style={{ gap: 6, padding: 11, borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0' }}>
      <Text style={{ color: '#334155', fontSize: 11, fontWeight: '800' }}>Razorpay</Text>
      <RazorpayPlanCheckout {...props} />
    </View>
    <View style={{ gap: 6, padding: 11, borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0' }}>
      <Text style={{ color: '#334155', fontSize: 11, fontWeight: '800' }}>Google Play</Text>
      <Text style={{ color: '#64748b', fontSize: 10 }}>Requires an eligible installation from Google Play.</Text>
      <GooglePlayPlanCheckout {...props} />
    </View>
  </View>
}

function RazorpayPlanCheckout({ plan, userId, onActivated }: CheckoutProps) {
  const [busy, setBusy] = useState(false)

  async function buy() {
    if (Platform.OS !== 'android') {
      Alert.alert('Android checkout only', 'Pass purchases are available from the Android app.')
      return
    }
    setBusy(true)
    try {
      const [{ data: order, error: orderError }, { data: auth }] = await Promise.all([
        supabase.functions.invoke('create-razorpay-order', { body: { planId: plan.id } }),
        supabase.auth.getUser(),
      ])
      if (orderError || !order?.orderId || !order?.keyId || !order?.amount) {
        throw new Error(order?.error || orderError?.message || 'Secure checkout could not be created. Nothing was charged.')
      }
      const userName = typeof auth.user?.user_metadata?.full_name === 'string'
        ? auth.user.user_metadata.full_name
        : typeof auth.user?.user_metadata?.name === 'string' ? auth.user.user_metadata.name : ''
      const phone = typeof auth.user?.user_metadata?.phone === 'string' ? auth.user.user_metadata.phone : ''
      const result = await RazorpayCheckout.open({
        key: order.keyId,
        amount: String(order.amount),
        currency: order.currency || 'INR',
        name: 'MedRep Connect Pro',
        description: `${String(order.planTitle || plan.title).slice(0, 60)} · ${Number(order.planDays) || 0} days access`,
        order_id: order.orderId,
        prefill: { name: userName, email: auth.user?.email || '', contact: phone },
        theme: { color: '#1D4ED8' },
      })
      const { data: verification, error: verifyError } = await supabase.functions.invoke('verify-razorpay-payment', {
        body: {
          orderId: result.razorpay_order_id,
          paymentId: result.razorpay_payment_id,
          signature: result.razorpay_signature,
        },
      })
      if (verifyError || verification?.ok !== true || verification?.activated !== true) {
        throw new Error(verification?.message || verifyError?.message || 'Payment verification is still pending. Do not pay again; refresh your pass status shortly.')
      }
      onActivated()
      Alert.alert('Pass activated', `${plan.title} has been verified and activated for your account.`)
    } catch (cause) {
      const message = cause && typeof cause === 'object' && 'description' in cause && typeof cause.description === 'string'
        ? cause.description
        : cause instanceof Error ? cause.message : 'Payment was cancelled or could not be completed.'
      if (!/cancel/i.test(message)) Alert.alert('Pass checkout', message)
    } finally { setBusy(false) }
  }

  return <View style={{ gap: 6 }}>
    <Text style={{ color: '#64748b', fontSize: 11 }}>Secure checkout · Razorpay</Text>
    <Pressable disabled={busy} onPress={() => void buy()} style={{ alignSelf: 'flex-start', borderRadius: 11, backgroundColor: '#1D4ED8', paddingHorizontal: 15, paddingVertical: 11, opacity: busy ? 0.6 : 1 }}>
      {busy ? <ActivityIndicator color="#ffffff" /> : <Text style={{ color: '#ffffff', fontWeight: '800', fontSize: 13 }}>Buy with Razorpay</Text>}
    </Pressable>
  </View>
}

function GooglePlayPlanCheckout({ plan, userId, onActivated }: CheckoutProps) {
  const [busy, setBusy] = useState(false)
  const [productsLoading, setProductsLoading] = useState(false)
  const [storeError, setStoreError] = useState('')
  const [storePrice, setStorePrice] = useState('')
  const handled = useRef(new Set<string>())
  const finishRef = useRef<((args: { purchase: Purchase; isConsumable: boolean }) => Promise<void>) | null>(null)

  const verifyPurchase = useCallback(async (purchase: Purchase) => {
    const token = purchase.purchaseToken
    const productId = purchase.productId
    const transactionId = purchase.id || token || productId
    const matchingPlan = plan.play_product_id === productId ? plan : null
    if (!matchingPlan || !token || !transactionId || handled.current.has(transactionId)) return
    handled.current.add(transactionId)
    setBusy(true)
    try {
      const { data, error } = await supabase.functions.invoke('verify-google-play-purchase', {
        body: { planId: matchingPlan.id, productId, purchaseToken: token, orderId: purchase.id },
      })
      if (error) throw new Error(error.message || 'The purchase could not be verified.')
      if (data?.ok !== true) throw new Error(typeof data?.message === 'string' ? data.message : 'The server has not verified this purchase. Access remains locked.')
      // The Edge Function normally acknowledges and consumes this consumable
      // pass after Google verifies it. Use the native client finalizer only if
      // the server recorded activation but could not finish the Play token.
      if (data?.consumed !== true || data?.acknowledged !== true) {
        const finish = finishRef.current
        if (!finish) throw new Error('Google Play is still initializing. Restore the purchase again in a moment.')
        await finish({ purchase, isConsumable: true })
      }
      onActivated()
      Alert.alert('Pass activated', `${matchingPlan.title} is active. Your access was confirmed by the server.`)
    } catch (error) {
      handled.current.delete(transactionId)
      Alert.alert('Purchase verification pending', error instanceof Error ? error.message : 'Do not buy again. Reopen the app and restore purchases to retry verification.')
    } finally { setBusy(false) }
  }, [onActivated, plan])

  const { connected, products, availablePurchases, fetchProducts, requestPurchase, getAvailablePurchases, finishTransaction } = useIAP({
    onPurchaseSuccess: (purchase) => { void verifyPurchase(purchase) },
    onPurchaseError: (error) => {
      setBusy(false)
      if (error.code !== 'user-cancelled') {
        const storeMessage = /billing unavailable|not configured|not available/i.test(error.message)
          ? 'Google Play cannot bill this installation yet. Install the app from its opted-in Play testing track and verify the product is active in Play Console.'
          : error.message || 'The purchase could not be started.'
        setStoreError(storeMessage)
        Alert.alert('Google Play billing unavailable', storeMessage)
      }
    },
  })

  finishRef.current = finishTransaction

  const loadStoreProduct = useCallback(async () => {
    if (Platform.OS !== 'android' || !connected || !plan.play_product_id) return
    setProductsLoading(true)
    setStoreError('')
    try { await fetchProducts({ skus: [plan.play_product_id], type: 'in-app' }) }
    catch (error) { setStoreError(error instanceof Error ? error.message : 'Google Play plan details could not be loaded.') }
    finally { setProductsLoading(false) }
  }, [connected, fetchProducts, plan.play_product_id])

  useEffect(() => { void loadStoreProduct() }, [loadStoreProduct])

  useEffect(() => {
    const restorable = availablePurchases.find((item) => item.productId === plan.play_product_id && item.purchaseToken)
    if (restorable) void verifyPurchase(restorable)
  }, [availablePurchases, plan.play_product_id, verifyPurchase])

  const product = products.find((item) => item.id === plan.play_product_id)
  useEffect(() => {
    if (product?.displayPrice) setStorePrice(product.displayPrice)
    else if (connected && !productsLoading && plan.play_product_id) setStoreError('Google Play does not offer this product to this app installation/account. Confirm the app is installed from its opted-in Play testing track and that the product is active in Play Console.')
  }, [connected, plan.play_product_id, product, productsLoading])

  async function buy() {
    if (Platform.OS !== 'android') {
      Alert.alert('Not available', 'Google Play passes can only be purchased in the Android app.')
      return
    }
    if (!plan.play_product_id) {
      Alert.alert('Not available yet', 'This pass has no Google Play product configured.')
      return
    }
    if (!connected) {
      Alert.alert('Google Play unavailable', 'Open this app from Google Play on an Android device and try again.')
      return
    }
    setBusy(true)
    try {
      await requestPurchase({ request: { android: { skus: [plan.play_product_id] } }, type: 'in-app' })
    } catch (error) {
      setBusy(false)
      Alert.alert('Purchase could not start', error instanceof Error ? error.message : 'Please try again later.')
    }
  }

  async function restore() {
    setBusy(true)
    try {
      await getAvailablePurchases()
      // Consumed passes are already stored against the signed-in Supabase account;
      // refresh server entitlement even when Play has no unconsumed token to return.
      onActivated()
      Alert.alert('Restore checked', 'Your account access was synced. Any unconsumed Google Play purchase is also being checked with the server.')
    } catch (error) {
      Alert.alert('Restore unavailable', error instanceof Error ? error.message : 'Try again later.')
    } finally { setBusy(false) }
  }

  return <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
    {productsLoading ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><ActivityIndicator size="small" color="#1748dc"/><Text style={{ color: '#64748b', fontSize: 11 }}>Loading Google Play price…</Text></View> : null}
    {storeError ? <View style={{ width: '100%', gap: 4 }}><Text accessibilityRole="alert" style={{ color: '#b42318', fontSize: 11 }}>{storeError}</Text><Pressable disabled={productsLoading || !connected} onPress={() => void loadStoreProduct()}><Text style={{ color: '#1748dc', fontWeight: '700', fontSize: 11 }}>Retry Google Play product fetch</Text></Pressable></View> : null}
    {!connected && Platform.OS === 'android' ? <Text style={{ width: '100%', color: '#64748b', fontSize: 11 }}>Connecting to Google Play…</Text> : null}
    <Pressable disabled={busy || productsLoading || Boolean(storeError) || !product} onPress={() => void buy()} style={{ borderRadius: 11, borderWidth: 1, borderColor: '#1748dc', paddingHorizontal: 13, paddingVertical: 9, opacity: busy || productsLoading || Boolean(storeError) || !product ? 0.55 : 1 }}>
      <Text style={{ color: '#1748dc', fontWeight: '800', fontSize: 12 }}>{busy ? 'Verifying…' : `Buy with Google Play${storePrice ? ` · ${storePrice}` : ''}`}</Text>
    </Pressable>
    <Pressable accessibilityLabel="Restore Google Play purchases" disabled={busy} onPress={() => void restore()} style={{ padding: 8 }}>
      <Text style={{ color: '#64748b', fontSize: 11, fontWeight: '700' }}>Restore</Text>
    </Pressable>
  </View>
}
