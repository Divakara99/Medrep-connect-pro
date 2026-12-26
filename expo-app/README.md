# MedRep Connect Pro — Expo client

This is the Android replacement client (Expo + React Native + TypeScript). The existing website at the repository root remains a separate web build. Android package identity stays `in.medrepconnect.app`; Expo version is `1.1.2` / versionCode `31`.

## Local development

```sh
cd expo-app
npm ci
npm run typecheck
npm run web
```

For local development, generate the native project and run it with Metro:

```sh
npx expo prebuild --platform android
npx expo run:android
```

The installable CI APK is built from the Gradle `release` variant so Metro bundles `index.android.bundle` into the APK. AndroidX Room/WorkManager constructors are explicitly kept for R8 release builds to prevent a native startup crash. It is signed with the generated debug key for sideload testing; it is not a Play Store-signed release.

Use a custom development build or Play-installed app for native billing and ad testing; Expo Go does not include these native SDKs. `android/` is generated from the Expo config and is intentionally ignored by Git.

## Ported capability areas

- Supabase auth, password reset, vacancy discovery/search/city filtering, priority jobs and native application flows.
- Profile data compatible with the website's `job_profiles.data` format; private profile photos and resumes use the same owner-only Supabase storage buckets and rows.
- Vacancy suggestions, application history, in-app notifications, support request tracking, and a guidance/support surface.
- Google Play one-time passes use `react-native-iap` and the existing `verify-google-play-purchase` server function; transactions are finished only after server verification.
- The ₹5/24-hour single-vacancy purchase uses native Razorpay checkout and the existing create/verify Edge Functions. Rewarded company-name unlocks use AdMob SSV; the client never grants an unlock itself.
- Native administrator and vacancy-team login screens are available. Admin sign-in retains TOTP MFA (`aal2`) and password recovery; the initial native admin console handles pending vacancy submissions and the vacancy activity log. The native vacancy-team console supports vacancy posting, listing/search, posted date and HQ/division visibility, fill-check replies, and deletion with a required reason. The website portals remain untouched.

Parity is still incomplete: the native administrator console does not yet cover all existing web admin tabs (users, billing/payments/refunds, plans, applications, requests, announcements, security controls, and vacancy-team account management). Native vacancy posting does not yet include the complete web editor, contact/poster tooling, CSV/bulk upload, or all validation/import features. These are follow-up work; do not treat the native portals as full parity replacements.

## Remaining parity work

This is an active migration, not a completed feature-for-feature replacement. The native admin and vacancy-team screens cover an initial subset only; the AI/refund-guidance conversation, notification preferences and native push delivery, full multi-entry profile editor, bulk vacancy/import/download tools, and additional legal/help pages still need complete native parity. Review these before treating the Expo app as the only production client. Google Play publishing still needs a production signing configuration; the CI APK is debug-key signed for installation/testing. The existing Capacitor workflow is manual-only.
