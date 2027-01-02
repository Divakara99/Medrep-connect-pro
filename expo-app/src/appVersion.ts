import Constants from 'expo-constants'

/** Human-readable release version only; never expose Android build metadata. */
export const APP_VERSION = Constants.expoConfig?.version ?? Constants.nativeAppVersion ?? '0.0.0'
export const APP_VERSION_LABEL = `Version ${APP_VERSION}`
