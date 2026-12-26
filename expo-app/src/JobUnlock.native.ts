import RazorpayCheckout from 'react-native-razorpay'
import { supabase } from './supabase'

export async function purchaseSingleJobUnlock(job: { id: string; title: string }, prefill: { name?: string; email?: string; phone?: string }): Promise<{ ok: true; expiresAt?: string } | { ok: false; error: string }> {
  const { data: order, error: orderError } = await supabase.functions.invoke('create-job-unlock-order', { body: { jobId: job.id } })
  if (orderError || !order?.orderId || !order?.keyId || !order?.amount) {
    return { ok: false, error: order?.error || orderError?.message || 'Secure checkout could not be created. Nothing was charged.' }
  }
  try {
    const result = await RazorpayCheckout.open({
      key: order.keyId,
      amount: String(order.amount),
      currency: order.currency || 'INR',
      name: 'MedRep Connect Pro',
      description: `24-hour contact access · ${String(order.jobTitle || job.title).slice(0, 60)}`,
      order_id: order.orderId,
      prefill: { name: prefill.name || '', email: prefill.email || '', contact: prefill.phone || '' },
      theme: { color: '#1748dc' },
    })
    const { data: verification, error: verifyError } = await supabase.functions.invoke('verify-job-unlock', {
      body: { orderId: result.razorpay_order_id, paymentId: result.razorpay_payment_id, signature: result.razorpay_signature },
    })
    if (verifyError || verification?.ok !== true || verification?.jobId !== job.id) {
      return { ok: false, error: verification?.message || 'Payment returned, but server verification is still pending. Do not pay again; reopen this job shortly.' }
    }
    return { ok: true, expiresAt: typeof verification.expiresAt === 'string' ? verification.expiresAt : undefined }
  } catch (error) {
    const message = error && typeof error === 'object' && 'description' in error && typeof error.description === 'string'
      ? error.description : error instanceof Error ? error.message : 'Payment was cancelled or could not be completed.'
    return { ok: false, error: message }
  }
}
