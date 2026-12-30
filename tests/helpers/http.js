'use strict';
/** کلاینت HTTP ساده با cookie jar برای تست‌های یکپارچه. */
class Client {
  constructor(base) {
    this.base = base;
    this.cookies = new Map();
  }

  _cookieHeader() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  _store(res) {
    const set = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const line of set) {
      const [pair] = line.split(';');
      const i = pair.indexOf('=');
      const k = pair.slice(0, i).trim();
      const v = pair.slice(i + 1).trim();
      if (!v || /1970|Max-Age=0/i.test(line)) this.cookies.delete(k);
      else this.cookies.set(k, v);
    }
  }

  async request(method, path, { form, json, headers = {} } = {}) {
    const h = { ...headers };
    if (this.cookies.size) h.cookie = this._cookieHeader();
    let body;
    if (form) {
      h['content-type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(form).toString();
    }
    if (json) {
      h['content-type'] = 'application/json';
      body = JSON.stringify(json);
    }
    const res = await fetch(this.base + path, { method, headers: h, body, redirect: 'manual' });
    this._store(res);
    const text = await res.text();
    return {
      status: res.status,
      headers: res.headers,
      location: res.headers.get('location'),
      text,
      json: () => JSON.parse(text),
    };
  }

  get(p, o) { return this.request('GET', p, o); }

  post(p, o) { return this.request('POST', p, o); }

  async csrf(path) {
    const r = await this.get(path);
    const m = r.text.match(/name="_csrf" value="([^"]+)"/);
    if (!m) throw new Error(`csrf not found on ${path} (status ${r.status})`);
    return m[1];
  }
}

module.exports = { Client };
