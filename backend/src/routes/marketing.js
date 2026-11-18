const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { PrismaClient } = require('@prisma/client');
const { authenticate, authorize } = require('../middleware/auth');
const marketing = require('../services/marketingService');
const comments = require('../services/commentsService');

const router = express.Router();
const prisma = new PrismaClient();

// Marketing: faqat owner, superadmin va marketer.
router.use(authenticate, authorize('owner', 'superadmin', 'marketer'));

// Meta kalitlari (Instagram, reklama hisobi) serverning .env faylida va bitta kompaniyaga tegishli.
// Boshqa kompaniya foydalanuvchisi bu bo'limni ochib, begona Instagram/reklamani ko'rmasligi yoki boshqarmasligi uchun.
router.use((req, res, next) => {
  const allowed = parseInt(process.env.MARKETING_COMPANY_ID || '1', 10);
  if (req.user.role !== 'superadmin' && req.user.companyId !== allowed) {
    return res.status(403).json({ success: false, message: 'Marketing bo‘limi sizning kompaniyangiz uchun ulanmagan.' });
  }
  next();
});

// Targetolog agenti (reklama hisobi)
router.use('/ads', require('./ads'));

const fail = (res, error, fallback) => {
  const status = error.status && error.status < 600 ? error.status : 500;
  if (status >= 500) console.error('[MARKETING]', error.message);
  res.status(status).json({ success: false, message: status === 500 ? fallback : error.message });
};

const bad = (res, message, status = 400) => res.status(status).json({ success: false, message });

// ---------------------------------------------------------------- Statistika va AI tahlil
router.get('/overview', async (req, res) => {
  try {
    const data = await marketing.getOverview({ force: req.query.refresh === '1' });
    res.json({ success: true, data });
  } catch (error) {
    fail(res, error, 'Instagram ma‘lumotini olishda xatolik');
  }
});

router.get('/analysis', (req, res) => {
  res.json({ success: true, data: marketing.getCachedAnalysis(), quota: marketing.getQuota() });
});

router.post('/analysis', async (req, res) => {
  try {
    const data = await marketing.generateAnalysis();
    res.json({ success: true, data, quota: marketing.getQuota() });
  } catch (error) {
    fail(res, error, 'AI tahlil yaratishda xatolik');
  }
});

// ---------------------------------------------------------------- Kunlik Telegram hisobot (ko'rish va qo'lda yuborish)
router.get('/report/preview', async (req, res) => {
  try {
    res.json({ success: true, data: { text: await require('../cron/marketingReport').buildReport() } });
  } catch (error) {
    fail(res, error, 'Hisobotni tayyorlashda xatolik');
  }
});

router.post('/report/send', authorize('owner', 'superadmin'), async (req, res) => {
  try {
    res.json({ success: true, data: await require('../cron/marketingReport').sendDailyReport({ force: true }) });
  } catch (error) {
    fail(res, error, 'Hisobot yuborilmadi');
  }
});

// ---------------------------------------------------------------- Kommentlar (AI'siz: javobni marketolog yozadi)
async function commentAction(req, res, action, fn, fallback) {
  try {
    const result = await fn();
    await prisma.adAction.create({
      data: { companyId: req.user.companyId, userId: req.user.id, userName: req.user.name, action, level: 'comment', targetId: String(result.target.id), targetName: result.target.name || null, beforeData: result.before || undefined, afterData: result.after || undefined, ok: true },
    }).catch((e) => console.error('[MARKETING] jurnal yozilmadi:', e.message));
    console.log(`[MARKETING] ${action} ${result.target.id} (${req.user.name})`);
    res.json({ success: true, data: result.after });
  } catch (error) {
    fail(res, error, fallback);
  }
}

router.get('/comments', async (req, res) => {
  try {
    res.json({ success: true, data: await comments.getComments({ force: req.query.refresh === '1' }) });
  } catch (error) {
    fail(res, error, 'Kommentlarni olishda xatolik');
  }
});

