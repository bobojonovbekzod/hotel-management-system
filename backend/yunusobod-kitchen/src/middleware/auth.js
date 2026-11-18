const crypto = require('crypto');

// Sozlanmagan bo'lsa har restartda yangi kalit: tokenlar bekor bo'ladi va PIN qayta so'raladi
const SECRET = process.env.KITCHEN_TOKEN_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.KITCHEN_TOKEN_SECRET) {
  console.warn('[AUTH] KITCHEN_TOKEN_SECRET sozlanmagan — vaqtinchalik kalit ishlatilmoqda.');
}

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const sign = (payload) => crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');

function createToken(role) {
  const payload = Buffer.from(JSON.stringify({ role, exp: Date.now() + TOKEN_TTL_MS })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

function readToken(token) {
  const [payload, sig] = String(token || '').split('.');
  if (!payload || !sig) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return data.exp > Date.now() ? data : null;
  } catch {
    return null;
  }
}

// Sotuvchi ishlata oladigan API'lar; qolgan hammasi faqat owner uchun
const SELLER_ALLOWED = [
  ['GET', /^\/products(\/categories)?\/?$/],
  ['GET', /^\/orders\/?$/],
  ['POST', /^\/orders\/?$/],
  ['GET', /^\/stats\/balance\/?$/],
  ['GET', /^\/cash\/expenses\/?$/],
  ['POST', /^\/cash\/expenses\/?$/],
];

// /api va /kitchen/api ostidagi barcha so'rovlar uchun (login'dan tashqari)
function requireKitchenAuth(req, res, next) {
  if (req.path.startsWith('/auth/')) return next();

  const header = req.headers.authorization || '';
  const session = readToken(header.startsWith('Bearer ') ? header.slice(7) : null);
  if (!session) {
    return res.status(401).json({ success: false, message: 'Sessiya tugagan. PIN kodni qayta kiriting.' });
  }

  if (session.role !== 'owner') {
    const allowed = SELLER_ALLOWED.some(([method, pattern]) => method === req.method && pattern.test(req.path));
    if (!allowed) {
      return res.status(403).json({ success: false, message: 'Bu amal faqat Biznes Egasi uchun.' });
    }
  }

  req.kitchenRole = session.role;
  next();
}

module.exports = { createToken, requireKitchenAuth };
