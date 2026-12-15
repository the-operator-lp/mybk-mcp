'use strict';

const { chromium } = require('playwright');
const fs = require('node:fs');
const { loadConfig } = require('../config');

const SPA_ROUTES = {
  timetable: '/app/he-thong-quan-ly/sinh-vien/tkb',
  grades: '/app/he-thong-quan-ly/sinh-vien/ket-qua-hoc-tap',
};
const STUDENT_INFO_PATH = '/api/v1/student/get-student-info';
const API_ORIGIN = 'https://mybk.hcmut.edu.vn';
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

class PlaywrightAuthProvider {
  constructor({ config = loadConfig(), browserType = chromium } = {}) {
    this.config = config;
    this.browserType = browserType;
    this.session = null;
    this.refreshPromise = null;
  }

  async ensureSession() {
    if (this.session) return this.session;
    if (!this.refreshPromise) {
      this.refreshPromise = this.#refresh().finally(() => {
        this.refreshPromise = null;
      });
    }
    return this.refreshPromise;
  }

  invalidate(session = this.session) {
    if (session && this.session !== session) return;
    this.session = null;
  }

  async #refresh() {
    let browser;
    try {
      const executablePath = process.env.CHROME_EXECUTABLE_PATH || (process.platform === 'win32' && fs.existsSync(CHROME_PATH) ? CHROME_PATH : undefined);
      browser = await this.browserType.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
      const context = await browser.newContext();
      const page = await context.newPage();
      const observedApis = { timetable: [], grades: [] };
      let authorization;
      let activeFeature;

      page.on('request', request => {
        const url = new URL(request.url());
        if (url.origin !== API_ORIGIN || !url.pathname.startsWith('/api/')) return;
        const auth = request.headers()['authorization'];
        if (auth && (url.pathname.includes(STUDENT_INFO_PATH) || !authorization)) authorization = auth;
        if (activeFeature && auth && request.method() === 'GET') observedApis[activeFeature].push(url.pathname + url.search);
      });

      await page.goto(`${this.config.baseUrl}/app/login`, { waitUntil: 'domcontentloaded' });
      await page.getByText('Tài khoản HCMUT', { exact: true }).click();
      await page.waitForURL(url => url.hostname === 'sso.hcmut.edu.vn', { timeout: 30000 });
      await page.locator('input[name="username"]').fill(this.config.username);
      await page.locator('input[name="password"]').fill(this.config.password);
      const submit = page.locator('button[type="submit"], input[type="submit"]').first();
      await Promise.all([
        page.waitForURL(url => url.hostname === 'mybk.hcmut.edu.vn', { timeout: 60000 }),
        submit.click(),
      ]);

      await page.goto(`${this.config.baseUrl}/app/`, { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});
      if (!authorization) {
        await page.waitForFunction(() => performance.getEntriesByType('resource').some(entry => entry.name.includes('/api/v1/student/get-student-info')), null, { timeout: 15000 }).catch(() => {});
      }

      for (const [key, route] of Object.entries(SPA_ROUTES)) {
        activeFeature = key;
        await page.goto(`${this.config.baseUrl}${route}`, { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});
      }
      activeFeature = undefined;

      await page.goto(`${this.config.baseUrl}/dkmh/dangKyMonHocForm.action`, { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});

      const cookies = await context.cookies(this.config.baseUrl);
      const dkmhCookies = await context.cookies(`${this.config.baseUrl}/dkmh/`);
      if (!authorization) throw new Error('Could not observe Authorization on an authenticated student info API request.');

      this.session = {
        cookie: cookies.map(cookie => `${cookie.name}=${cookie.value}`).join('; '),
        dkmhCookie: dkmhCookies.map(cookie => `${cookie.name}=${cookie.value}`).join('; '),
        authorization,
        discoveredApis: Object.fromEntries(Object.entries(observedApis).map(([key, urls]) => [key, [...new Set(urls)] ])),
      };
      return this.session;
    } catch (error) {
      if (error.message?.includes('MYBK_USER') || error.message?.includes('SESSION cookie') || error.message?.includes('Authorization')) throw error;
      throw new Error(`MyBK authentication failed: ${error.message}`);
    } finally {
      if (browser) await browser.close();
    }
  }
}

module.exports = { PlaywrightAuthProvider, SPA_ROUTES };
