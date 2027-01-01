import { View } from 'react-native'

export function NativeContentAds({ enabled }: { enabled: boolean }) { return enabled ? <View /> : null }
export async function watchRewardedUnlock(_userId: string, _jobId: string): Promise<{ ok: false; error: string }> { return { ok: false, error: 'Contact unlock videos are available in the Android app only.' } }
