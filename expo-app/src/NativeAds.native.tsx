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
  // Use the standard 320×50 banner, not a large/adaptive creative, so the
  // bottom ad occupies only a short two-to-three-line strip on phones.
  return <View style={{ height: bannerHeight, flexShrink: 0, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#e2e8f0' }}>
    {ready ? <BannerAd key={requestKey} unitId={AD_BANNER_UNIT} size={BannerAdSize.BANNER} requestOptions={{ requestNonPersonalizedAdsOnly: true }} onAdLoaded={({ height, responseInfo }) => { setBannerHeight(Math.max(56, height + 6)); console.info('[AdMob] Banner loaded:', { height, responseId: responseInfo?.responseId }); if (retryTimer.current) clearTimeout(retryTimer.current); retryTimer.current = null }} onAdFailedToLoad={retryAfterFailure} /> : null}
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
    let started = false
    let loadTimer: ReturnType<typeof setTimeout> | null = null
    let showTimer: ReturnType<typeof setTimeout> | null = null
    const subscriptions: Array<() => void> = []
    function clearTimers() {
      if (loadTimer) clearTimeout(loadTimer)
      if (showTimer) clearTimeout(showTimer)
      loadTimer = null
      showTimer = null
    }
    function finish(ok: boolean, error?: string) {
      if (settled) return
      settled = true
      clearTimers()
      subscriptions.forEach((subscription) => subscription())
      resolve({ ok, error })
    }
    subscriptions.push(
      ad.addAdEventListener(RewardedAdEventType.LOADED, () => {
        if (started || settled) return
        started = true
        if (loadTimer) clearTimeout(loadTimer)
        loadTimer = null
        showTimer = setTimeout(() => finish(false, 'The video could not open. Please try again.'), 15_000)
        void ad.show().catch((error) => finish(false, error instanceof Error ? error.message : 'The video could not be shown.'))
      }),
      ad.addAdEventListener(AdEventType.OPENED, () => {
        // The ad has started. Never time out a viewer mid-video; wait for the
        // user to finish or close this single rewarded ad.
        if (showTimer) clearTimeout(showTimer)
        showTimer = null
      }),
      ad.addAdEventListener(RewardedAdEventType.EARNED_REWARD, () => { earned = true }),
      ad.addAdEventListener(AdEventType.CLOSED, () => finish(earned, earned ? undefined : 'Watch the complete video to unlock contact details.')),
      ad.addAdEventListener(AdEventType.ERROR, (error) => finish(false, error.message || 'No rewarded video is available right now.')),
    )
    loadTimer = setTimeout(() => finish(false, 'No rewarded video became available. Try again later.'), 12_000)
    ad.load()
  })
}
