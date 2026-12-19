import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { z } from 'zod';
import { db } from '../db/connection.js';
import { config } from '../config.js';
import { auth } from '../middleware/auth.js';
import { loginLimiter } from '../middleware/rateLimit.js';
import { HttpError } from '../utils/httpError.js';
import { accessToken, refreshToken, hashToken } from '../services/tokenService.js';
import { sendEmail } from '../services/emailClient.js';

const r = Router();
const now = () => new Date().toISOString();

const cookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: config.NODE_ENV === 'production',
  path: '/api/auth',
};

const registerSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(8),
  name: z.string().trim().min(1).max(100),
});

r.post('/register', (req, res, next) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid registration details', parsed.error.flatten()));
  }

  const { email, password, name } = parsed.data;
  const hash = bcrypt.hashSync(password, 10);
  const t = now();

  try {
    const tx = db.transaction(() => {
      const info = db
        .prepare("INSERT INTO users(email,password_hash,name,role,created_at) VALUES(?,?,?,'user',?)")
        .run(email, hash, name, t);

      const userId = info.lastInsertRowid;
      db.prepare('INSERT INTO carts(user_id,created_at) VALUES(?,?)').run(userId, t);

      const rt = refreshToken();
      const expiresAt = new Date(Date.now() + config.REFRESH_TTL_DAYS * 86400000).toISOString();
      db.prepare('INSERT INTO refresh_tokens(user_id,token_hash,expires_at) VALUES(?,?,?)').run(
        userId,
        hashToken(rt),
        expiresAt
      );

      const user = db.prepare('SELECT id,email,name,role FROM users WHERE id=?').get(userId);
      return { user, rt };
    });

    const { user, rt } = tx();
    res
      .cookie('refreshToken', rt, { ...cookieOptions, maxAge: config.REFRESH_TTL_DAYS * 86400000 })
      .status(201)
      .json({ user, accessToken: accessToken(user) });
  } catch (e) {
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE' || e.message?.includes('UNIQUE')) {
      return next(new HttpError(409, 'EMAIL_EXISTS', 'Email already registered'));
    }
    next(e);
  }
});

