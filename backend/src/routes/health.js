import { Router } from 'express';
import { db } from '../db/connection.js';

const r = Router();

r.get('/health', (req, res) => {
  res.json({ status: 'ok', uptime: process.uptime() });
});

r.get('/ready', (req, res, next) => {
  try {
    db.prepare('SELECT 1').get();
    res.json({ status: 'ready' });
  } catch (e) {
    next(e);
  }
});

export default r;

