const express = require('express');
const router = express.Router();
const { query } = require('../db');

// GET /api/stats/balance
router.get('/balance', async (req, res) => {
  try {
    // 1. Total cost of all goods supplied by owner
    const supplyRes = await query(`
      SELECT COALESCE(SUM(total_cost), 0) as total_supplied_cost,
             COUNT(*) as supply_count
      FROM supplies
    `);

    // 2. Total payouts paid by seller to owner
    const payoutRes = await query(`
      SELECT COALESCE(SUM(amount), 0) as total_payouts,
             COUNT(*) as payout_count
      FROM payouts
      WHERE status = 'confirmed'
    `);

    // 3. Total sales made via POS
    const salesRes = await query(`
      SELECT COALESCE(SUM(total_amount), 0) as total_sales,
             COUNT(*) as total_orders
      FROM orders
    `);

    // 4. Today's sales breakdown (Tashkent timezone UTC+5)
    const todayRes = await query(`
      SELECT 
        COALESCE(SUM(total_amount), 0) as today_sales,
        COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN total_amount ELSE 0 END), 0) as today_cash,
        COALESCE(SUM(CASE WHEN payment_method = 'card' THEN total_amount ELSE 0 END), 0) as today_card,
        COUNT(*) as today_orders
      FROM orders
      WHERE DATE(created_at AT TIME ZONE 'Asia/Tashkent') = DATE(NOW() AT TIME ZONE 'Asia/Tashkent')
    `);

    // 5. Stock alerts
    const stockRes = await query(`
      SELECT 
        COUNT(*) as total_products,
        COALESCE(SUM(stock_quantity), 0) as total_stock_qty,
        COUNT(CASE WHEN stock_quantity <= 5 AND stock_quantity > 0 THEN 1 END) as low_stock_count,
        COUNT(CASE WHEN stock_quantity <= 0 THEN 1 END) as out_of_stock_count
      FROM products
      WHERE is_active = TRUE
    `);

    const totalSupplied = parseFloat(supplyRes.rows[0].total_supplied_cost);
    const totalPayouts = parseFloat(payoutRes.rows[0].total_payouts);
    const sellerDebt = totalSupplied - totalPayouts; // What seller currently owes to owner

    res.json({
      success: true,
      data: {
        financials: {
          total_supplied_cost: totalSupplied,
          total_payouts: totalPayouts,
          seller_debt: sellerDebt,
          total_sales: parseFloat(salesRes.rows[0].total_sales),
          total_orders: parseInt(salesRes.rows[0].total_orders)
        },
        today: {
          sales: parseFloat(todayRes.rows[0].today_sales),
          cash: parseFloat(todayRes.rows[0].today_cash),
          card: parseFloat(todayRes.rows[0].today_card),
          orders_count: parseInt(todayRes.rows[0].today_orders)
        },
        inventory: {
          total_products: parseInt(stockRes.rows[0].total_products),
          total_stock_qty: parseFloat(stockRes.rows[0].total_stock_qty),
          low_stock_count: parseInt(stockRes.rows[0].low_stock_count),
          out_of_stock_count: parseInt(stockRes.rows[0].out_of_stock_count)
        }
      }
    });
  } catch (err) {
    console.error('Error fetching balance stats:', err);
    res.status(500).json({ success: false, message: 'Statistikani olishda xatolik' });
  }
});

// GET /api/stats/recent-activity
router.get('/recent-activity', async (req, res) => {
  try {
    const logs = await query(`
      SELECT * FROM audit_logs
      ORDER BY created_at DESC
      LIMIT 25
    `);
    res.json({ success: true, data: logs.rows });
  } catch (err) {
    console.error('Error fetching activity log:', err);
    res.status(500).json({ success: false, message: 'Faoliyat tarixini olishda xatolik' });
  }
});

module.exports = router;
