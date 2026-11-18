const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { PrismaClient } = require('@prisma/client');
const { authenticate } = require('../middleware/auth');

const router = express.Router();
const prisma = new PrismaClient();

// Login urinishlari: faqat MUVAFFAQIYATSIZ urinishlar sanaladi (xotirada, restartda nolga tushadi).
// Parol topish (brute-force) hujumini to'xtatadi; oddiy xodim adashsa bir necha daqiqa kutadi.
const LOGIN_MAX_FAILS = 8;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const loginFails = new Map(); // key -> { n, first }
const clientIp = (req) => {
  const xff = req.headers['x-forwarded-for'];
  // nginx o'zi qo'shgan (o'ng tomondagi) manzilga ishonamiz; chapdagisini mijoz soxtalashtirishi mumkin
  const last = typeof xff === 'string' ? xff.split(',').pop().trim() : '';
  return last || req.socket.remoteAddress || 'unknown';
};
const failEntry = (key) => {
  const e = loginFails.get(key);
  if (e && Date.now() - e.first > LOGIN_WINDOW_MS) { loginFails.delete(key); return null; }
  return e || null;
};
// Bitta IP (mehmonxona Wi-Fi) ko'p xodimga xizmat qiladi, shuning uchun IP chegarasi yuqoriroq
const isBlocked = (keys) => keys.some((k) => (failEntry(k)?.n || 0) >= (k.startsWith('ip:') ? LOGIN_MAX_FAILS * 5 : LOGIN_MAX_FAILS));
const addFail = (keys) => keys.forEach((k) => {
  const e = failEntry(k) || { n: 0, first: Date.now() };
  e.n++; loginFails.set(k, e);
});
setInterval(() => { for (const k of loginFails.keys()) failEntry(k); }, 10 * 60 * 1000).unref();
const BAD_LOGIN = { success: false, message: "Login yoki parol noto'g'ri." };

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password || typeof username !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ success: false, message: 'Username va parol kiritilishi shart.' });
    }

    const normalizedUsername = username.trim().toLowerCase();
    const failKeys = [`u:${normalizedUsername}`, `ip:${clientIp(req)}`];
    if (isBlocked(failKeys)) {
      return res.status(429).json({ success: false, message: "Juda ko'p noto'g'ri urinish. 15 daqiqadan keyin qayta urinib ko'ring." });
    }

    const cleanedPhone = normalizedUsername.replace(/\D/g, '');
    const user = await prisma.user.findFirst({
      where: { 
        OR: [
          { username: { equals: normalizedUsername, mode: 'insensitive' } },
          { phone: { equals: normalizedUsername } },
          ...(cleanedPhone && cleanedPhone.length >= 9 ? [{ phone: { contains: cleanedPhone.slice(-9) } }] : [])
        ]
      },
      include: { branch: true, company: true },
    });

    // Foydalanuvchi topilmasa ham bcrypt ishlatamiz: javob vaqti bilan login borligini bilib bo'lmasin
    const DUMMY_HASH = '$2a$10$CwTycUXWue0Thq9StjUM0uJ8.8mYb0v3xk3r5v0m3p3m3m3m3m3m3O';
    const isPasswordValid = await bcrypt.compare(password, user ? user.password : DUMMY_HASH);
    if (!user || !isPasswordValid) {
      addFail(failKeys);
      return res.status(401).json(BAD_LOGIN);
    }

    if (!user.isActive) {
      return res.status(401).json({ success: false, message: 'Hisobingiz faol emas yoki bloklangan. Administratsiyaga murojaat qiling.' });
    }
    loginFails.delete(failKeys[0]);

    const token = jwt.sign(
      { userId: user.id, role: user.role, branchId: user.branchId, companyId: user.companyId },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
    );

    const { password: _, ...userWithoutPassword } = user;

    if (!userWithoutPassword.photoUrl) {
      const lastShift = await prisma.shift.findFirst({
        where: { adminId: user.id, startPhotoUrl: { not: null } },
        orderBy: { createdAt: 'desc' },
        select: { startPhotoUrl: true }
      });
      if (lastShift) {
        userWithoutPassword.photoUrl = lastShift.startPhotoUrl;
      }
    }

    res.json({
      success: true,
      message: 'Muvaffaqiyatli kirdingiz!',
      token,
      user: userWithoutPassword,
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});

// GET /api/auth/me
router.get('/me', authenticate, async (req, res) => {
  const { password: _, ...userWithoutPassword } = req.user;

  if (!userWithoutPassword.photoUrl) {
    const lastShift = await prisma.shift.findFirst({
      where: { adminId: req.user.id, startPhotoUrl: { not: null } },
      orderBy: { createdAt: 'desc' },
      select: { startPhotoUrl: true }
    });
    if (lastShift) {
      userWithoutPassword.photoUrl = lastShift.startPhotoUrl;
    }
  }

  res.json({ success: true, user: userWithoutPassword });
});

// POST /api/auth/change-password
router.post('/change-password', authenticate, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    const isPasswordValid = await bcrypt.compare(currentPassword, req.user.password);
    if (!isPasswordValid) {
      return res.status(400).json({ success: false, message: 'Joriy parol noto\'g\'ri.' });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({
      where: { id: req.user.id },
      data: { password: hashedPassword },
    });

    res.json({ success: true, message: 'Parol muvaffaqiyatli o\'zgartirildi.' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});

module.exports = router;