router.post('/comments/:id/reply', (req, res) => commentAction(req, res, 'comment_reply', () => comments.reply(req.params.id, req.body?.message), 'Javob yuborilmadi'));
router.post('/comments/:id/hide', (req, res) => commentAction(req, res, req.body?.hidden === false ? 'comment_unhide' : 'comment_hide', () => comments.setHidden(req.params.id, req.body?.hidden !== false), 'Amal bajarilmadi'));
router.delete('/comments/:id', (req, res) => {
  if (req.body?.confirm !== true) return bad(res, 'O‘chirishni tasdiqlash kerak');
  return commentAction(req, res, 'comment_delete', () => comments.remove(req.params.id), 'Komment o‘chirilmadi');
});

// ---------------------------------------------------------------- Post qoralamalari
const UPLOAD_ROOT = path.join(__dirname, '../../uploads');
const MAX_CAPTION = 2200;
const MAX_HASHTAGS = 30;
const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000;
const EDITABLE = ['draft', 'failed'];
const COUNTED = ['scheduled', 'publishing', 'published', 'needs_check'];

const publicPost = (p) => ({
  id: p.id, format: p.format, caption: p.caption, mediaUrl: p.mediaUrl, mediaUrls: parseUrls(p), status: p.status,
  scheduledAt: p.scheduledAt, approvedAt: p.approvedAt, publishedAt: p.publishedAt,
  permalink: p.permalink, error: p.error, source: p.source, ideaTitle: p.ideaTitle,
  createdByName: p.createdByName, approvedByName: p.approvedByName, createdAt: p.createdAt,
});

const FORMATS = ['IMAGE', 'REELS', 'CAROUSEL', 'STORIES'];
const MAX_CAROUSEL = 10;
function parseUrls(p) {
  try { const a = JSON.parse(p.mediaUrls || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
const isVideoFile = (u) => /\.(mp4|mov)$/i.test(u || '');

const hashtagCount = (text) => (text.match(/#[^\s#]+/g) || []).length;

function dayRange(date) {
  const t = new Date(date.getTime() + TASHKENT_OFFSET_MS);
  const start = Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()) - TASHKENT_OFFSET_MS;
  return [new Date(start), new Date(start + 86400000)];
}

async function findPost(req) {
  const id = parseInt(req.params.id, 10);
  if (!id) return null;
  return prisma.socialPost.findFirst({ where: { id, companyId: req.user.companyId } });
}

router.get('/posts', async (req, res) => {
  try {
    const posts = await prisma.socialPost.findMany({ where: { companyId: req.user.companyId }, orderBy: { createdAt: 'desc' }, take: 60 });
    res.json({ success: true, data: posts.map(publicPost), limits: { postsPerDay: marketing.POST_DAILY_LIMIT() } });
  } catch (error) {
    fail(res, error, 'Postlarni olishda xatolik');
  }
});

router.post('/posts', async (req, res) => {
  try {
    const { format, caption, source, ideaTitle } = req.body || {};
    const post = await prisma.socialPost.create({
      data: {
        companyId: req.user.companyId,
        createdById: req.user.id,
        createdByName: req.user.name,
        format: FORMATS.includes(format) ? format : 'IMAGE',
        caption: String(caption || '').slice(0, MAX_CAPTION),
        source: source === 'ai' ? 'ai' : 'manual',
        ideaTitle: ideaTitle ? String(ideaTitle).slice(0, 200) : null,
      },
    });
    res.status(201).json({ success: true, data: publicPost(post) });
  } catch (error) {
    fail(res, error, 'Qoralama yaratishda xatolik');
  }
});

router.put('/posts/:id', async (req, res) => {
  try {
    const post = await findPost(req);
    if (!post) return bad(res, 'Post topilmadi', 404);
    if (!EDITABLE.includes(post.status)) return bad(res, 'Bu postni endi o‘zgartirib bo‘lmaydi');
    const data = { status: 'draft', error: null };
    if (typeof req.body.caption === 'string') data.caption = req.body.caption.slice(0, MAX_CAPTION);
    if (!post.mediaUrl && FORMATS.includes(req.body.format)) data.format = req.body.format;
    const updated = await prisma.socialPost.update({ where: { id: post.id }, data });
    res.json({ success: true, data: publicPost(updated) });
  } catch (error) {
    fail(res, error, 'Saqlashda xatolik');
  }
});

router.delete('/posts/:id', async (req, res) => {
  try {
    const post = await findPost(req);
    if (!post) return bad(res, 'Post topilmadi', 404);
    if (!['draft', 'failed', 'needs_check'].includes(post.status)) return bad(res, 'Bu postni o‘chirib bo‘lmaydi');
    await prisma.socialPost.delete({ where: { id: post.id } });
    [post.mediaUrl, ...parseUrls(post)].forEach(removeOwnUpload);
    res.json({ success: true });
  } catch (error) {
    fail(res, error, 'O‘chirishda xatolik');
  }
});

// ---- Fayl yuklash va kutubxona
const MARKETING_DIR = path.join(UPLOAD_ROOT, 'marketing');
const FILE_KINDS = {
  'image/jpeg': { format: 'IMAGE', ext: '.jpg' },
  'video/mp4': { format: 'REELS', ext: '.mp4' },
  'video/quicktime': { format: 'REELS', ext: '.mov' },
};

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(MARKETING_DIR, new Date().toISOString().slice(0, 7));
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => cb(null, crypto.randomBytes(12).toString('hex') + FILE_KINDS[file.mimetype].ext),
  }),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (FILE_KINDS[file.mimetype]) return cb(null, true);
    const err = new Error('Faqat JPG rasm yoki MP4/MOV video yuklash mumkin');
    err.status = 400;
    cb(err);
  },
});

