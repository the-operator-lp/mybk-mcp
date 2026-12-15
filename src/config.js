'use strict';

const BASE_URL = 'https://mybk.hcmut.edu.vn';

function loadConfig(env = process.env) {
  const username = env.MYBK_USER;
  const password = env.MYBK_PASS;
  if (!username || !password) {
    throw new Error('Set MYBK_USER and MYBK_PASS before using MyBK tools.');
  }
  return { username, password, baseUrl: BASE_URL };
}

module.exports = { BASE_URL, loadConfig };
