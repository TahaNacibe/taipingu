// Builds a debug APK of the game from the same code as the desktop/web version.
//
//   bun run android:apk
//
// Needs JDK 21 and the Android SDK (installing Android Studio gives you both;
// ANDROID_HOME or android/local.properties must point at the SDK).
import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const win = process.platform === 'win32'

function run(cmd, args, cwd = root) {
  const result = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: win })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

run('node', ['scripts/build-www.mjs'])
run('npx', ['cap', 'sync', 'android'])
run(win ? 'gradlew.bat' : './gradlew', ['assembleDebug'], join(root, 'android'))

console.log('\nAPK ready: android/app/build/outputs/apk/debug/app-debug.apk')
