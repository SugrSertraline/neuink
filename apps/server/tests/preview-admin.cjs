// Local, read-only visual fixture. Never serves application data or connects to a database.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '../src/main/resources/static/admin');
const gib = 1024 ** 3;
const names = [
  'neuink.admin',
  'lin.yu',
  'chen_wei',
  'wen.zhou',
  'lab.reader',
  'luo_yi',
  'ning.zhao',
  'xu_chen',
];
const users = names.map((username, i) => ({
  username,
  id: String(i + 1).repeat(64),
  admin: i === 0,
  disabled: i === 4,
  last_login_at: i === 6 ? null : Math.floor(Date.now() / 1000) - 22000 * i,
  session_count: [3, 1, 2, 2, 0, 1, 0, 2][i],
  device_count: [2, 1, 1, 2, 0, 1, 0, 1][i],
  used_bytes: Math.round([5.42, 1.36, 0.14, 0.65, 0.28, 1.42, 0, 0.53][i] * gib),
  quota: (i === 0 ? 10 : 2) * gib,
}));
const fixture = {
  session: { csrf: 'demo', account: { username: '只读预览' } },
  users,
  registration: { registered: 7, max_accounts: 100 },
  backup: { state: 'not_configured' },
  audit: [
    {
      id: 2,
      actor: users[0].id,
      subject: users[2].id,
      action: 'quota_changed',
      occurred_at: Math.floor(Date.now() / 1000) - 1800,
    },
  ],
  devices: [
    {
      device_name: '研究室电脑',
      user_agent: 'Windows Chrome/130',
      last_seen_at: Math.floor(Date.now() / 1000) - 60,
    },
  ],
  files: { items: [], next: '' },
  storage: { file_bytes: gib, used_bytes: gib },
};
http
  .createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const file = url.pathname === '/admin/' ? 'index.html' : url.pathname.slice('/admin/'.length);
    res.setHeader('Cache-Control', 'no-store');
    if (
      req.method === 'GET' &&
      url.pathname.startsWith('/admin/') &&
      ['index.html', 'admin.js', 'admin.css'].includes(file)
    ) {
      const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css' };
      res.setHeader('Content-Type', mime[file.split('.').at(-1)] + '; charset=utf-8');
      res.end(fs.readFileSync(path.join(root, file)));
      return;
    }
    const key = url.pathname.split('/').at(-1);
    const exists = req.method === 'GET' && Object.hasOwn(fixture, key);
    res.writeHead(exists ? 200 : 405, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(exists ? fixture[key] : { error: 'preview_only' }));
  })
  .listen(14548, '127.0.0.1');
