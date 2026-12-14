import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { isWindows, sessionFixture } from './session-fixture.mjs'

const cli = fileURLToPath(new URL('../dist/cli.mjs', import.meta.url))
const preload = new URL('./auth-api.mjs', import.meta.url).href

function authFixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'vela 登录 '))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const session = sessionFixture(home)
  const stateEnv = isWindows ? { LOCALAPPDATA: home, XDG_STATE_HOME: '' } : { XDG_STATE_HOME: home }
  function run(args, { expired = '', password = '' } = {}) {
    const result = spawnSync(process.execPath, ['--import', preload, cli, ...args, '--json'], {
      env: { ...process.env, ...stateEnv, VELA_TEST_EXPIRED: expired, VELA_TEST_PASSWORD: password },
      encoding: 'utf8',
      timeout: 30_000,
    })
    assert.ifError(result.error)
    assert.ok(result.stdout, result.stderr)
    assert.doesNotMatch(result.stdout + result.stderr, /test-access-token|test-refresh-token|sensitive-detail/)
    if (password === 'retry') assert.match(result.stderr, /请查看网页提示后重试/)
    return JSON.parse(result.stdout)
  }
  return { session, run }
}

test('login defaults to the password form and supports refresh and logout', t => {
  const { session, run } = authFixture(t)
  assert.equal(run(['auth', 'status']).error?.code, 'LOGIN_REQUIRED')
  assert.deepEqual(run(['login']), { ok: true, authenticated: true, account: { nickname: '测试账号' } })
  assert.deepEqual(session.read(), { accessToken: 'test-access-token', refreshToken: 'test-refresh-token' })
  assert.equal(run(['auth', 'status'], { expired: '1' }).authenticated, true)
  assert.deepEqual(session.read(), { accessToken: 'rotated-access-token', refreshToken: 'rotated-refresh-token' })
  if (isWindows) assert.equal(readFileSync(session.path).includes('rotated-refresh-token'), false)

  assert.deepEqual(run(['logout']), { ok: true, authenticated: false })
  assert.equal(existsSync(session.path), false)
  assert.equal(run(['auth', 'status']).error?.code, 'LOGIN_REQUIRED')
})

test('password login allows a retry in Chrome and stores only the verified session', t => {
  const { session, run } = authFixture(t)
  const result = run(['login', '--timeout', '12'], { password: 'retry' })
  assert.deepEqual(result, { ok: true, authenticated: true, account: { nickname: '测试账号' } })
  assert.deepEqual(session.read(), { accessToken: 'test-access-token', refreshToken: 'test-refresh-token' })
  assert.equal(run(['auth', 'status']).authenticated, true)
})

test('failed password login leaves an existing session intact', t => {
  const { session, run } = authFixture(t)
  const prior = { accessToken: 'prior-access', refreshToken: 'prior-refresh' }
  session.write(prior)
  for (const [password, code] of Object.entries({
    timeout: 'LOGIN_TIMEOUT', cancel: 'LOGIN_CANCELLED', incomplete: 'API_ERROR', unverified: 'API_ERROR',
  })) {
    const result = run(['login', '--timeout', '12'], { password })
    assert.equal(result.error?.code, code, password)
    assert.deepEqual(session.read(), prior)
  }
})

test('login rejects the retired browser flag and accepts --password as an alias', t => {
  const { run } = authFixture(t)
  assert.equal(run(['login', '--browser']).error?.code, 'INVALID_USAGE')
  assert.equal(run(['login', '--password']).authenticated, true)
})

test('password flag rejects inline credentials without echoing them', t => {
  const { run } = authFixture(t)
  assert.equal(run(['login', '--password=sensitive-detail']).error?.code, 'INVALID_USAGE')
  assert.equal(run(['login', '--password', 'sensitive-detail']).error?.code, 'INVALID_USAGE')
})
