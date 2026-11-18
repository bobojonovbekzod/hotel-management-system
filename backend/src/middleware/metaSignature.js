// Meta (Instagram/Facebook) webhook imzosini tekshiradi: X-Hub-Signature-256 = HMAC-SHA256(xom so'rov matni, APP_SECRET).
// Rejimlar:
//  - META_APP_SECRET yo'q: tekshirilmaydi (ogohlantirish logga yoziladi).
//  - META_WEBHOOK_ENFORCE=1 emas (standart): KUZATUV rejimi, imzo hisoblanadi va logga yoziladi, lekin so'rov rad etilmaydi.
//  - META_WEBHOOK_ENFORCE=1: imzosi noto'g'ri yoki yo'q so'rovlar 403 bilan rad etiladi.
// Xom so'rov matni server.js dagi express.json({ verify }) orqali req.rawBody ga saqlanadi.
const crypto = require('crypto');

function checkSignature(rawBody, header, secret) {
  if (!rawBody || typeof header !== 'string' || !header.startsWith('sha256=')) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest();
  const got = Buffer.from(header.slice(7), 'hex');
  return got.length === expected.length && crypto.timingSafeEqual(got, expected);
}

const verifyMetaSignature = (label) => (req, res, next) => {
  const secret = process.env.META_APP_SECRET;
  if (!secret) {
    console.warn(`[WEBHOOK-SIG] ${label}: META_APP_SECRET sozlanmagan, imzo tekshirilmadi`);
    return next();
  }
  const enforce = process.env.META_WEBHOOK_ENFORCE === '1';
  const header = req.get('x-hub-signature-256');
  const valid = checkSignature(req.rawBody, header, secret);
  console.log(`[WEBHOOK-SIG] ${label}: ${valid ? 'imzo TO‘G‘RI' : header ? 'imzo NOTO‘G‘RI' : 'imzo YO‘Q'} (${enforce ? 'rad etish YOQILGAN' : 'faqat kuzatuv'})`);
  if (!valid && enforce) return res.sendStatus(403);
  next();
};

module.exports = { verifyMetaSignature, checkSignature };

// Lead Ads webhook (/api/leads/meta-webhook): Meta imzosi YOKI umumiy kalit (Make.com kabi vositalar uchun).
// Kalit: LEADS_WEBHOOK_KEY, sarlavha "x-webhook-key" yoki ?key=. req.webhookAuth = 'key' | 'signature' | null.
// Imzo ham, kalit ham yo'q so'rov faqat Meta formatida (entry[]) o'tkaziladi: route har bir lidni Graph API orqali
// tasdiqlaydi, tasdiqlanmaganini yozmaydi. Boshqa formatdagi ruxsatsiz so'rovlar doim 403.
const verifyLeadsWebhook = (req, res, next) => {
  const key = process.env.LEADS_WEBHOOK_KEY;
  const secret = process.env.META_APP_SECRET;
  const supplied = req.get('x-webhook-key') || req.query.key;
  const keyOk = !!key && typeof supplied === 'string' && supplied.length === key.length
    && crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(key));
  const header = req.get('x-hub-signature-256');
  const sigOk = !!secret && checkSignature(req.rawBody, header, secret);
  req.webhookAuth = keyOk ? 'key' : sigOk ? 'signature' : null;
  const metaShaped = Array.isArray(req.body?.entry);
  console.log(`[WEBHOOK-SIG] leads: ${keyOk ? 'kalit TO‘G‘RI' : sigOk ? 'imzo TO‘G‘RI' : metaShaped ? 'imzo YO‘Q, lidlar Graph API orqali tekshiriladi' : 'ruxsat belgisi YO‘Q, rad etildi'}`);
  if (!req.webhookAuth && !metaShaped) return res.sendStatus(403);
  next();
};
module.exports.verifyLeadsWebhook = verifyLeadsWebhook;
