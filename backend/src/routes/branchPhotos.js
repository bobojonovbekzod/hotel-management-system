// Filial rasmlari kutubxonasi: direktor o'z filialining rasmlarini yuklaydi, marketolog ularni postlarga ishlatadi.
// Fayllar uploads/branches/<filial_kaliti>/<raqam>.jpg ko'rinishida saqlanadi (Marketing -> "Filial fotolari" shu papkani o'qiydi).
const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { PrismaClient } = require('@prisma/client');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();
const prisma = new PrismaClient();
const ROOT = path.join(__dirname, '../../uploads/branches');
const MAX_PHOTOS = 80;

// Filial ID -> papka nomi (mavjud papkalar nomlari bilan mos)
const FOLDERS = { 1: 'samarqand_1', 2: 'yunusobod', 3: 'buxoro', 4: 'ttz', 5: 'parkentskiy', 6: 'selxoz', 7: 'chorsu', 8: 'mirobod', 9: 'zangiota', 10: 'samarqand_2' };

router.use(authenticate, authorize('owner', 'director', 'marketer', 'superadmin'));

const bad = (res, message, status = 400) => res.status(status).json({ success: false, message });

// Foydalanuvchi qaysi filiallarga yoza oladi: direktor faqat o'zinikiga, qolganlar kompaniyaning hammasiga
async function allowedBranch(req, branchId) {
  const id = parseInt(branchId, 10);
  if (!id || !FOLDERS[id]) return null;
  if (req.user.role === 'director' && req.user.branchId !== id) return null;
  return prisma.branch.findFirst({ where: { id, companyId: req.user.companyId, isActive: true }, select: { id: true, name: true } });
}

const listPhotos = (key) => {
  const dir = path.join(ROOT, key);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => /^\d+\.jpe?g$/i.test(f)).sort((a, b) => parseInt(a) - parseInt(b))
    .map(f => ({ file: f, url: `/api/uploads/branches/${key}/${f}` }));
};

router.get('/', async (req, res) => {
  try {
    const where = { companyId: req.user.companyId, isActive: true, ...(req.user.role === 'director' ? { id: req.user.branchId } : {}) };
    const branches = await prisma.branch.findMany({ where, select: { id: true, name: true }, orderBy: { id: 'asc' } });
    res.json({ success: true, data: branches.filter(b => FOLDERS[b.id]).map(b => ({ id: b.id, name: b.name, photos: listPhotos(FOLDERS[b.id]) })), max: MAX_PHOTOS });
  } catch (error) {
    console.error('[BRANCH-PHOTOS]', error.message);
    bad(res, 'Rasmlarni olishda xatolik', 500);
  }
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 }, fileFilter: (req, file, cb) => cb(null, file.mimetype === 'image/jpeg') });

router.post('/:branchId', async (req, res) => {
  const branch = await allowedBranch(req, req.params.branchId).catch(() => null);
  if (!branch) return bad(res, 'Bu filialga rasm yuklashga ruxsatingiz yo‘q', 403);
  upload.single('file')(req, res, async (err) => {
    if (err) return bad(res, err.code === 'LIMIT_FILE_SIZE' ? 'Rasm 8 MB dan katta' : 'Rasm yuklanmadi', err.code === 'LIMIT_FILE_SIZE' ? 413 : 400);
    const buf = req.file?.buffer;
    // Faqat haqiqiy JPEG (fayl boshidagi belgi bo'yicha); boshqa fayl turi qabul qilinmaydi
    if (!buf || buf.length < 1000 || !(buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)) return bad(res, 'Faqat JPG rasm yuklash mumkin');
    try {
      const key = FOLDERS[branch.id];
      const dir = path.join(ROOT, key);
      fs.mkdirSync(dir, { recursive: true });
      const existing = listPhotos(key);
      if (existing.length >= MAX_PHOTOS) return bad(res, `Bir filialda ko‘pi bilan ${MAX_PHOTOS} ta rasm bo‘ladi. Avval keraksizini o‘chiring.`);
      const next = existing.reduce((m, p) => Math.max(m, parseInt(p.file, 10)), 0) + 1;
      const file = `${next}.jpg`;
      fs.writeFileSync(path.join(dir, file), buf, { flag: 'wx' });
      console.log(`[BRANCH-PHOTOS] ${req.user.name} ${branch.name} filialiga ${file} yukladi`);
      res.status(201).json({ success: true, data: { file, url: `/api/uploads/branches/${key}/${file}` } });
    } catch (error) {
      console.error('[BRANCH-PHOTOS]', error.message);
      bad(res, 'Rasmni saqlashda xatolik', 500);
    }
  });
});

router.delete('/:branchId/:file', async (req, res) => {
  const branch = await allowedBranch(req, req.params.branchId).catch(() => null);
  if (!branch) return bad(res, 'Bu filial rasmini o‘chirishga ruxsatingiz yo‘q', 403);
  if (!/^\d+\.jpe?g$/i.test(req.params.file)) return bad(res, 'Noto‘g‘ri fayl nomi');
  const target = path.join(ROOT, FOLDERS[branch.id], req.params.file);
  if (!fs.existsSync(target)) return bad(res, 'Rasm topilmadi', 404);
  fs.unlinkSync(target);
  console.log(`[BRANCH-PHOTOS] ${req.user.name} ${branch.name} filialidan ${req.params.file} ni o'chirdi`);
  res.json({ success: true });
});

module.exports = router;
