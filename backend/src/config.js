import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config();

const schema = z.object({
  PORT: z.coerce.number().int().positive().default(5000),
  NODE_ENV: z.string().default('development'),
  DATABASE_PATH: z.string().default('./data/shop.db'),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  REFRESH_TTL_DAYS: z.coerce.number().int().positive().default(7),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  PAYMENT_URL: z.string().url().optional(),
  EMAIL_URL: z.string().url().optional(),
  PAYMENT_TIMEOUT_MS: z.coerce.number().positive().default(3000),
  EMAIL_TIMEOUT_MS: z.coerce.number().positive().default(3000),
  SEED_ON_BOOT: z.preprocess(v => v === 'true' || v === true, z.boolean()).default(false),
  LOG_LEVEL: z.string().default('info'),
  UPLOAD_DIR: z.string().default('./uploads'),
  TEST_MODE: z.preprocess(v => v === 'true' || v === true, z.boolean()).default(false),
});

let parsed;
try {
  parsed = schema.parse(process.env);
} catch (e) {
  console.error(
    'Invalid configuration. Set JWT_SECRET to a random value of at least 16 characters.'
  );
  process.exit(1);
}

const baseDir = path.resolve(__dirname, '..');

export const config = {
  ...parsed,
  DATABASE_PATH: path.isAbsolute(parsed.DATABASE_PATH)
    ? parsed.DATABASE_PATH
    : path.resolve(baseDir, parsed.DATABASE_PATH),
  UPLOAD_DIR: path.isAbsolute(parsed.UPLOAD_DIR)
    ? parsed.UPLOAD_DIR
    : path.resolve(baseDir, parsed.UPLOAD_DIR),
  CORS_ORIGINS: parsed.CORS_ORIGINS.split(',')
    .map(x => x.trim())
    .filter(Boolean),
};
