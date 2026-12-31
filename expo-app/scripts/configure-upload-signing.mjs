import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const gradlePath = resolve('android/app/build.gradle')
let gradle = await readFile(gradlePath, 'utf8')
const signingConfigsStart = gradle.indexOf('signingConfigs {')
const debugConfigStart = gradle.indexOf('debug {', signingConfigsStart)
const buildTypesStart = gradle.indexOf('buildTypes {')
if (signingConfigsStart < 0 || debugConfigStart < 0 || buildTypesStart < 0) {
  throw new Error('Generated Android Gradle file has no recognized signing/build-types blocks.')
}
if (gradle.includes('android-release-upload-signing')) {
  console.log('Expo release signing is already configured.')
  process.exit(0)
}

gradle = `${gradle.slice(0, debugConfigStart)}release { // android-release-upload-signing
            storeFile file(System.getenv('ANDROID_KEYSTORE_PATH'))
            storePassword System.getenv('ANDROID_KEYSTORE_PASSWORD')
            keyAlias System.getenv('ANDROID_KEY_ALIAS')
            keyPassword System.getenv('ANDROID_KEY_PASSWORD')
        }
        ${gradle.slice(debugConfigStart)}`

const releaseBuildStart = gradle.indexOf('release {', buildTypesStart)
const releaseDebugSigning = gradle.indexOf('signingConfig signingConfigs.debug', releaseBuildStart)
if (releaseBuildStart < 0 || releaseDebugSigning < 0) {
  throw new Error('Could not find Expo release build type using debug signing.')
}
gradle = `${gradle.slice(0, releaseDebugSigning)}signingConfig signingConfigs.release${gradle.slice(releaseDebugSigning + 'signingConfig signingConfigs.debug'.length)}`
await writeFile(gradlePath, gradle)
console.log('Configured Expo release bundle to use the CI upload keystore.')
