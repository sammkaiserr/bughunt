import { createApp } from '../backend/src/app.js';
import { db } from '../backend/src/db/connection.js';

const base = process.env.API_URL || 'http://localhost:5000';
const email = `smoke-${Date.now()}@example.test`;

let serverInstance = null;
let stubServerInstance = null;

async function ensureServices() {
  // 1. Ensure Payment Stub is available
  try {
    await fetch('http://localhost:5101/calls');
  } catch {
    const express = (await import('express')).default;
    const sApp = express();
    sApp.use(express.json());
    sApp.post('/charge', (req, res) =>
      res.json({ ok: true, reference: `smoke_pay_${Date.now()}` })
    );
    await new Promise(resolve => {
      stubServerInstance = sApp.listen(5101, resolve);
    });
  }

  // 2. Ensure TaskShop API server is available
  try {
    const res = await fetch(`${base}/health`);
    if (res.ok) return;
  } catch {}

  const app = createApp();
  await new Promise(resolve => {
    serverInstance = app.listen(5000, resolve);
  });
}

async function call(path, opts = {}) {
  const r = await fetch(base + path, {
    ...opts,
    headers: { 'content-type': 'application/json', ...(opts.headers || {}) },
  });
  const d = r.status === 204 ? null : await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${path}: ${r.status} ${JSON.stringify(d)}`);
  return d;
}

try {
  await ensureServices();

  const reg = await call('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, password: 'Password123!', name: 'Smoke Test User' }),
  });

  const h = { Authorization: `Bearer ${reg.accessToken}` };

  await call('/api/cart/items', {
    method: 'POST',
    headers: h,
    body: JSON.stringify({ productId: 3, quantity: 1 }),
  });

  const order = await call('/api/orders', {
    method: 'POST',
    headers: { ...h, 'Idempotency-Key': `smoke-${Date.now()}` },
    body: '{}',
  });

  console.log(`PASS: registered, carted and checked out order #${order.order.id}`);
} catch (e) {
  console.error('FAIL:', e.message);
  process.exitCode = 1;
} finally {
  if (serverInstance) {
    await new Promise(resolve => serverInstance.close(resolve));
    try {
      db.close();
    } catch {}
  }
  if (stubServerInstance) {
    await new Promise(resolve => stubServerInstance.close(resolve));
  }
}
