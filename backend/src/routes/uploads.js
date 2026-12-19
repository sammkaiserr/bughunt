import { Router } from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { auth } from '../middleware/auth.js';
import { requireRole } from '../middleware/requireRole.js';
import { HttpError } from '../utils/httpError.js';
import { db } from '../db/connection.js';
import { invalidateCategoryCache } from './products.js';
import { inspectImage } from '../utils/imageGuard.js';

const r = Router();
fs.mkdirSync(config.UPLOAD_DIR, { recursive: true });

const ALLOWED_MIME_TYPES = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
};

// Keep the upload in memory (2 MB cap) until its real contents are verified; only then write it to disk.
const storage = multer.memoryStorage();

const upload = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 0, parts: 2 }, // 2 MB, one file, no text fields
  fileFilter: (req, file, cb) => {
    // Check extension and mimetype
    const ext = path.extname(file.originalname).toLowerCase();
    const isMimeAllowed = Boolean(ALLOWED_MIME_TYPES[file.mimetype]);
    const isExtAllowed = ['.png', '.jpg', '.jpeg', '.webp'].includes(ext);

    if (isMimeAllowed && isExtAllowed) {
      cb(null, true);
    } else {
      cb(
        new HttpError(400, 'INVALID_FILE_TYPE', 'Only PNG, JPG, and WEBP image files are allowed')
      );
    }
  },
});

r.post(
  '/:id/image',
  auth,
  requireRole('admin'),
  (req, res, next) => {
    upload.single('image')(req, res, err => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return next(new HttpError(400, 'FILE_TOO_LARGE', 'Image must not exceed 2 MB'));
        }
        if (err.name === 'MulterError') {
          return next(
            new HttpError(400, 'INVALID_FILE', 'Send exactly one image in the "image" field')
          );
        }
        return next(err);
      }
      next();
    });
  },
  (req, res, next) => handleImage(req, res, next).catch(next)
);

async function handleImage(req, res, next) {
  const productId = Number(req.params.id);
  if (!Number.isSafeInteger(productId) || productId <= 0) {
    return next(new HttpError(404, 'NOT_FOUND', 'Product not found'));
  }

  if (!req.file) {
    return next(
      new HttpError(400, 'INVALID_FILE', 'Only PNG, JPG and WEBP images up to 2 MB are allowed')
    );
  }

  // Verify the real file contents (magic bytes, structure, dimensions), not the client's MIME or extension.
  const check = await inspectImage(req.file.buffer);
  if (!check.ok) {
    return next(new HttpError(400, 'INVALID_FILE_TYPE', check.error));
  }

  // Verify product exists
  const product = db.prepare('SELECT id FROM products WHERE id=?').get(productId);
  if (!product) {
    return next(new HttpError(404, 'NOT_FOUND', 'Product not found'));
  }

  // Server-generated random name + extension from the detected type (never from the client).
  const cleanFilename = crypto.randomBytes(16).toString('hex') + '.' + check.ext;
  fs.writeFileSync(path.join(config.UPLOAD_DIR, cleanFilename), req.file.buffer, {
    flag: 'wx',
    mode: 0o644,
  });
  const imageUrl = `/uploads/${cleanFilename}`;

  db.prepare('UPDATE products SET image_url=? WHERE id=?').run(imageUrl, productId);
  invalidateCategoryCache();

  res.status(201).json({ image_url: imageUrl });
}

export default r;
