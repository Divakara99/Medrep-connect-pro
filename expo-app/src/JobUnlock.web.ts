export async function purchaseSingleJobUnlock(_job: { id: string; title: string }, _prefill: { name?: string; email?: string; phone?: string }): Promise<{ ok: false; error: string }> {
  return { ok: false, error: 'Single-job checkout is available in the Android app. No payment was started.' }
}
