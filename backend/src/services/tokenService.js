import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';

export const hashToken = t => crypto.createHash('sha256').update(String(t)).digest('hex');

export function accessToken(user) {
  return jwt.sign(
    { sub: String(user.id), email: user.email, role: user.role, name: user.name },
    config.JWT_SECRET,
    {
      algorithm: 'HS256',
      expiresIn: config.JWT_ACCESS_TTL,
    }
  );
}

export function refreshToken() {
  return crypto.randomBytes(32).toString('hex');
}
