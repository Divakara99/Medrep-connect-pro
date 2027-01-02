import assert from 'node:assert/strict'
import {
  ADMOB_APP_ID,
  ADMOB_BANNER_AD_UNIT_ID,
  ADMOB_REWARDED_AD_UNIT_ID,
  compactBannerHeightPx,
  bannerAllowedOnTab,
  rewardedUnlockOffered,
  unlockButtonLabel,
} from '../src/data/adConfig.ts'
import { defaultPlayProductId, playPurchasablePlans } from '../src/data/playProducts.ts'
import { readFile, readdir } from 'node:fs/promises'

/**
 * Android ads + Play product mapping (src/data/adConfig.ts, playProducts.ts):
 *   - the owner's REAL AdMob app/banner/rewarded IDs (unit tests pin them so
 *     a stray edit can't silently swap production units);
 *   - banner on content screens only — never login/sign-up/password/payment
 *     (the Plans tab is the payment screen);
 *   - rewarded unlock offered only in the Android app, only to free users,
 *     only until that job's company is unlocked; subscribers never see it;
 *   - every catalog plan maps to its one-time Play "N-day pass".
 */
assert.equal(ADMOB_APP_ID, 'ca-app-pub-3694622521401615~5426441207', 'real MedRep Pro AdMob app ID (matches AndroidManifest.xml)')
assert.equal(ADMOB_BANNER_AD_UNIT_ID, 'ca-app-pub-3694622521401615/2527533866', 'real Banner home screen unit')
assert.equal(ADMOB_REWARDED_AD_UNIT_ID, 'ca-app-pub-3694622521401615/4112078274', 'real Rewarded_unlockfeature unit')
assert.equal(compactBannerHeightPx(360), 50, 'compact banner reserves 50 dp across phone widths')
assert.equal(compactBannerHeightPx(800), 50, 'compact banner does not grow on wider screens')

/**
 * app-ads.txt is what makes those units verifiable: AdMob crawls the developer
 * website on the Play listing (https://medrepconnect.in) and looks for this
 * file at the site root. A missing or stale publisher line silently downgrades
 * the app's ad serving, and the failure shows up in AdMob, not in the app — so
 * pin it against the app ID here instead of finding out from a report.
 */
