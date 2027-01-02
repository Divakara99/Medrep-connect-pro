import Constants from 'expo-constants'

/** Read the version and Android build number from the Expo config shipped in this binary. */
export const APP_VERSION = Constants.expoConfig?.version ?? Constants.nativeAppVersion ?? '1.1.4'
export const APP_VERSION_CODE = Constants.expoConfig?.android?.versionCode ?? 33
export const APP_VERSION_LABEL = `v${APP_VERSION} · build ${APP_VERSION_CODE}`
