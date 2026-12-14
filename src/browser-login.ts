import { CliError, loginPage, parseSession, passwordLoginUrl, unwrap, type Session } from './vela.js'
import type { Page } from 'playwright'
import type { TerminalUi } from './terminal-ui.js'

async function showPasswordForm(page: Page, terminal: TerminalUi) {
  await page.getByRole('tab', { name: '账号密码登录', exact: true }).click({ timeout: 15_000 }).catch(error => {
    if (page.isClosed()) throw error
    throw new CliError('LOGIN_UNAVAILABLE', 'VELA 账号密码登录面板未能加载，请检查网络或网页是否有变化。')
  })
  terminal.stop()
  process.stderr.write('请在打开的 Chrome 窗口中输入 VELA 账号和密码，点击登录并按提示手动完成滑块验证。\n')
  terminal.wait('等待账号密码登录')
}

async function waitForLogin(page: Page, timeoutSeconds: number, terminal: TerminalUi) {
  const deadline = Date.now() + timeoutSeconds * 1_000
  while (true) {
    const response = await page.waitForResponse(
      response => response.url() === passwordLoginUrl && response.request().method() === 'POST',
      { timeout: Math.max(1, deadline - Date.now()) },
    )
    const payload: unknown = await response.json().catch(() => undefined)
    try {
      const session = parseSession(unwrap(payload, response.status(), 'login'))
      if (!session) throw new CliError('API_ERROR', 'VELA 未返回完整的登录会话。')
      return session
    } catch (error) {
      if (!(error instanceof CliError) || error.code !== 'LOGIN_REJECTED') throw error
      // Let the user correct the form in the same window without extending the timeout.
      terminal.stop()
      process.stderr.write(error.message + '\n')
      terminal.wait('等待重新登录')
    }
  }
}

export async function browserLogin(timeoutSeconds: number, terminal: TerminalUi): Promise<Session> {
  const { chromium, errors } = await import('playwright')
  const browser = await chromium.launch({ channel: 'chrome', headless: false }).catch(() => {
    throw new CliError('BROWSER_UNAVAILABLE', '无法启动 Chrome，请确认本机已安装 Google Chrome。')
  })
  let page: Page | undefined
  try {
    page = await browser.newPage()
    await page.goto(loginPage, { waitUntil: 'domcontentloaded', timeout: 30_000 }).catch(error => {
      if (page?.isClosed()) throw error
      throw new CliError('NETWORK_ERROR', 'Chrome 未能打开 VELA 登录页，请检查网络后重试。')
    })
    // Listen before selecting the tab so even a fast authorization is captured.
    const [session] = await Promise.all([
      waitForLogin(page, timeoutSeconds, terminal),
      showPasswordForm(page, terminal),
    ])
    return session
  } catch (error) {
    if (error instanceof CliError) throw error
    if (error instanceof errors.TimeoutError) {
      throw new CliError('LOGIN_TIMEOUT', '等待账号密码登录超时，请重新运行 vela login。')
    }
    if (page?.isClosed() || !browser.isConnected()) {
      throw new CliError('LOGIN_CANCELLED', '登录窗口已关闭，请重新运行 vela login。')
    }
    throw new CliError('BROWSER_ERROR', '登录过程中 Chrome 连接中断，请重试。')
  } finally {
    await browser.close().catch(() => {})
  }
}