const expoAds = await readFile(new URL('../expo-app/src/NativeAds.native.tsx', import.meta.url), 'utf8')
const capacitorAds = await readFile(new URL('../src/data/ads.ts', import.meta.url), 'utf8')
assert.match(expoAds, /BannerAdSize\.BANNER/, 'Expo uses a compact standard-size banner')
assert.match(capacitorAds, /adSize: 'BANNER'/, 'legacy Capacitor client uses the same compact standard banner')
assert.match(expoAds, /setBannerHeight\(Math\.max\(56, height \+ 6\)\)/, 'the standard banner stays in a compact reserved slot')
assert.match(expoAds, /onAdLoaded=/, 'Expo banner confirms a loaded ad instead of showing only an empty reserved slot')
assert.match(expoAds, /onAdFailedToLoad=\{retryAfterFailure\}/, 'Expo banner surfaces SDK/no-fill errors and schedules a retry')
assert.match(expoAds, /RewardedAd\.createForAdRequest\(AD_REWARDED_UNIT/, 'one tap creates one rewarded video request for the selected job')
assert.match(expoAds, /loadTimer = setTimeout\([\s\S]*?12_000\)/, 'only an ad that has not loaded gets a short 12-second timeout')
assert.match(expoAds, /AdEventType\.OPENED[\s\S]*?if \(showTimer\) clearTimeout\(showTimer\)/, 'the no-start timer is cleared when the rewarded ad opens')
assert.match(expoAds, /Never time out a viewer mid-video/, 'once opened, the app waits for the user to finish or close the single rewarded ad')
assert.doesNotMatch(expoAds, /30_000|30_000\)/, 'rewarded ads are not cut off by a 30-second total timer')
assert.match(expoAds, /setRequestKey\(\(key\) => key \+ 1\)/, 'Expo banner retries later after temporary no-fill or consent initialization failure')
assert.match(expoAds, /AdsConsent\.getConsentInfo\(\)/, 'cached valid consent can still authorize a banner if a UMP refresh fails')
assert.match(expoAds, /console\.warn\('\[AdMob\]/, 'Expo ad initialization failures are logged for diagnosis')
const appAdsTxt = await readFile(new URL('../public/app-ads.txt', import.meta.url), 'utf8')
const publisherId = ADMOB_APP_ID.split('~')[0].replace('ca-app-pub-', '')
const records = appAdsTxt
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line.length > 0 && !line.startsWith('#'))
assert.deepEqual(
  records,
  [`google.com, pub-${publisherId}, DIRECT, f08c47fec0942fa0`],
  'public/app-ads.txt must declare exactly the publisher that owns these ad units',
)

for (const tab of ['home', 'priority', 'ai', 'account']) {
  assert.equal(bannerAllowedOnTab(tab), true, `banner allowed on content screen: ${tab}`)
}
for (const tab of ['plans', 'login', 'signup', 'forgot', 'update-password', 'payment', '']) {
  assert.equal(bannerAllowedOnTab(tab), false, `no banner on: ${tab || '(login shell)'}`)
}

assert.equal(rewardedUnlockOffered({ isAndroidApp: true, subscribed: false, companyUnlocked: false }), true, 'free Android user sees the unlock video')
assert.equal(rewardedUnlockOffered({ isAndroidApp: true, subscribed: true, companyUnlocked: false }), false, 'subscribers never see rewarded videos')
assert.equal(rewardedUnlockOffered({ isAndroidApp: true, subscribed: false, companyUnlocked: true }), false, 'no second video once unlocked')
assert.equal(rewardedUnlockOffered({ isAndroidApp: false, subscribed: false, companyUnlocked: false }), false, 'website never shows rewarded videos')

/**
 * The unlock button's text must match what is actually happening. Reported from
 * the phone: tapping it showed "Checking your unlock…" while the ad was still
 * loading — and when there was no ad to load, it showed that for a minute with
 * nothing happening at all.
 */
// Loading is the slow part, so the ad is fetched when the job is opened and the
// tap only waits for the remainder. The load cap is short enough to give up
// visibly rather than keep the user staring at a spinner.
assert.equal(unlockButtonLabel(null), '▶ Watch video to unlock company name', 'idle: offers the video')
assert.equal(unlockButtonLabel('loading'), '⏳ Loading video…', 'loading is not "checking"')
assert.match(unlockButtonLabel('watching'), /watch to the end/, 'watching tells the user the reward needs the whole video')
assert.equal(unlockButtonLabel('verifying'), '⏳ Checking your unlock…', 'only the server-confirmation stage checks')

assert.equal(defaultPlayProductId('p5'), 'medrep_pass_5d')
assert.equal(defaultPlayProductId('p365'), 'medrep_pass_365d')
assert.equal(defaultPlayProductId('nope'), undefined)
const plans = [
  { id: 'p5', playProductId: 'medrep_pass_5d' },
  { id: 'custom', playProductId: undefined },
]
assert.deepEqual(playPurchasablePlans(plans).map((p) => p.id), ['p5'], 'only mapped plans are Play-purchasable')

/**
 * Every Capacitor plugin is instantiated by CLASS NAME (`Class.forName`) from
 * android/app/src/main/assets/capacitor.plugins.json. If R8 renames or strips
 * that class, the plugin silently reports "not implemented" in the release
 * build only — exactly the failure mode that is impossible to reproduce in
 * debug. The AdMob keep rule named a package that does not exist for months, so
 * this now cross-checks the rules against the plugin list itself.
 */
/**
 * capacitor.plugins.json is GENERATED by `npx cap sync` and gitignored, so it
 * does not exist on a fresh CI checkout. Prefer it when present (it is the exact
 * list the Android build uses); otherwise read the @CapacitorPlugin classes
 * straight out of the installed plugin sources, which npm ci has already put in
 * node_modules.
 */
async function pluginPackages() {
  try {
    const generated = JSON.parse(
      await readFile(new URL('../android/app/src/main/assets/capacitor.plugins.json', import.meta.url), 'utf8'),
    )
    return generated.map((plugin) => plugin.classpath.split('.').slice(0, -1).join('.'))
  } catch {
    // Not synced yet — fall through to the sources.
  }
  const root = new URL('../', import.meta.url)
  const pkg = JSON.parse(await readFile(new URL('package.json', root), 'utf8'))
  const natives = Object.keys(pkg.dependencies ?? {}).filter((name) => /capacitor|capgo/.test(name))
  const packages = []
  for (const name of natives) {
    const base = new URL(`node_modules/${name}/android/src/main/java/`, root)
    let entries
    try {
      entries = await readdir(base, { recursive: true })
    } catch {
      continue // No Android side (web-only helper).
    }
    for (const entry of entries) {
      if (!entry.endsWith('.java')) continue
      const source = await readFile(new URL(entry, base), 'utf8')
      if (!source.includes('@CapacitorPlugin')) continue
      const declared = source.match(/^\s*package\s+([\w.]+)\s*;/m)
      if (declared) packages.push(declared[1])
    }
  }
  return packages
}

const proguard = await readFile(new URL('../android/app/proguard-rules.pro', import.meta.url), 'utf8')
const keepTargets = [...proguard.matchAll(/^-keep\s+class\s+([^\s{]+)/gm)].map((match) => match[1])
const isKept = (pkg) =>
  keepTargets.some((target) => {
    const clean = target.replace(/\.\*\*$/, '')
    return pkg === clean || pkg.startsWith(`${clean}.`)
  })
const packages = await pluginPackages()
assert.ok(packages.length > 0, 'found at least one Capacitor plugin to check')
for (const pkg of packages) {
  assert.ok(isKept(pkg), `proguard keeps the ${pkg} plugin class by name`)
}

/**
 * The version badge in Account comes from package.json (vite injects it), while
 * Play reads versionName from android/app/build.gradle. They drifted: a 1.0.2
 * build still showed "v1.0.1" in the app, which makes every on-device report
 * ambiguous.
 */
const pkgVersion = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version
const gradleFile = await readFile(new URL('../android/app/build.gradle', import.meta.url), 'utf8')
const androidVersionName = gradleFile.match(/versionName\s+"([^"]+)"/)?.[1]
assert.equal(pkgVersion, androidVersionName, 'the in-app version badge matches the Android versionName')

console.log('android ads: real units, content-only banner, free-only rewarded unlock, honest unlock-button stages, Play pass mapping, app-ads.txt, plugin keep rules, version parity — passed')

// The Capacitor plugin object is a Proxy whose every property — including
// `then` — returns a method. An async function that RESOLVES with it makes the
// promise machinery call `then(resolve, reject)` and reject with
// "AdMob.then() is not implemented on android". That poisoned every ad call for
// two days: the plugin is only ever held in a module variable now.
const adsSource = await readFile(new URL('../src/data/ads.ts', import.meta.url), 'utf8')
assert.doesNotMatch(
  adsSource,
  /return\s+(module\.)?AdMob\b/,
  'never resolve a promise with the Capacitor plugin proxy',
)
assert.doesNotMatch(
  adsSource,
  /Promise<AdMobPlugin \| null>/,
  'the plugin is handed out through pluginInstance, not through a promise',
)
assert.match(
  adsSource,
  /let pluginInstance: AdMobPlugin \| null = null/,
  'the plugin is held in a module variable',
)
assert.match(adsSource, /async function ensurePlugin/, 'plugin access goes through ensurePlugin()')

console.log('admob plugin is never resolved as a promise value — passed')
