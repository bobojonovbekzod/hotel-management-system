const express = require('express');
const router = express.Router();

const OWNER_PIN = process.env.OWNER_PIN || '4545';
const SELLER_PIN = process.env.SELLER_PIN || '1234';

router.post('/login', (req, res) => {
  const { pin } = req.body;
  if (!pin) {
    return res.status(400).json({ success: false, message: 'PIN kod kiritilmagan' });
  }

  const cleanPin = String(pin).trim();

  if (cleanPin === OWNER_PIN) {
    return res.json({
      success: true,
      role: 'owner',
      name: 'Biznes Egasi',
      token: 'owner_token_' + Date.now()
    });
  }

  if (cleanPin === SELLER_PIN) {
    return res.json({
      success: true,
      role: 'seller',
      name: 'Oshxona Sotuvchisi',
      token: 'seller_token_' + Date.now()
    });
  }

  return res.status(401).json({ success: false, message: 'PIN kod noto‘g‘ri!' });
});

module.exports = router;
