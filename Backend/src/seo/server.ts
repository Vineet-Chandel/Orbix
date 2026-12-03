import '../config/loadEnv.js';
import express from 'express';
import { createSeoWeb } from './web.js';
import { pool } from '../database/client.js';
import { recordSsrFailure, renderWebPrometheusMetrics } from '../services/observability/webMetrics.js';

// Public document server for preview/standalone hosting. Keep /api proxied to the application backend.
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.get('/healthz', (_req, res) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ success: true, service: 'orbix-web', status: 'healthy', timestamp: new Date().toISOString() });
});

app.get('/internal/metrics', async (req, res) => {
    const token = process.env.METRICS_BEARER_TOKEN?.trim();
    if (token && req.get('authorization') !== `Bearer ${token}`) {
        res.status(401).json({ success: false, message: 'Unauthorized' });
        return;
    }
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Cache-Control', 'no-store');
    res.type('text/plain; version=0.0.4; charset=utf-8');
    res.send(renderWebPrometheusMetrics('orbix-web'));
});

app.use((req, res, next) => {
    res.once('finish', () => {
        if (res.statusCode >= 500 && !req.path.startsWith('/internal/')) {
            recordSsrFailure();
        }
    });
    next();
});

app.use(createSeoWeb());

const host = process.env.WEB_HOST?.trim() || '127.0.0.1';
const port = Number(process.env.WEB_PORT || 4173);
const server = app.listen(port, host, () => console.log(`Orbix public document preview ready on ${host}:${port}`));

const shutdown = async () => {
    server.close(async () => {
        await pool.end().catch(() => {});
        process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
};

process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
