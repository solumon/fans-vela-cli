import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import lockfile from 'proper-lockfile'
import { asObject, CliError, parseSession, type Session } from './vela.js'
import { protectWindowsData } from './windows-dpapi.js'

const isWindows = process.platform === 'win32'
const xdgStateHome = process.env.XDG_STATE_HOME
const stateHome = isWindows ? process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local') : homedir()
const stateDir = join(xdgStateHome || stateHome, '.vela')
const sessionPath = join(stateDir, isWindows ? 'auth.dpapi' : 'auth.json')
const legacyDir = join(xdgStateHome || join(homedir(), '.local', 'state'), 'vela-cli')
const legacyPath = join(legacyDir, 'session.json')

async function statIfExists(path: string) {
  try {
    return await lstat(path)
  } catch (error) {
    if (asObject(error).code !== 'ENOENT') throw error
  }
}

async function hasLegacySession() {
  if (isWindows) return false
  const legacyDirInfo = await statIfExists(legacyDir)
  if (!legacyDirInfo?.isDirectory() || (legacyDirInfo.mode & 0o077) !== 0) return false

  const legacyInfo = await statIfExists(legacyPath)
  return legacyInfo?.isFile() && (legacyInfo.mode & 0o077) === 0
}

async function migrateLegacySession() {
  if (!await statIfExists(sessionPath) && await hasLegacySession()) {
    await rename(legacyPath, sessionPath)
  }
}

export async function withSessionLock<T>(action: () => Promise<T>): Promise<T> {
  await mkdir(stateDir, { mode: 0o700, recursive: true })
  const info = await lstat(stateDir)
  if (!info.isDirectory() || (!isWindows && (info.mode & 0o077) !== 0)) {
    throw new CliError('LOCAL_STATE_ERROR', 'VELA CLI 的会话目录必须是仅当前用户可访问的本地目录。')
  }
  const release = await lockfile.lock(stateDir, {
    retries: { retries: 5, minTimeout: 250, maxTimeout: 1_000 },
    stale: 60_000,
    onCompromised: () => {
      // Stop before any other process can be left with stale refresh credentials.
      process.stdout.write(JSON.stringify({
        ok: false, error: { code: 'LOCAL_STATE_ERROR', message: '本地会话锁已失效，请重试。' },
      }) + '\n')
      process.exit(1)
    },
  }).catch(() => {
    throw new CliError('LOCAL_STATE_ERROR', 'VELA CLI 的本地会话暂时不可用，请稍后重试。')
  })
  try {
    await migrateLegacySession().catch(() => {
      throw new CliError('LOCAL_STATE_ERROR', `无法将旧的 VELA 会话迁移到 ${sessionPath}，请检查文件和目录权限。`)
    })
    return await action()
  } finally {
    await release()
  }
}

export async function loadSession(): Promise<Session> {
  try {
    const info = await lstat(sessionPath)
    if (!info.isFile() || (!isWindows && (info.mode & 0o077) !== 0)) {
      throw new CliError('LOCAL_STATE_ERROR', 'VELA CLI 的会话文件权限异常，请重新运行 vela login。')
    }
    const contents = await readFile(sessionPath)
    const json = isWindows ? protectWindowsData('Unprotect', contents) : contents
    const raw: unknown = JSON.parse(json.toString('utf8'))
    const session = parseSession(raw)
    if (session) return session
  } catch (error) {
    if (asObject(error).code === 'ENOENT') {
      throw new CliError('LOGIN_REQUIRED', '请先运行 vela login 在 Chrome 中使用账号密码登录。')
    }
    if (error instanceof CliError) throw error
  }
  throw new CliError('LOCAL_STATE_ERROR', '无法读取 VELA CLI 的本地会话，请重新运行 vela login。')
}

export async function clearSession() {
  try {
    // A legacy copy must not reappear as the active session after logout.
    if (await hasLegacySession()) await rm(legacyPath, { force: true })
    await rm(sessionPath, { force: true })
  } catch {
    throw new CliError('LOCAL_STATE_ERROR', 'VELA 已退出登录，但无法清除本地会话，请检查会话目录后重试。')
  }
}

export async function saveSession(session: Session) {
  let contents: Buffer = Buffer.from(JSON.stringify(session))
  if (isWindows) {
    try {
      contents = protectWindowsData('Protect', contents)
    } catch {
      throw new CliError('LOCAL_STATE_ERROR', 'Windows 无法加密 VELA 会话，请检查系统自带的 Windows PowerShell 是否可用。')
    }
  }
  const temp = join(stateDir, 'session-' + randomUUID() + '.tmp')
  try {
    await writeFile(temp, contents, { mode: 0o600, flag: 'wx' })
    await rename(temp, sessionPath)
  } finally {
    await rm(temp, { force: true })
  }
}
