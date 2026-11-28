// Prueba de latencia: node infra/scripts/bench.mjs [http://127.0.0.1:3000/api] (API con THROTTLE_LIMIT alto)
const B = process.argv[2] ?? 'http://127.0.0.1:3000/api';
const login = await (await fetch(`${B}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'distribuidor@vendeya.demo', password: 'VendeYa-Demo-2026' }) })).json();
const H = { Authorization: `Bearer ${login.accessToken}` };
const targets = [
  ['GET /public/stores/el-surtidor', `${B}/public/stores/el-surtidor`, {}],
  ['GET /public/stores/:slug/products', `${B}/public/stores/el-surtidor/products`, {}],
  ['GET /public/... ?q=pola', `${B}/public/stores/el-surtidor/products?q=pola`, {}],
  ['GET /products', `${B}/products`, H],
  ['GET /inventory/stock', `${B}/inventory/stock`, H],
  ['GET /orders', `${B}/orders`, H],
  ['GET /chat/conversations', `${B}/chat/conversations`, H],
  ['GET /reports/dashboard', `${B}/reports/dashboard`, H],
];
for (const [name, url, headers] of targets) {
  const times = []; let errors = 0;
  const N = 200, C = 20;
  let i = 0;
  await Promise.all(Array.from({ length: C }, async () => {
    while (i < N) { i++; const t = performance.now(); const r = await fetch(url, { headers }); await r.arrayBuffer(); if (!r.ok) errors++; times.push(performance.now() - t); }
  }));
  times.sort((a, b) => a - b);
  const p = (q) => times[Math.floor(q * (times.length - 1))].toFixed(1);
  console.log(`${name.padEnd(36)} n=${N} c=${C}  p50=${p(0.5)}ms  p95=${p(0.95)}ms  p99=${p(0.99)}ms  errores=${errors}`);
}