// Faqat o'zimiz yuklagan marketing fayllarini o'chiramiz (kutubxona rasmlariga tegmaymiz)
function removeOwnUpload(mediaUrl) {
  if (!mediaUrl || !mediaUrl.startsWith('/api/uploads/marketing/')) return;
  const file = path.join(UPLOAD_ROOT, mediaUrl.replace('/api/uploads/', ''));
  if (file.startsWith(MARKETING_DIR + path.sep)) fs.unlink(file, () => {});
}

// Faylni postga biriktirish qoidasi: karuselga qo'shiladi, Stories'da almashadi, qolganida format fayl turidan olinadi.
async function attachMedia(post, rel, fileFormat) {
  if (post.format === 'CAROUSEL') {
    const list = parseUrls(post);
    if (list.length >= MAX_CAROUSEL) return { error: `Karuselda ko‘pi bilan ${MAX_CAROUSEL} ta fayl bo‘ladi` };
    const next = [...list, rel];
    return { mediaUrl: next[0], mediaUrls: JSON.stringify(next) };
  }
  if (post.format === 'STORIES') {
    [post.mediaUrl].forEach(removeOwnUpload);
    return { mediaUrl: rel };
  }
  if (post.mediaUrl && post.mediaUrl !== rel) removeOwnUpload(post.mediaUrl);
  return { mediaUrl: rel, format: fileFormat, mediaUrls: null };
}

router.post('/posts/:id/media', async (req, res) => {
  const post = await findPost(req).catch(() => null);
  if (!post) return bad(res, 'Post topilmadi', 404);
  if (!EDITABLE.includes(post.status)) return bad(res, 'Bu postni endi o‘zgartirib bo‘lmaydi');
  upload.single('file')(req, res, async (err) => {
    if (err) {
      const tooBig = err.code === 'LIMIT_FILE_SIZE';
      return bad(res, tooBig ? 'Fayl 50 MB dan katta' : err.message, tooBig ? 413 : err.status || 400);
    }
    if (!req.file) return bad(res, 'Fayl tanlanmadi');
    try {
      const rel = `/api/uploads/marketing/${path.basename(path.dirname(req.file.path))}/${req.file.filename}`;
      const data = await attachMedia(post, rel, FILE_KINDS[req.file.mimetype].format);
      if (data.error) { removeOwnUpload(rel); return bad(res, data.error); }
      const updated = await prisma.socialPost.update({ where: { id: post.id }, data: { ...data, status: 'draft', error: null } });
      res.json({ success: true, data: publicPost(updated) });
    } catch (error) {
      fail(res, error, 'Faylni saqlashda xatolik');
    }
  });
});

