const express = require('express');
const router = express.Router();
const { pool, query } = require('../db');

// GET /api/payouts
router.get('/', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 50;
    const result = await query(`
      SELECT * FROM payouts
      ORDER BY created_at DESC
      LIMIT $1
    `, [limit]);
    res.json({ success: true, data: result.rows });
  } catch (err) {
    console.error('Error fetching payouts:', err);
    res.status(500).json({ success: false, message: 'Pul topshirishlar tarixini olishda xatolik' });
  }
});

// POST /api/payouts (Only Owner can record received money)
router.post('/', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { amount, payment_type, note, recorded_by } = req.body;

    if (recorded_by === 'seller') {
      await client.query('ROLLBACK');
      return res.status(403).json({
        success: false,
        message: 'Pul faqat Biznes Egasi tomonidan qabul qilinishi va hisobga kiritilishi mumkin.'
      });
    }

    const parsedAmount = parseFloat(amount);

    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Pul summasi noto‘g‘ri kiritilgan' });
    }

    const result = await client.query(`
      INSERT INTO payouts (amount, payment_type, note, recorded_by, status)
      VALUES ($1, $2, $3, 'owner', 'confirmed')
      RETURNING *
    `, [
      parsedAmount,
      payment_type || 'cash',
      note || null
    ]);

    await client.query(`
      INSERT INTO audit_logs (action, details, actor)
      VALUES ($1, $2, $3)
    `, [
      'PAYOUT_RECORDED',
      JSON.stringify({
        payout_id: result.rows[0].id,
        amount: parsedAmount,
        payment_type: payment_type || 'cash',
        recorded_by: 'owner'
      }),
      'owner'
    ]);

    await client.query('COMMIT');

    res.status(201).json({
      success: true,
      message: 'Pul muvaffaqiyatli qabul qilindi va hisob-kitob yangilandi',
      data: result.rows[0]
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error recording payout:', err);
    res.status(500).json({ success: false, message: 'Pul topshirishni saqlashda xatolik' });
  } finally {
    client.release();
  }
});

module.exports = router;
