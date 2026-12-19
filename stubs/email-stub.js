import express from 'express';

const app = express();
app.use(express.json());

const calls = [];

app.post('/send', async (req, res) => {
  const mode = req.get('X-Stub-Mode') || req.query.mode || process.env.STUB_MODE || 'ok';
  calls.push({
    body: req.body,
    headers: req.headers,
    query: req.query,
    mode,
    timestamp: new Date().toISOString(),
  });

  if (mode === 'slow' || mode.startsWith('slow:')) {
    const delay = mode.includes(':') ? Number(mode.split(':')[1]) : 10000;
    await new Promise(r => setTimeout(r, delay));
  }

  if (mode === 'fail500') {
    return res.status(500).json({ ok: false, error: 'Email service failure' });
  }

  if (mode === 'badjson') {
    return res.type('application/json').status(200).send('{"ok": ');
  }

  if (mode === 'reset') {
    return req.socket.destroy();
  }

  res.json({ ok: true });
});

app.get('/calls', (req, res) => {
  res.json(calls);
});

app.post('/clear', (req, res) => {
  calls.length = 0;
  res.status(204).end();
});

const port = process.env.PORT || 5102;
app.listen(port, () => {
  console.log(`Email Stub running on port ${port}`);
});
