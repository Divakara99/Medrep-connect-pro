import { useEffect, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import MobileAds, { AdsConsent, BannerAd, BannerAdSize, RewardedAd, RewardedAdEventType, AdEventType } from 'react-native-google-mobile-ads'

export const AD_BANNER_UNIT = 'ca-app-pub-3694622521401615/2527533866'
export const AD_REWARDED_UNIT = 'ca-app-pub-3694622521401615/4112078274'
let consentInit: Promise<boolean> | null = null

async function prepareAds(): Promise<boolean> {
  consentInit ??= (async () => {
    try {
      const info = await AdsConsent.gatherConsent()
      if (!info.canRequestAds) return false
      await MobileAds().initialize()
      return true
    } catch { return false }
  })()
  return consentInit
}

export function NativeContentAds({ enabled }: { enabled: boolean }) {
  const [ready, setReady] = useState(false)
  useEffect(() => { let alive=true; if(enabled) void prepareAds().then((ok)=>{if(alive)setReady(ok)}); return ()=>{alive=false} }, [enabled])
  if (!enabled) return null
  // Use the fixed 50dp mobile banner in a 56dp reserved slot so it cannot
  // be clipped by the bottom navigation. Refresh cadence is controlled by the
  // AdMob ad-unit dashboard setting (60 seconds or the configured interval).
  return <View style={{ height: 56, flexShrink: 0, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#e2e8f0' }}>
    {ready ? <BannerAd unitId={AD_BANNER_UNIT} size={BannerAdSize.BANNER} requestOptions={{ requestNonPersonalizedAdsOnly: true }} onAdFailedToLoad={() => undefined} /> : null}
  </View>
}

export async function watchRewardedUnlock(userId: string, jobId: string): Promise<{ ok: boolean; error?: string }> {
  if (!(await prepareAds())) return { ok: false, error: 'Ads are unavailable until the required consent is completed.' }
  return new Promise((resolve) => {
    const ad = RewardedAd.createForAdRequest(AD_REWARDED_UNIT, {
      serverSideVerificationOptions: { userId, customData: jobId },
      requestNonPersonalizedAdsOnly: true,
    })
    let earned = false
    let settled = false
    const subscriptions = [
      ad.addAdEventListener(RewardedAdEventType.LOADED, () => { void ad.show().catch((error) => finish(false, error instanceof Error ? error.message : 'The video could not be shown.')) }),
      ad.addAdEventListener(RewardedAdEventType.EARNED_REWARD, () => { earned = true }),
      ad.addAdEventListener(AdEventType.CLOSED, () => finish(earned, earned ? undefined : 'Watch the complete video to unlock contact details.')),
      ad.addAdEventListener(AdEventType.ERROR, (error) => finish(false, error.message || 'No rewarded video is available right now.')),
    ]
    const timeout = setTimeout(() => finish(false, 'No rewarded video became available. Try again later.'), 30_000)
    function finish(ok: boolean, error?: string) {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      subscriptions.forEach((subscription) => subscription())
      resolve({ ok, error })
    }
    ad.load()
  })
}
