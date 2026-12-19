import express from 'express';

const app = express();
app.use(express.json());

const calls = [];
const settledCharges = new Map();
let chargeSeq = 0;

app.post('/charge', async (req, res) => {
  const mode = req.get('X-Stub-Mode') || req.query.mode || process.env.STUB_MODE || 'ok';
  const idempotencyKey = req.get('Idempotency-Key') || req.body?.idempotency_key || '';
  const amountCents = req.body?.amount_cents;

  calls.push({
    body: req.body,
    headers: req.headers,
    query: req.query,
    mode,
    timestamp: new Date().toISOString(),
  });

  if (idempotencyKey && settledCharges.has(idempotencyKey)) {
    const existing = settledCharges.get(idempotencyKey);
    if (existing.amount_cents !== amountCents) {
      return res.status(409).json({
        ok: false,
        error: 'Idempotency-Key reused with different operation payload',
      });
    }
    return res.json({ ok: true, reference: existing.reference });
  }

  if (mode === 'slow' || mode.startsWith('slow:')) {
    const delay = mode.includes(':') ? Number(mode.split(':')[1]) : 10000;
    await new Promise(r => setTimeout(r, delay));
  }

  if (mode === 'fail500') {
    return res.status(500).json({ error: 'Stub simulated internal payment gateway error' });
  }

  if (mode === 'decline') {
    return res.status(402).json({ ok: false, message: 'Card declined' });
  }

  if (mode === 'badjson') {
    return res.type('application/json').status(200).send('{"ok": true, "reference": ');
  }

  if (mode === 'reset') {
    return req.socket.destroy();
  }

  chargeSeq += 1;
  const reference = `stub_pay_${Date.now()}_${chargeSeq}`;
  if (idempotencyKey) {
    settledCharges.set(idempotencyKey, { reference, amount_cents: amountCents });
  }

  res.json({
    ok: true,
    reference,
  });
});

app.get('/calls', (req, res) => {
  res.json(calls);
});

app.post('/clear', (req, res) => {
  calls.length = 0;
  settledCharges.clear();
  chargeSeq = 0;
  res.status(204).end();
});

const port = process.env.PORT || 5101;
app.listen(port, () => {
  console.log(`Payment Stub running on port ${port}`);
});
