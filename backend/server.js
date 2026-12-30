require('dotenv').config();
const express = require('express');
const http = require('http');
const path = require('path');
const cors = require('cors');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');

const connectDB = require('./src/config/db');
const { initSocket } = require('./src/socket');

const authRoutes = require('./src/routes/auth');
const needsRoutes = require('./src/routes/needs');
const stocksRoutes = require('./src/routes/stocks');
const distributionsRoutes = require('./src/routes/distributions');
const dashboardRoutes = require('./src/routes/dashboard');
const sheltersRoutes = require('./src/routes/shelters');
const publicRoutes = require('./src/routes/public');

const PORT = Number(process.env.PORT) || 5001;
const CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';

const app = express();

const allowedOrigins = CLIENT_URL.split(',')
  .map((s) => s.trim())
  .filter(Boolean);
// Always allow the Vite dev origins so the demo works even if .env drifts
['http://localhost:5173', 'http://127.0.0.1:5173'].forEach((o) => {
  if (!allowedOrigins.includes(o)) allowedOrigins.push(o);
});

app.use(cors({ origin: allowedOrigins, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(morgan('dev'));
app.use(cookieParser());

app.get('/api/health', (req, res) => res.json({ ok: true, service: 'RahatSetu API', time: new Date().toISOString() }));

app.use('/api/auth', authRoutes);
app.use('/api/needs', needsRoutes);
app.use('/api/stocks', stocksRoutes);
app.use('/api/distributions', distributionsRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/shelters', sheltersRoutes);
app.use('/api/public', publicRoutes);

const frontendDist = path.resolve(__dirname, '../frontend/dist');
app.use(express.static(frontendDist));
app.get('*', (req, res, next) => {
  if (
    req.path === '/api' ||
    req.path.startsWith('/api/') ||
    req.path === '/socket.io' ||
    req.path.startsWith('/socket.io/')
  ) {
    return next();
  }
  res.sendFile(path.join(frontendDist, 'index.html'), (err) => {
    if (err) next();
  });
});

app.use((req, res) => res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` }));

// Central error handler (malformed JSON, unexpected errors)
app.use((err, req, res, next) => {
  console.error('[error]', err.message);
  res.status(err.status || 500).json({ message: err.message || 'Server error' });
});

const server = http.createServer(app);
initSocket(server, allowedOrigins);

const start = async () => {
  await connectDB();
  server.listen(PORT, () => {
    console.log(`[api] RahatSetu backend running on http://localhost:${PORT}`);
    console.log(`[api] CORS allowed: ${allowedOrigins.join(', ')}`);
  });
};

if (require.main === module) {
  start().catch((err) => {
    console.error('[fatal] failed to start:', err.message);
    process.exit(1);
  });
}

module.exports = { app, server, start };
