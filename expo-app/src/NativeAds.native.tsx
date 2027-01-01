import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import MobileAds, { AdsConsent, BannerAd, BannerAdSize, RewardedAd, RewardedAdEventType, AdEventType } from 'react-native-google-mobile-ads'

export const AD_BANNER_UNIT = 'ca-app-pub-3694622521401615/2527533866'
export const AD_REWARDED_UNIT = 'ca-app-pub-3694622521401615/4112078274'
let consentInit: Promise<boolean> | null = null

async function prepareAds(): Promise<boolean> {
  if (!consentInit) {
    const attempt = (async () => {
      let info: Awaited<ReturnType<typeof AdsConsent.getConsentInfo>>
      try {
        info = await AdsConsent.gatherConsent()
      } catch (consentError) {
        // UMP info updates can fail transiently even when the user already has
        // a valid consent choice cached on-device. Fall back only to that
        // cached status; never request ads unless UMP says they are allowed.
        console.warn('[AdMob] Consent refresh failed; checking cached consent:', consentError)
        try { info = await AdsConsent.getConsentInfo() }
        catch (cachedConsentError) {
          console.warn('[AdMob] Cached consent could not be read:', cachedConsentError)
          return false
        }
      }
      if (!info.canRequestAds) {
        console.warn(`[AdMob] Consent currently blocks ad requests (status: ${info.status}).`)
        return false
      }
      try {
        const initialization = await MobileAds().initialize()
        console.info('[AdMob] SDK initialized; adapter states:', initialization)
        return true
      } catch (error) {
        console.warn('[AdMob] SDK initialization failed:', error)
        return false
      }
    })()
    consentInit = attempt
  }
  const attempt = consentInit
  const allowed = await attempt
  // Do not permanently cache a temporary consent/network failure. A later
  // retry can re-check consent and initialize the SDK again.
  if (!allowed && consentInit === attempt) consentInit = null
  return allowed
}

export function NativeContentAds({ enabled }: { enabled: boolean }) {
  const [ready, setReady] = useState(false)
  const [bannerHeight, setBannerHeight] = useState(56)
  const [requestKey, setRequestKey] = useState(0)
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    let alive = true
    if (enabled) void prepareAds().then((ok) => {
      if (!alive) return
      setReady(ok)
      if (!ok) retryTimer.current = setTimeout(() => setRequestKey((key) => key + 1), 60_000)
    })
    return () => {
      alive = false
      if (retryTimer.current) clearTimeout(retryTimer.current)
      retryTimer.current = null
    }
  }, [enabled, requestKey])
  function retryAfterFailure(error: Error & { code?: string; domain?: string; reason?: string; phase?: string; responseInfo?: unknown }) {
    console.warn('[AdMob] Banner request failed:', { message: error.message, code: error.code, domain: error.domain, reason: error.reason, phase: error.phase, responseInfo: error.responseInfo })
    if (retryTimer.current) clearTimeout(retryTimer.current)
    // Retry a no-fill/transient error later, without rapidly hammering AdMob.
    retryTimer.current = setTimeout(() => setRequestKey((key) => key + 1), 60_000)
  }
  if (!enabled) return null
  // An anchored adaptive banner requests a device-width fit. Resize the slot
  // from the actual loaded dimensions so larger adaptive creatives are never
  // clipped by the bottom navigation or safe area.
  return <View style={{ height: bannerHeight, flexShrink: 0, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#e2e8f0' }}>
    {ready ? <BannerAd key={requestKey} unitId={AD_BANNER_UNIT} size={BannerAdSize.LARGE_ANCHORED_ADAPTIVE_BANNER} requestOptions={{ requestNonPersonalizedAdsOnly: true }} onAdLoaded={({ height, responseInfo }) => { setBannerHeight(Math.max(56, height + 6)); console.info('[AdMob] Banner loaded:', { height, responseId: responseInfo?.responseId }); if (retryTimer.current) clearTimeout(retryTimer.current); retryTimer.current = null }} onAdFailedToLoad={retryAfterFailure} /> : null}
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
