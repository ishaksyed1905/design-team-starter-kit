// Puts the site behind a password page. Each pull request gets its own copy (see .github/workflows/pull-request.yml).
const NAME = __NAME_JSON__;
const COOKIE = 'preview_gate';
const THIRTY_DAYS = 60 * 60 * 24 * 30;

async function tokenFor(password) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`preview:${password}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const page = (wrong) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex,nofollow"><title>${escape(NAME)} · Design preview</title>
<style>*{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#f3f3f1;font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#1c1c1a}
form{width:min(360px,calc(100vw - 32px));background:#fff;border-radius:20px;padding:28px 24px;box-shadow:0 10px 30px rgba(0,0,0,.06)}
h1{font-size:22px;font-weight:600;margin:0 0 4px}p{margin:0 0 20px;color:#5f5f5a;font-size:14px}
input{width:100%;height:48px;border:1px solid rgba(29,36,51,.15);border-radius:12px;padding:0 14px;font:inherit;background:#fff}
input:focus{outline:2px solid #1c1c1a;outline-offset:1px}button{margin-top:12px;width:100%;height:48px;border:0;border-radius:999px;background:#1c1c1a;color:#fff;font:inherit;font-weight:600;cursor:pointer}
.err{color:#a3332a;font-size:14px;margin:10px 0 0}</style></head><body>
<form method="post"><h1>${escape(NAME)}</h1><p>Design preview. Enter the password to continue.</p>
<label for="pw" style="position:absolute;left:-9999px">Password</label><input id="pw" name="password" type="password" autocomplete="current-password" autofocus required>
${wrong ? '<p class="err" role="alert">That password is not right. Try again.</p>' : ''}<button type="submit">Open</button></form></body></html>`;

const html = (body, status) =>
  new Response(body, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow, noarchive',
    },
  });

export default {
  async fetch(req, env) {
    // Without a password nobody gets in, not even with the word "undefined".
    if (!env.SITE_PASSWORD) return html('This preview has no password yet, so it is closed.', 503);

    const url = new URL(req.url);
    if (url.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n');

    const want = await tokenFor(env.SITE_PASSWORD);
    const cookies = (req.headers.get('cookie') || '').split(/;\s*/);
    if (cookies.includes(`${COOKIE}=${want}`)) {
      const res = await env.ASSETS.fetch(req);
      if (!(res.headers.get('content-type') || '').includes('text/html')) return res;
      const headers = new Headers(res.headers);
      headers.set('cache-control', 'no-store');
      return new Response(res.body, { status: res.status, headers });
    }

    if (req.method !== 'POST') return html(page(false), 401);

    const form = await req.formData().catch(() => null);
    if ((await tokenFor(String(form?.get('password') ?? ''))) !== want) return html(page(true), 401);
    return new Response(null, {
      status: 303,
      headers: {
        // one leading slash only: "//other.site" would leave this site
        location: url.pathname.replace(/^\/+/, '/') + url.search,
        'set-cookie': `${COOKIE}=${want}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${THIRTY_DAYS}`,
      },
    });
  },
};
