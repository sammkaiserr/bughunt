import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import pino from 'pino';
import { config } from './config.js';
import requestId from './middleware/requestId.js';
import { errorHandler } from './middleware/errorHandler.js';
import { HttpError } from './utils/httpError.js';
import { queryTracker } from './db/connection.js';

import healthRoutes from './routes/health.js';
import authRoutes from './routes/auth.js';
import productRoutes, { getCachedCategories } from './routes/products.js';
import cartRoutes from './routes/cart.js';
import orderRoutes from './routes/orders.js';
import adminRoutes from './routes/admin.js';
import reviewRoutes from './routes/reviews.js';
import uploadRoutes from './routes/uploads.js';
import wishlistRoutes from './routes/wishlist.js';

export const logger = pino({ level: config.LOG_LEVEL });

export function createApp() {
  const app = express();
  app.disable('x-powered-by');

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(
    cors({
      origin(origin, cb) {
        // Unknown origin gets no CORS headers (cb(null, false))
        if (!origin || config.CORS_ORIGINS.includes(origin)) {
          return cb(null, true);
        }
        cb(null, false);
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use(requestId);

  // When TEST_MODE=true, track queries executed during the request and set X-Query-Count header
  app.use((req, res, next) => {
    if (!config.TEST_MODE) return next();

    const store = { count: 0 };
    queryTracker.run(store, () => {
      const origSend = res.send.bind(res);
      res.send = function (body) {
        if (!res.headersSent) {
          res.setHeader('X-Query-Count', String(store.count));
        }
        return origSend(body);
      };
      next();
    });
  });

  // Health and Readiness
  app.use('/', healthRoutes);

  // API Routes
  app.use('/api/auth', authRoutes);
  app.use('/api/products', productRoutes);
  app.get('/api/categories', (req, res) => {
    res.json({ items: getCachedCategories() });
  });
  app.use('/api/cart', cartRoutes);
  app.use('/api/orders', orderRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/products', reviewRoutes);
  app.use('/api/products', uploadRoutes);
  app.use('/api/uploads/products', uploadRoutes);
  app.use('/api/wishlist', wishlistRoutes);

  // Static uploads
  // Uploaded files are data, never code: no dotfiles/index pages, never sniffed, never run as a page.
  app.use(
    '/uploads',
    express.static(config.UPLOAD_DIR, {
      dotfiles: 'deny',
      index: false,
      setHeaders(res) {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      },
    })
  );

  // Unknown route handler -> 404 JSON
  app.use((req, res, next) => {
    next(new HttpError(404, 'NOT_FOUND', `Route ${req.method} ${req.path} not found`));
  });

  // Central error handler
  app.use(errorHandler);

  return app;
}
