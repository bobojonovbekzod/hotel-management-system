const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
require('dotenv').config();

const { initDb } = require('./db');
const { initBot } = require('./bot');

const authRoutes = require('./routes/auth');
const productsRoutes = require('./routes/products');
const suppliesRoutes = require('./routes/supplies');
const ordersRoutes = require('./routes/orders');
const payoutsRoutes = require('./routes/payouts');
const statsRoutes = require('./routes/stats');
const cashRoutes = require('./routes/cash');
const { requireKitchenAuth } = require('./middleware/auth');

const app = express();
const PORT = process.env.PORT || 5008;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Static files
const publicDir = path.join(__dirname, '../public');
const uploadDir = path.join(__dirname, '../uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// Serve Mini App UI
app.use('/', express.static(publicDir));
app.use('/kitchen', express.static(publicDir));

// Serve Uploads
app.use('/uploads', express.static(uploadDir));
app.use('/kitchen/uploads', express.static(uploadDir));

// API Routes
// Login'dan tashqari barcha API so'rovlari token talab qiladi
app.use(['/api', '/kitchen/api'], requireKitchenAuth);

app.use('/api/auth', authRoutes);
app.use('/api/products', productsRoutes);
app.use('/api/supplies', suppliesRoutes);
app.use('/api/orders', ordersRoutes);
app.use('/api/payouts', payoutsRoutes);
app.use('/api/stats', statsRoutes);
app.use('/api/cash', cashRoutes);

// Also mount routes under /kitchen/api for reverse proxy safety
app.use('/kitchen/api/auth', authRoutes);
app.use('/kitchen/api/products', productsRoutes);
app.use('/kitchen/api/supplies', suppliesRoutes);
app.use('/kitchen/api/orders', ordersRoutes);
app.use('/kitchen/api/payouts', payoutsRoutes);
app.use('/kitchen/api/stats', statsRoutes);
app.use('/kitchen/api/cash', cashRoutes);

// Health check
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'yunusobod-kitchen',
    time: new Date().toISOString()
  });
});

// Fallback SPA route
app.get('*', (req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

// Start server
async function start() {
  try {
    console.log('[SERVER] Initializing PostgreSQL database...');
    await initDb();

    app.listen(PORT, '0.0.0.0', () => {
      console.log(`[SERVER] Yunusobod Kitchen service running on http://0.0.0.0:${PORT}`);
    });

    // Start Telegram Bot
    initBot();
  } catch (err) {
    console.error('[SERVER] Fatal startup error:', err);
    process.exit(1);
  }
}

start();
