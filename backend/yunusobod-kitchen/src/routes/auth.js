const express = require('express');
const router = express.Router();
const { createToken } = require('../middleware/auth');

// PIN'lar faqat .env dan olinadi; sozlanmagan bo'lsa o'sha rol bilan kirib bo'lmaydi
const OWNER_PIN = process.env.OWNER_PIN;
const SELLER_PIN = process.env.SELLER_PIN;

// 4 xonali PIN'ni terib topishni sekinlashtirish. Nginx haqiqiy IP'ni uzatmaydi, shuning uchun hisob umumiy
const MAX_FAILED_LOGINS = 30;
const FAILED_WINDOW_MS = 15 * 60 * 1000;
let failedLogins = [];

router.post('/login', (req, res) => {
  const now = Date.now();
  failedLogins = failedLogins.filter(t => now - t < FAILED_WINDOW_MS);
  if (failedLogins.length >= MAX_FAILED_LOGINS) {
    return res.status(429).json({ success: false, message: 'Juda ko‘p noto‘g‘ri urinish. 15 daqiqadan keyin qayta urinib ko‘ring.' });
  }

  const { pin } = req.body;
  if (!pin) {
    return res.status(400).json({ success: false, message: 'PIN kod kiritilmagan' });
  }

  const cleanPin = String(pin).trim();

  if (OWNER_PIN && cleanPin === OWNER_PIN) {
    return res.json({
      success: true,
      role: 'owner',
      name: 'Biznes Egasi',
      token: createToken('owner')
    });
  }

  if (SELLER_PIN && cleanPin === SELLER_PIN) {
    return res.json({
      success: true,
      role: 'seller',
      name: 'Oshxona Sotuvchisi',
      token: createToken('seller')
    });
  }

  failedLogins.push(now);
  return res.status(401).json({ success: false, message: 'PIN kod noto‘g‘ri!' });
});

module.exports = router;
