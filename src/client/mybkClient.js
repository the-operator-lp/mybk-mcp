'use strict';

const { BASE_URL } = require('../config');

class MyBKClient {
  constructor({ authProvider, timeoutMs = 20000, fetchImpl = globalThis.fetch } = {}) {
    if (!authProvider) throw new Error('authProvider is required.');
    this.authProvider = authProvider;
    this.baseUrl = BASE_URL;
    this.timeoutMs = timeoutMs;
    this.fetchImpl = fetchImpl;
  }

  async get(path) {
    return this.#apiRequest(path, 'GET');
  }

  async post(path, body = {}) {
    return this.#apiRequest(path, 'POST', body);
  }

  async #apiRequest(path, method, body) {
    const url = this.#resolveApiUrl(path);
    let attempt = await this.#fetch(url, method, body);
    if (this.#isExpiredSession(attempt.response)) {
      this.authProvider.invalidate(attempt.session);
      attempt = await this.#fetch(url, method, body);
    }
    return this.#readJson(attempt.response);
  }

  async dkmhGet(path) {
    return this.#dkmhRequest(path, 'GET');
  }

  async dkmhPost(path, params = {}) {
    const body = new URLSearchParams(params).toString();
    return this.#dkmhRequest(path, 'POST', body);
  }

  async #dkmhRequest(path, method, body) {
    if (typeof path !== 'string' || !path.startsWith('/dkmh/')) {
      throw new Error('DKMH paths must begin with /dkmh/.');
    }
    const url = new URL(path, this.baseUrl);
    let attempt = await this.#fetchDkmh(url, method, body);
    if (this.#isExpiredSession(attempt.response)) {
      this.authProvider.invalidate(attempt.session);
      attempt = await this.#fetchDkmh(url, method, body);
    }
    const text = await attempt.response.text();
    if (!attempt.response.ok) {
      throw new Error(`DKMH returned HTTP ${attempt.response.status}: ${text.slice(0, 300)}`);
    }
    return text;
  }

  async #fetchDkmh(url, method, body) {
    const session = await this.authProvider.ensureSession();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const headers = {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        Cookie: session.dkmhCookie || session.cookie,
      };
      if (method === 'POST') {
        headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
      }
      const response = await this.fetchImpl(url, {
        method,
        redirect: 'manual',
        signal: controller.signal,
        headers,
        ...(body !== undefined ? { body } : {}),
      });
      return { response, session };
    } catch (error) {
      if (error.name === 'AbortError') throw new Error(`DKMH request timed out after ${this.timeoutMs} ms.`);
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  #resolveApiUrl(path) {
    if (typeof path !== 'string' || !path.startsWith('/api/')) {
      throw new Error('MyBK API paths must be relative paths beginning with /api/.');
    }
    const url = new URL(path, this.baseUrl);
    if (url.origin !== this.baseUrl || !url.pathname.startsWith('/api/')) {
      throw new Error('Only MyBK /api/ paths are allowed.');
    }
    return url;
  }

  async #fetch(url, method = 'GET', body) {
    const session = await this.authProvider.ensureSession();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const headers = {
        Accept: 'application/json, text/plain, */*',
        Cookie: session.cookie,
        Authorization: session.authorization,
      };
      const init = {
        method,
        redirect: 'manual',
        signal: controller.signal,
        headers,
      };
      if (method !== 'GET' && body !== undefined) {
        headers['Content-Type'] = 'application/json';
        init.body = typeof body === 'string' ? body : JSON.stringify(body);
      }
      const response = await this.fetchImpl(url, init);
      return { response, session };
    } catch (error) {
      if (error.name === 'AbortError') throw new Error(`MyBK request timed out after ${this.timeoutMs} ms.`);
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  #isExpiredSession(response) {
    if (response.status === 401) return true;
    if (response.status < 300 || response.status >= 400) return false;
    const location = response.headers.get('location');
    if (!location) return false;
    try {
      return new URL(location, this.baseUrl).pathname.toLowerCase().includes('/login');
    } catch {
      return false;
    }
  }

  async #readJson(response) {
    const body = await response.text();
    if (!response.ok) {
      throw new Error(`MyBK API returned HTTP ${response.status}${body ? `: ${body.slice(0, 300)}` : ''}`);
    }
    try {
      return JSON.parse(body);
    } catch {
      throw new Error(`MyBK API returned invalid JSON (HTTP ${response.status}).`);
    }
  }
}

module.exports = { MyBKClient };
