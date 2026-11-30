const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { PrismaClient } = require('@prisma/client');
const { authenticate, authorize } = require('../middleware/auth');
const marketing = require('../services/marketingService');
const comments = require('../services/commentsService');
const eskiz = require('../services/eskizService');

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

// ---------------------------------------------------------------- SMS Xabarnomalar va Rassilka (Eskiz.uz)
function normalizePersonKey(g) {
  const fn = (g.firstName || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const ln = (g.lastName || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const pass = (g.passportNumber || '').trim().toUpperCase();
  const phone = eskiz.normalizeUzPhone(g.phone);
  if (phone) return `PHONE:${phone}`;
  if (pass && pass.length >= 6) return `PASS:${pass}`;
  return `NAME:${fn}|${ln}`;
}

router.get('/sms/overview', async (req, res) => {
  try {
    const [branches, bookings, activeStaff, account] = await Promise.all([
      prisma.branch.findMany({ where: { companyId: req.user.companyId }, orderBy: { id: 'asc' } }),
      prisma.booking.findMany({
        where: { companyId: req.user.companyId },
        select: {
          id: true,
          branchId: true,
          primaryGuest: {
            select: { id: true, firstName: true, lastName: true, phone: true, passportNumber: true },
          },
          additionalGuests: {
            select: {
              guest: {
                select: { id: true, firstName: true, lastName: true, phone: true, passportNumber: true },
              },
            },
          },
        },
      }),
      prisma.user.findMany({
        where: {
          companyId: req.user.companyId,
          isActive: true,
          role: { not: 'superadmin' },
        },
        select: {
          id: true,
          name: true,
          role: true,
          phone: true,
          birthDate: true,
          branchId: true,
          branch: { select: { id: true, name: true } },
        },
        orderBy: { name: 'asc' },
      }),
      eskiz.getAccountStatus(),
    ]);

    const branchMap = {};
    for (const br of branches) {
      branchMap[br.id] = {
        id: br.id,
        name: br.name,
        bookings: 0,
        uniquePersons: new Set(),
        uniquePhones: new Set(),
      };
    }

    const globalPersons = new Set();
    const globalPhones = new Set();

    for (const b of bookings) {
      const st = branchMap[b.branchId];
      if (!st) continue;
      st.bookings++;

      const list = [];
      if (b.primaryGuest) list.push(b.primaryGuest);
      for (const ag of b.additionalGuests || []) {
        if (ag.guest) list.push(ag.guest);
      }

      for (const g of list) {
        const pKey = normalizePersonKey(g);
        st.uniquePersons.add(pKey);
        globalPersons.add(pKey);

        const validPhone = eskiz.normalizeUzPhone(g.phone);
        if (validPhone) {
          st.uniquePhones.add(validPhone);
          globalPhones.add(validPhone);
        }
      }
    }

    const branchStats = branches.map((br) => {
      const s = branchMap[br.id];
      const uniqueGuests = s.uniquePersons.size;
      const validPhones = s.uniquePhones.size;
      return {
        branchId: br.id,
        branchName: br.name,
        bookings: s.bookings,
        uniqueGuests,
        validPhones,
        validPercent: uniqueGuests > 0 ? Number(((validPhones / uniqueGuests) * 100).toFixed(1)) : 0,
      };
    });

    // Staff & Birthday calculations (Tashkent timezone)
    const nowTash = new Date(Date.now() + 5 * 60 * 60 * 1000);
    const curYear = nowTash.getUTCFullYear();
    const curMonth = nowTash.getUTCMonth() + 1;
    const curDay = nowTash.getUTCDate();
    const todayUtc = Date.UTC(curYear, curMonth - 1, curDay);

    const cfg = eskiz.readConfig();
    const sentLog = cfg.birthdaySentLog || {};

    const staffList = activeStaff.map((u) => {
      const validPhone = eskiz.normalizeUzPhone(u.phone);
      let bMonth = null;
      let bDay = null;
      let daysUntilBirthday = null;
      let isBirthdayToday = false;
      let nextBirthdayStr = null;

      if (u.birthDate) {
        const bd = new Date(u.birthDate);
        bMonth = bd.getUTCMonth() + 1;
        bDay = bd.getUTCDate();
        isBirthdayToday = bMonth === curMonth && bDay === curDay;

        let nextBdayUtc = Date.UTC(curYear, bMonth - 1, bDay);
        if (nextBdayUtc < todayUtc) {
          nextBdayUtc = Date.UTC(curYear + 1, bMonth - 1, bDay);
        }
        daysUntilBirthday = Math.round((nextBdayUtc - todayUtc) / 86400000);
        nextBirthdayStr = `${String(bDay).padStart(2, '0')}.${String(bMonth).padStart(2, '0')}`;
      }

      return {
        id: u.id,
        name: u.name,
        role: u.role,
        branchId: u.branchId,
        branchName: u.branch?.name || 'Bosh ofis',
        phone: u.phone || '',
        validPhone: validPhone ? `+${validPhone}` : null,
        birthDate: u.birthDate,
        nextBirthdayStr,
        daysUntilBirthday,
        isBirthdayToday,
        birthdaySmsSentThisYear: Boolean(sentLog[`${curYear}_${u.id}`]),
      };
    });

    const staffWithValidPhones = staffList.filter((s) => s.validPhone);
    const staffWithBirthDate = staffList.filter((s) => s.birthDate);
    const upcomingBirthdays = [...staffWithBirthDate].sort((a, b) => (a.daysUntilBirthday ?? 999) - (b.daysUntilBirthday ?? 999));

    res.json({
      success: true,
      data: {
        account,
        totals: {
          totalBookings: bookings.length,
          uniqueGuests: globalPersons.size,
          validPhones: globalPhones.size,
          validPercent: globalPersons.size > 0 ? Number(((globalPhones.size / globalPersons.size) * 100).toFixed(1)) : 0,
        },
        branches: branchStats,
        staff: {
          totalActive: staffList.length,
          validPhonesCount: staffWithValidPhones.length,
          withBirthDateCount: staffWithBirthDate.length,
          todayBirthdaysCount: staffList.filter((s) => s.isBirthdayToday).length,
          autoBirthdayEnabled: cfg.autoBirthdayEnabled,
          birthdayTemplate: cfg.birthdayTemplate || eskiz.DEFAULT_BIRTHDAY_TEMPLATE,
          list: staffList,
          upcomingBirthdays,
        },
        history: eskiz.readHistory(),
      },
    });
  } catch (error) {
    fail(res, error, 'SMS ma’lumotlarini yuklashda xatolik');
  }
});

router.post('/sms/config', authorize('owner', 'superadmin'), async (req, res) => {
  try {
    const { email, secretKey, from } = req.body || {};
    if (!email || !email.trim()) return bad(res, 'Eskiz email manzilini kiriting');

    const cur = eskiz.readConfig();
    const nextSecret = secretKey && secretKey.trim() && secretKey !== '••••••••' ? secretKey.trim() : cur.secretKey;
    if (!nextSecret) return bad(res, 'Eskiz Secret Key (API parol) ni kiriting');

    eskiz.writeConfig({
      email: email.trim(),
      secretKey: nextSecret,
      from: (from || '4546').trim(),
      token: '',
      tokenSavedAt: 0,
    });

    const account = await eskiz.getAccountStatus();
    res.json({
      success: true,
      data: account,
      message: account.connected ? 'Eskiz.uz muvaffaqiyatli ulandi!' : 'Sozlamalar saqlandi (Eskiz bilan ulanishni tekshiring)',
    });
  } catch (error) {
    fail(res, error, 'Eskiz sozlamalarini saqlashda xatolik');
  }
});

router.get('/sms/templates', async (req, res) => {
  try {
    const list = await eskiz.getTemplates();
    res.json({ success: true, data: list });
  } catch (error) {
    fail(res, error, 'Shablonlarni olishda xatolik');
  }
});

router.post('/sms/templates', async (req, res) => {
  try {
    const text = (req.body?.template || '').trim();
    if (!text || text.length < 10) return bad(res, 'Shablon matni kamida 10 ta belgidan iborat bo‘lishi kerak');
    const data = await eskiz.submitTemplate(text);
    res.json({ success: true, data, message: 'Shablon Eskiz.uz moderatsiyasiga yuborildi!' });
  } catch (error) {
    fail(res, error, 'Shablonni moderatsiyaga yuborishda xatolik');
  }
});

router.post('/sms/send', authorize('owner', 'superadmin', 'marketer'), async (req, res) => {
  try {
    const { mode, branchIds, testPhone, message } = req.body || {};
    const text = (message || '').trim();
    if (!text) return bad(res, 'SMS matnini kiriting');

    if (mode === 'test') {
      if (!testPhone) return bad(res, 'Test yuborish uchun telefon raqam kiriting');
      const out = await eskiz.sendBatchSms([testPhone], text, {
        branchLabel: `Test (${testPhone})`,
        userName: req.user.name,
      });
      return res.json({
        success: true,
        data: out,
        message: 'Test SMS muvaffaqiyatli yuborildi!',
      });
    }

    // Collect phones from selected branches or all branches
    const isAll = !Array.isArray(branchIds) || branchIds.length === 0 || branchIds.includes('all');
    const whereBooking = {
      companyId: req.user.companyId,
      ...(isAll ? {} : { branchId: { in: branchIds.map(Number).filter(Boolean) } }),
    };

    const [bookings, branches] = await Promise.all([
      prisma.booking.findMany({
        where: whereBooking,
        select: {
          primaryGuest: { select: { phone: true } },
          additionalGuests: { select: { guest: { select: { phone: true } } } },
        },
      }),
      prisma.branch.findMany({ where: { companyId: req.user.companyId } }),
    ]);

    const phoneSet = new Set();
    for (const b of bookings) {
      if (b.primaryGuest?.phone) {
        const p = eskiz.normalizeUzPhone(b.primaryGuest.phone);
        if (p) phoneSet.add(p);
      }
      for (const ag of b.additionalGuests || []) {
        if (ag.guest?.phone) {
          const p = eskiz.normalizeUzPhone(ag.guest.phone);
          if (p) phoneSet.add(p);
        }
      }
    }

    const phones = Array.from(phoneSet);
    if (phones.length === 0) {
      return bad(res, 'Tanlangan filiallarda yaroqli telefon raqamlar topilmadi');
    }

    const branchLabel = isAll
      ? 'Barcha filiallar'
      : branches
          .filter((b) => branchIds.map(Number).includes(b.id))
          .map((b) => b.name)
          .join(', ');

    const out = await eskiz.sendBatchSms(phones, text, {
      branchLabel,
      userName: req.user.name,
    });

    res.json({
      success: true,
      data: out,
      message: `${phones.length} ta mijozga SMS rassilka yuborildi!`,
    });
  } catch (error) {
    fail(res, error, 'SMS yuborishda xatolik');
  }
});

// Faol xodimlar tug'ilgan kuni avtomatik sozlamalarini saqlash
router.post('/sms/staff/birthday-config', authorize('owner', 'superadmin', 'marketer'), async (req, res) => {
  try {
    const { autoBirthdayEnabled, birthdayTemplate } = req.body || {};
    const patch = {};
    if (autoBirthdayEnabled !== undefined) {
      patch.autoBirthdayEnabled = Boolean(autoBirthdayEnabled);
    }
    if (birthdayTemplate !== undefined) {
      const cleanTpl = String(birthdayTemplate).trim();
      if (cleanTpl.length < 10) return bad(res, 'Tabrik shabloni kamida 10 ta belgidan iborat bo‘lishi kerak');
      patch.birthdayTemplate = cleanTpl;
    }
    const updated = eskiz.writeConfig(patch);
    res.json({
      success: true,
      data: {
        autoBirthdayEnabled: updated.autoBirthdayEnabled,
        birthdayTemplate: updated.birthdayTemplate,
      },
      message: 'Xodimlar tug‘ilgan kuni SMS sozlamalari saqlandi!',
    });
  } catch (error) {
    fail(res, error, 'Sozlamalarni saqlashda xatolik');
  }
});

// Faol xodimlarga SMS yuborish (bitta xodimga tabrik yoki tanlangan filial/rol xodimlariga)
router.post('/sms/staff/send', authorize('owner', 'superadmin', 'marketer'), async (req, res) => {
  try {
    const { userIds, branchIds, roles, message, isBirthdayCongrats } = req.body || {};
    const rawText = (message || '').trim();
    if (!rawText) return bad(res, 'SMS matnini kiriting');

    const whereUser = {
      companyId: req.user.companyId,
      isActive: true,
      role: { not: 'superadmin' },
    };

    if (Array.isArray(userIds) && userIds.length > 0) {
      whereUser.id = { in: userIds.map(Number).filter(Boolean) };
    } else {
      if (Array.isArray(branchIds) && branchIds.length > 0 && !branchIds.includes('all')) {
        whereUser.branchId = { in: branchIds.map(Number).filter(Boolean) };
      }
      if (Array.isArray(roles) && roles.length > 0 && !roles.includes('all')) {
        whereUser.role = { in: roles };
      }
    }

    const staff = await prisma.user.findMany({
      where: whereUser,
      include: { branch: { select: { id: true, name: true } } },
    });

    const items = [];
    const seenPhones = new Set();
    for (const u of staff) {
      const validPhone = eskiz.normalizeUzPhone(u.phone);
      if (!validPhone || seenPhones.has(validPhone)) continue;
      seenPhones.add(validPhone);

      const personalized = rawText
        .replace(/\{name\}|\{ism\}/gi, (u.name || 'Hamkasb').trim())
        .replace(/\{branch\}|\{filial\}/gi, u.branch?.name || 'Family Hotel')
        .replace(/[‘’`ʻʼ]/g, "'");

      items.push({
        userId: u.id,
        name: u.name,
        phone: validPhone,
        text: personalized,
      });
    }

    if (items.length === 0) {
      return bad(res, 'Tanlangan faol xodimlarda SMS ga yaroqli telefon raqam topilmadi');
    }

    const out = await eskiz.sendPersonalizedSmsList(items, {
      type: isBirthdayCongrats ? 'staff_birthday' : 'staff_batch',
      branchLabel:
        items.length === 1
          ? `Xodim: ${items[0].name}`
          : `Faol xodimlar (${items.length} nafar)`,
      sampleMessage: items[0].text,
      userName: req.user.name,
    });

    if (isBirthdayCongrats) {
      const nowTash = new Date(Date.now() + 5 * 60 * 60 * 1000);
      const curYear = nowTash.getUTCFullYear();
      const dateStr = nowTash.toISOString().slice(0, 10);
      const cfg = eskiz.readConfig();
      const sentLog = { ...(cfg.birthdaySentLog || {}) };
      for (const it of items) {
        sentLog[`${curYear}_${it.userId}`] = dateStr;
      }
      eskiz.writeConfig({ birthdaySentLog: sentLog });
    }

    res.json({
      success: true,
      data: out,
      message: `${items.length} nafar faol xodimga SMS yuborildi!`,
    });
  } catch (error) {
    fail(res, error, 'Xodimlarga SMS yuborishda xatolik');
  }
});

module.exports = router;
