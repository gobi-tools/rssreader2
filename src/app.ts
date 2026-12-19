import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { auth } from './auth.js';
import { authRoutes } from './routes/auth.js';
import { session } from './middleware/session.js';
import { profileRoutes } from './routes/profile.js';
import { feedsRoutes } from './routes/feeds.js';
import { homeRoutes } from './routes/home.js';
import { sectionsRoutes } from './routes/sections.js';
import { itemsRoute } from './routes/items.js';
import { billingRoutes } from './routes/billing.js';
import { webhooksApi } from './api/webhooks.js';

export const app = new Hono()
  .use('/*', serveStatic({ root: './public' }))
  .on(['POST', 'GET'], '/api/auth/*', (c) => auth.handler(c.req.raw))
  // One registration for every route: each .use(session) copy would run
  // its own cookie lookup before the request reached its handler.
  .use(session)
  .route('/', authRoutes)
  .route('/home', homeRoutes)
  .route('/profile', profileRoutes)
  .route('/', billingRoutes)
  .route('/feeds', feedsRoutes)
  .route('/sections', sectionsRoutes)
  .route('/items', itemsRoute)
  .route('/webhooks', webhooksApi);

export type AppType = typeof app;