r.post('/login', loginLimiter, (req, res, next) => {
  const parsed = z.object({
    email: z.string().trim().email(),
    password: z.string(),
  }).safeParse(req.body);

  if (!parsed.success) {
    return next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid credentials format'));
  }

  const { email, password } = parsed.data;
  const row = db.prepare('SELECT * FROM users WHERE email=? COLLATE NOCASE').get(email);

  if (!row || !bcrypt.compareSync(password, row.password_hash)) {
    return next(new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password'));
  }

  const user = { id: row.id, email: row.email, name: row.name, role: row.role };
  const rt = refreshToken();
  const expiresAt = new Date(Date.now() + config.REFRESH_TTL_DAYS * 86400000).toISOString();

  db.prepare('INSERT INTO refresh_tokens(user_id,token_hash,expires_at) VALUES(?,?,?)').run(
    user.id,
    hashToken(rt),
    expiresAt
  );

  res
    .cookie('refreshToken', rt, { ...cookieOptions, maxAge: config.REFRESH_TTL_DAYS * 86400000 })
    .json({ user, accessToken: accessToken(user) });
});

r.post('/refresh', (req, res, next) => {
  const token = req.cookies?.refreshToken;
  if (!token) {
    return next(new HttpError(401, 'UNAUTHORIZED', 'Refresh token missing'));
  }

  const hashed = hashToken(token);
  const t = now();

  const rotateTx = db.transaction(() => {
    const row = db.prepare('SELECT * FROM refresh_tokens WHERE token_hash=?').get(hashed);
    if (!row) {
      return { error: 'invalid' };
    }

    if (row.revoked_at !== null) {
      // Replay detected: revoke all active refresh tokens for this user
      db.prepare('UPDATE refresh_tokens SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL').run(
        t,
        row.user_id
      );
      return { error: 'replayed' };
    }

    if (Date.parse(row.expires_at) <= Date.now()) {
      return { error: 'expired' };
    }

    const revoked = db
      .prepare('UPDATE refresh_tokens SET revoked_at=? WHERE id=? AND revoked_at IS NULL')
      .run(t, row.id);

    if (revoked.changes !== 1) {
      db.prepare('UPDATE refresh_tokens SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL').run(
        t,
        row.user_id
      );
      return { error: 'replayed' };
    }

    const user = db.prepare('SELECT id,email,name,role FROM users WHERE id=?').get(row.user_id);
    if (!user) {
      return { error: 'invalid' };
    }

    const newRt = refreshToken();
    const expiresAt = new Date(Date.now() + config.REFRESH_TTL_DAYS * 86400000).toISOString();
    db.prepare('INSERT INTO refresh_tokens(user_id,token_hash,expires_at) VALUES(?,?,?)').run(
      row.user_id,
      hashToken(newRt),
      expiresAt
    );

    return { user, newRt };
  });

  const outcome = rotateTx();
  if (outcome.error) {
    return next(new HttpError(401, 'UNAUTHORIZED', 'Invalid or expired refresh token'));
  }

  res
    .cookie('refreshToken', outcome.newRt, { ...cookieOptions, maxAge: config.REFRESH_TTL_DAYS * 86400000 })
    .json({ user: outcome.user, accessToken: accessToken(outcome.user) });
});

r.post('/logout', (req, res) => {
  const token = req.cookies?.refreshToken;
  if (token) {
    db.prepare('UPDATE refresh_tokens SET revoked_at=? WHERE token_hash=? AND revoked_at IS NULL').run(
      now(),
      hashToken(token)
    );
  }
  res.clearCookie('refreshToken', cookieOptions).status(204).end();
});

r.get('/me', auth, (req, res) => {
  const user = db.prepare('SELECT id,email,name,role FROM users WHERE id=?').get(req.user.sub);
  if (!user) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found' } });
  res.json({ user });
});

r.post('/forgot', (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
  const user = email ? db.prepare('SELECT id FROM users WHERE email=? COLLATE NOCASE').get(email) : null;

  if (user) {
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    db.prepare('INSERT INTO password_resets(user_id,token_hash,expires_at) VALUES(?,?,?)').run(
      user.id,
      hashToken(token),
      expiresAt
    );

    if (config.NODE_ENV !== 'production') {
      void sendEmail(
        email,
        'TaskShop Password Reset',
        `Reset your TaskShop password with this one-time token: ${token}`
      );
    }
  }

  res.json({ message: 'If the account exists, reset instructions have been sent.' });
});

r.post('/reset', async (req, res, next) => {
  const parsed = z.object({
    token: z.string().min(1),
    password: z.string().min(8),
  }).safeParse(req.body);

  if (!parsed.success) {
    return next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid reset request parameters'));
  }

  const { token, password } = parsed.data;
  const hashed = hashToken(token);
  const preCheckTime = now();
  const row = db
    .prepare(
      'SELECT * FROM password_resets WHERE token_hash=? AND used_at IS NULL AND julianday(expires_at) > julianday(?)'
    )
    .get(hashed, preCheckTime);

  if (!row) {
    return next(new HttpError(400, 'RESET_INVALID', 'Reset token is invalid or has expired'));
  }

  try {
    const newHash = await bcrypt.hash(password, 10);
    const resetTx = db.transaction(() => {
      const t = now();
      const consumed = db
        .prepare(
          'UPDATE password_resets SET used_at=? WHERE id=? AND used_at IS NULL AND julianday(expires_at) > julianday(?)'
        )
        .run(t, row.id, t);

      if (consumed.changes !== 1) {
        throw new HttpError(400, 'RESET_INVALID', 'Reset token is invalid or has expired');
      }

      db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(newHash, row.user_id);
      db.prepare('UPDATE refresh_tokens SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL').run(
        t,
        row.user_id
      );
    });

    resetTx();
    res.json({ message: 'Password reset successful' });
  } catch (e) {
    next(e);
  }
});

export default r;