router.post('/posts/:id/media-remove', async (req, res) => {
  try {
    const post = await findPost(req);
    if (!post) return bad(res, 'Post topilmadi', 404);
    if (!EDITABLE.includes(post.status)) return bad(res, 'Bu postni endi o‘zgartirib bo‘lmaydi');
    const url = String(req.body?.url || '');
    let data;
    if (post.format === 'CAROUSEL') {
      const next = parseUrls(post).filter((u) => u !== url);
      data = { mediaUrl: next[0] || null, mediaUrls: next.length ? JSON.stringify(next) : null };
    } else if (url && url === post.mediaUrl) {
      data = { mediaUrl: null };
    } else return bad(res, 'Fayl topilmadi', 404);
    removeOwnUpload(url);
    const updated = await prisma.socialPost.update({ where: { id: post.id }, data: { ...data, status: 'draft', error: null } });
    res.json({ success: true, data: publicPost(updated) });
  } catch (error) {
    fail(res, error, 'Faylni olib tashlashda xatolik');
  }
});

router.get('/library', (req, res) => {
  try {
    const root = path.join(UPLOAD_ROOT, 'branches');
    const branches = fs.existsSync(root)
      ? fs.readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => ({
        key: d.name,
        photos: fs.readdirSync(path.join(root, d.name)).filter(f => /\.jpe?g$/i.test(f)).sort((a, b) => parseInt(a) - parseInt(b)).slice(0, 100)
          .map(f => `/api/uploads/branches/${d.name}/${f}`),
      })).filter(b => b.photos.length)
      : [];
    res.json({ success: true, data: branches });
  } catch (error) {
    fail(res, error, 'Kutubxonani olishda xatolik');
  }
});

router.post('/posts/:id/media-from-library', async (req, res) => {
  try {
    const post = await findPost(req);
    if (!post) return bad(res, 'Post topilmadi', 404);
    if (!EDITABLE.includes(post.status)) return bad(res, 'Bu postni endi o‘zgartirib bo‘lmaydi');
    const rel = String(req.body?.path || '');
    if (!/^\/api\/uploads\/branches\/[a-z0-9_]+\/[A-Za-z0-9_.-]+\.jpe?g$/i.test(rel)) return bad(res, 'Noto‘g‘ri rasm manzili');
    if (!fs.existsSync(path.join(UPLOAD_ROOT, rel.replace('/api/uploads/', '')))) return bad(res, 'Rasm topilmadi', 404);
    const data = await attachMedia(post, rel, 'IMAGE');
    if (data.error) return bad(res, data.error);
    const updated = await prisma.socialPost.update({ where: { id: post.id }, data: { ...data, status: 'draft', error: null } });
    res.json({ success: true, data: publicPost(updated) });
  } catch (error) {
    fail(res, error, 'Rasmni biriktirishda xatolik');
  }
});

// ---- AI matn
router.post('/ai-caption', async (req, res) => {
  try {
    const brief = String(req.body?.brief || '').trim().slice(0, 600);
    if (brief.length < 5) return bad(res, 'Post nima haqida ekanini qisqacha yozing');
    const data = await marketing.generateCaption({ brief, format: req.body?.format });
    res.json({ success: true, data, quota: marketing.getQuota() });
  } catch (error) {
    fail(res, error, 'AI matn yaratishda xatolik');
  }
});

