import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')
const sql = await read('supabase/user_app_presence.sql')
const app = await read('expo-app/App.tsx')
const edge = await read('supabase/functions/admin-mobile-console/index.ts')
const admin = await read('expo-app/AdminPortal.native.tsx')

assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.user_app_presence/, 'presence is stored separately from optional GPS sharing')
assert.match(sql, /user_id uuid PRIMARY KEY[\s\S]*is_online boolean[\s\S]*last_seen_at timestamptz/, 'only the latest app-open status is kept for each account')
assert.match(sql, /CREATE POLICY user_app_presence_update_own[\s\S]*auth\.uid\(\)/, 'users can update only their own presence row')
assert.match(sql, /purge-stale-user-app-presence[\s\S]*interval ''90 seconds''/, 'stale app presence is automatically deleted')
assert.match(app, /from\('user_app_presence'\)\.upsert/, 'the app sends an online heartbeat independent of location permission')
assert.match(app, /AppState\.addEventListener\('change', \(nextState\) => writePresence\(nextState === 'active'\)\)/, 'foreground/background transitions toggle app presence')
assert.match(app, /setInterval\(\(\) => \{\s*if \(AppState\.currentState === 'active'\) writePresence\(true\)\s*\}, 30_000\)/, 'foreground sessions refresh presence every 30 seconds')
assert.match(edge, /from\('user_app_presence'\)[\s\S]*eq\('is_online', true\)[\s\S]*gte\('last_seen_at', cutoff\)/, 'admin presence only includes fresh foreground app sessions')
assert.match(edge, /\.in\('user_id', onlineIds\)/, 'GPS coordinates remain limited to currently online users who shared location')
assert.match(admin, /Users online now[\s\S]*Object\.keys\(onlinePresence\)\.length[\s\S]*Signed-in app open in foreground/, 'overview count means app sessions, not location opt-ins')
assert.match(admin, /Online now · Location not shared/, 'users without GPS permission still appear online')

console.log('user presence: foreground heartbeat independent of GPS permission, admin online count, and stale cleanup passed')
