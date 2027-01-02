# MedRep Connect Pro — Expo client

This is the Android replacement client (Expo + React Native + TypeScript). The existing website at the repository root remains a separate web build. Android package identity stays `in.medrepconnect.app`; the human-readable Expo version is `1.1.5` and is shown in Account and on the job-seeker sign-in screen. Android build metadata is retained for platform packaging and is not displayed in the app.

## Build an Android App Bundle (AAB)

The production profile uses Google Play Billing and outputs an `.aab`; the
preview profile is an internally distributed sideload APK using Razorpay.
EAS Build runs the Android toolchain remotely, so a local JDK/Android SDK is not
required. It does require an Expo account and a linked EAS project:

```sh
cd expo-app
npx eas-cli login
npx eas-cli init
npm run build:aab
```

On the first build, choose EAS-managed Android signing credentials (or provide
the existing Play upload keystore). Keep signing credentials in EAS, never in
the repository. The production profile sets
`EXPO_PUBLIC_ANDROID_BILLING_CHANNEL=google_play`; verify the Play package,
license testers, products, and signing configuration before distributing the
bundle. EAS prints the completed build URL and AAB download link.

The GitHub Actions **Expo Android** workflow also has an `android-app-bundle`
job. It provisions JDK 21 and uses the runner's Android SDK, signs with the
existing `ANDROID_KEYSTORE_*` GitHub Actions secrets, and checks the uploaded
bundle against the Play upload-certificate SHA-1 before publishing the
`medrep-connect-expo-aab` artifact. If the secret key does not match Play,
the job fails rather than uploading a wrongly signed bundle.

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
- Sideload APK pass checkout uses server-priced Razorpay orders and signature verification. These builds show Razorpay only, so an unavailable Play test product cannot obscure the payment action. Builds distributed through Google Play must explicitly set `EXPO_PUBLIC_ANDROID_BILLING_CHANNEL=google_play`; they use Google Play Billing only through `react-native-iap` and `verify-google-play-purchase`, after the package, signing, tester account, and products are configured in Play Console. Razorpay is intentionally not offered in the Play-distributed app for digital pass purchases.
- The ₹5/24-hour single-vacancy purchase uses native Razorpay checkout and the existing create/verify Edge Functions. Rewarded company-name unlocks use AdMob SSV; the client never grants an unlock itself.
- The native administrator login screen is available through the hidden five-tap logo gesture. Admin sign-in retains TOTP MFA (`aal2`) and password recovery. The native Admin Dashboard includes live summary cards, searchable/filterable users, account block/unblock and permanent deletion, account-deletion request review, vacancy management and status actions, billing-plan CRUD/enablement, and support-ticket status/reply tools. Screens use mobile safe-area insets and pull-to-refresh; privileged changes use admin-gated RPCs, RLS or server-only Edge Functions.
- Before using the expanded mobile Admin Dashboard, apply `supabase/admin_mobile_dashboard.sql` after the existing core/admin/billing/support/vacancy migrations, then deploy the `admin-mobile-console` Edge Function and redeploy the updated `admin-delete-user` Edge Function. Account-block enforcement is checked on sign-in/resume and by the server-side vacancy feed. Keep the migration and deployed function in sync.
- Administrator and user account flows remain available; the former employee vacancy login and posting portal have been removed.

## Remaining parity work

This is an active migration, not a completed feature-for-feature replacement. The native admin screens cover an initial subset only; the AI/refund-guidance conversation, notification preferences and native push delivery, full multi-entry profile editor, bulk vacancy/import/download tools, and additional legal/help pages still need complete native parity. Review these before treating the Expo app as the only production client. Google Play publishing still needs a production signing configuration; the CI APK is debug-key signed for installation/testing. The existing Capacitor workflow is manual-only.