// ---- Tasdiqlash: faqat shu yerda post navbatga tushadi. AI buni qila olmaydi.
router.post('/posts/:id/approve', async (req, res) => {
  try {
    const post = await findPost(req);
    if (!post) return bad(res, 'Post topilmadi', 404);
    if (!EDITABLE.includes(post.status)) return bad(res, 'Bu post allaqachon tasdiqlangan yoki joylangan');

    const caption = post.caption.trim();
    if (post.format !== 'STORIES' && !caption) return bad(res, 'Post matni bo‘sh');
    if (caption.length > MAX_CAPTION) return bad(res, `Matn ${MAX_CAPTION} belgidan oshmasligi kerak`);
    if (hashtagCount(caption) > MAX_HASHTAGS) return bad(res, `Hashtag ${MAX_HASHTAGS} tadan oshmasligi kerak`);
    if (!post.mediaUrl) return bad(res, 'Avval rasm yoki video biriktiring');
    if (post.format === 'CAROUSEL') {
      const n = parseUrls(post).length;
      if (n < 2 || n > MAX_CAROUSEL) return bad(res, `Karusel uchun 2–${MAX_CAROUSEL} ta fayl kerak (hozir ${n} ta)`);
    } else if (post.format !== 'STORIES' && (post.format === 'REELS') !== isVideoFile(post.mediaUrl)) {
      return bad(res, 'Format va fayl turi mos emas');
    }

    const now = new Date();
    let when = now;
    if (!req.body?.now) {
      when = new Date(req.body?.scheduledAt);
      if (isNaN(when.getTime())) return bad(res, 'Joylash vaqtini tanlang');
      if (when.getTime() < now.getTime() - 5 * 60 * 1000) return bad(res, 'Joylash vaqti o‘tib ketgan');
      if (when.getTime() < now.getTime()) when = now;
    }

    const [from, to] = dayRange(when);
    // Stories kuniga ko'p qo'yiladi, shuning uchun post limitiga kirmaydi
    const used = post.format === 'STORIES' ? 0 : await prisma.socialPost.count({
      where: { companyId: req.user.companyId, id: { not: post.id }, format: { not: 'STORIES' }, status: { in: COUNTED }, scheduledAt: { gte: from, lt: to } },
    });
    if (used >= marketing.POST_DAILY_LIMIT()) {
      return bad(res, `Bu kun uchun post limiti (${marketing.POST_DAILY_LIMIT()} ta) to‘lgan. Boshqa kunni tanlang.`, 429);
    }

    const updated = await prisma.socialPost.update({
      where: { id: post.id },
      data: { status: 'scheduled', scheduledAt: when, approvedAt: now, approvedById: req.user.id, approvedByName: req.user.name, error: null },
    });
    console.log(`[MARKETING] Post #${post.id} tasdiqlandi (${req.user.name}), joylash: ${when.toISOString()}`);
    res.json({ success: true, data: publicPost(updated) });
  } catch (error) {
    fail(res, error, 'Tasdiqlashda xatolik');
  }
});

// Tasdiqlangan, lekin hali joylanmagan postni qoralamaga qaytarish
router.post('/posts/:id/cancel', async (req, res) => {
  try {
    const post = await findPost(req);
    if (!post) return bad(res, 'Post topilmadi', 404);
    const r = await prisma.socialPost.updateMany({
      where: { id: post.id, status: 'scheduled' },
      data: { status: 'draft', scheduledAt: null, approvedAt: null, approvedById: null, approvedByName: null },
    });
    if (r.count !== 1) return bad(res, 'Bu post allaqachon joylanmoqda yoki joylangan, bekor qilib bo‘lmaydi');
    res.json({ success: true, data: publicPost(await prisma.socialPost.findUnique({ where: { id: post.id } })) });
  } catch (error) {
    fail(res, error, 'Bekor qilishda xatolik');
  }
});

module.exports = router;
