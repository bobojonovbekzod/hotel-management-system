// Targetolog agenti API: /api/marketing/ads/*  (autentifikatsiya va rol tekshiruvi marketing.js da, owner/superadmin/marketer)
const express = require('express');
const multer = require('multer');
const { PrismaClient } = require('@prisma/client');
const ads = require('../services/adsService');
const marketing = require('../services/marketingService');
const roi = require('../services/roiService');

const router = express.Router();
const prisma = new PrismaClient();

const bad = (res, message, status = 400) => res.status(status).json({ success: false, message });
const fail = (res, error, fallback) => {
  const status = error.status && error.status < 600 ? error.status : 500;
  if (status >= 500) console.error('[ADS]', error.message);
  res.status(status).json({ success: false, message: status === 500 ? fallback : error.message });
};

// ---- Ko'rish
router.get('/overview', async (req, res) => {
  try {
    const { days, since, until, refresh, account } = req.query;
    res.json({ success: true, data: await ads.getOverview({ days, since, until, force: refresh === '1', account }) });
  } catch (error) {
    fail(res, error, 'Reklama ma‘lumotini olishda xatolik');
  }
});

router.get('/roi', async (req, res) => {
  try {
    res.json({ success: true, data: await roi.getRoi({ days: req.query.days, rate: req.query.rate, companyId: req.user.companyId, account: req.query.account }) });
  } catch (error) {
    fail(res, error, 'ROI hisobini olishda xatolik');
  }
});

router.get('/breakdown', async (req, res) => {
  try {
    res.json({ success: true, data: await ads.getBreakdown(req.query.kind, req.query) });
  } catch (error) {
    fail(res, error, 'Taqsimotni olishda xatolik');
  }
});

router.get('/billing', async (req, res) => {
  try {
    res.json({ success: true, data: await ads.getBilling(req.query) });
  } catch (error) {
    fail(res, error, 'To‘lovlar tarixini olishda xatolik');
  }
});

router.get('/boost/options', async (req, res) => {
  try {
    res.json({ success: true, data: await ads.getBoostOptions() });
  } catch (error) {
    fail(res, error, 'Reklama sozlamalarini olishda xatolik');
  }
});

// ---- AI tahlil
router.get('/analysis', (req, res) => {
  res.json({ success: true, data: ads.getCachedAnalysis(), quota: marketing.getQuota() });
});

router.post('/analysis', async (req, res) => {
  try {
    const data = await ads.generateAnalysis({ days: req.body?.days });
    res.json({ success: true, data, quota: marketing.getQuota() });
  } catch (error) {
    fail(res, error, 'AI tahlil yaratishda xatolik');
  }
});

// ---- Boshqarish (faqat tasdiq bilan, hammasi jurnalga yoziladi)
async function runAction(req, res, action, fn) {
  if (req.body?.confirm !== true) return bad(res, 'Amalni tasdiqlash kerak');
  const level = req.body.level || (action === 'test_ad' ? 'ad' : action === 'boost' ? 'adset' : ['create_campaign', 'launch', 'delete_campaign'].includes(action) ? 'campaign' : action === 'lead_form' ? 'page' : null);
  const base = { companyId: req.user.companyId, userId: req.user.id, userName: req.user.name, action, level };
  try {
    const result = await fn();
    await prisma.adAction.create({
      data: { ...base, targetId: String(result.target.id), targetName: result.target.name || null, beforeData: result.before || undefined, afterData: result.after || undefined, ok: true },
    });
    console.log(`[ADS] ${action} ${level || ''} ${result.target.id} (${req.user.name})`);
    res.json({ success: true, data: result });
  } catch (error) {
    await prisma.adAction.create({
      data: { ...base, targetId: String(req.body.id || req.body.baseAdId || '-'), ok: false, error: String(error.message).slice(0, 500) },
    }).catch(() => {});
    fail(res, error, 'Amalni bajarishda xatolik');
  }
}

router.post('/actions/status', (req, res) => runAction(req, res, 'status', () => ads.setStatus(req.body)));
router.post('/actions/budget', (req, res) => runAction(req, res, 'budget', () => ads.setBudget(req.body)));
router.post('/actions/duplicate', (req, res) => runAction(req, res, 'duplicate', () => ads.duplicate(req.body)));
router.post('/actions/boost', (req, res) => runAction(req, res, 'boost', () => ads.boostPost(req.body)));
router.post('/actions/test-ad', (req, res) => runAction(req, res, 'test_ad', () => ads.createTestAd(req.body)));
router.post('/actions/create-campaign', (req, res) => runAction(req, res, 'create_campaign', () => ads.createCampaign(req.body)));
router.post('/actions/launch', (req, res) => runAction(req, res, 'launch', () => ads.launchCampaign(req.body)));
router.post('/actions/lead-form', (req, res) => runAction(req, res, 'lead_form', () => ads.createLeadForm(req.body)));
router.post('/actions/delete-campaign', (req, res) => runAction(req, res, 'delete_campaign', () => ads.deleteCampaign(req.body)));

// ---- Reklama videosi va muqovasi: fayl serverda saqlanmaydi, to'g'ridan-to'g'ri Meta kutubxonasiga o'tadi
const memoryUpload = (maxMb, types, typeError) => multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxMb * 1024 * 1024 },
  fileFilter: (req, file, cb) => (types.includes(file.mimetype) ? cb(null, true) : cb(Object.assign(new Error(typeError), { status: 400 }))),
}).single('file');
const videoUpload = memoryUpload(50, ['video/mp4', 'video/quicktime'], 'Faqat MP4 yoki MOV video yuklash mumkin');
const coverUpload = memoryUpload(5, ['image/jpeg', 'image/png'], 'Muqova JPG yoki PNG rasm bo‘lishi kerak');

const withFile = (uploader, maxMb, fn, fallback) => (req, res) => uploader(req, res, async (err) => {
  if (err) {
    const tooBig = err.code === 'LIMIT_FILE_SIZE';
    return bad(res, tooBig ? `Fayl ${maxMb} MB dan katta` : err.message, tooBig ? 413 : err.status || 400);
  }
  if (!req.file) return bad(res, 'Fayl tanlanmadi');
  try {
    res.json({ success: true, data: await fn(req.file) });
  } catch (error) {
    fail(res, error, fallback);
  }
});

router.post('/video', withFile(videoUpload, 50, (f) => ads.uploadAdVideo({ buffer: f.buffer, filename: f.originalname, mimetype: f.mimetype }), 'Videoni yuklab bo‘lmadi'));
router.post('/cover', withFile(coverUpload, 5, (f) => ads.uploadAdCover({ buffer: f.buffer }), 'Muqovani yuklab bo‘lmadi'));

router.get('/video/:id/status', async (req, res) => {
  try {
    res.json({ success: true, data: await ads.getAdVideoStatus(req.params.id) });
  } catch (error) {
    fail(res, error, 'Video holatini olib bo‘lmadi');
  }
});

router.get('/actions', async (req, res) => {
  try {
    const rows = await prisma.adAction.findMany({ where: { companyId: req.user.companyId }, orderBy: { createdAt: 'desc' }, take: 50 });
    res.json({ success: true, data: rows });
  } catch (error) {
    fail(res, error, 'Jurnalni olishda xatolik');
  }
});

module.exports = router;
