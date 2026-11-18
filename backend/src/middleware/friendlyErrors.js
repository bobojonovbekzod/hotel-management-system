// Foydalanuvchiga (adminlarga) texnik xato matnlari ko'rinmasligi uchun: dasturchi tilidagi xabarlar oddiy o'zbekcha bilan almashtiriladi.
// Asl matn faqat server logiga yoziladi. Tushunarli o'zbekcha xabarlar (masalan, "Bron topilmadi") o'zgarishsiz qoladi.
const FRIENDLY = {
  400: "Kiritilgan ma'lumotlarni tekshirib, qayta urinib ko'ring.",
  403: "Bu amalga ruxsatingiz yo'q.",
  404: "Kerakli ma'lumot topilmadi.",
  409: "Bu amalni hozir bajarib bo'lmaydi. Sahifani yangilab, qayta urinib ko'ring.",
  413: "Fayl juda katta.",
  429: "Juda ko'p urinish bo'ldi. Biroz kutib, qayta urinib ko'ring.",
  default: "Tizimda kutilmagan nosozlik yuz berdi. Birozdan keyin qayta urinib ko'ring. Muammo takrorlansa, rahbarga xabar bering.",
};

const TECHNICAL = /prisma|invocation|constraint|violat|unique|undefined|not defined|is not|cannot |can't |typeerror|referenceerror|syntaxerror|rangeerror|econn|enoent|etimedout|eai_again|socket hang|sql|\bat\s+\S+\.js|\.js:\d+|unexpected token|jsonwebtoken|jwt|foreign key|null value|invalid `|server error|internal|failed to|fetch failed|stack|\bfield\b|\bcolumn\b|\brelation\b|\bnull\b|exception|\berror\b:/i;

const isTechnical = (s) => typeof s === 'string' && (s.length > 300 || /\n/.test(s) || TECHNICAL.test(s));
const friendlyFor = (status) => FRIENDLY[status] || (status >= 500 ? FRIENDLY.default : FRIENDLY[400]);

function friendlyErrors(req, res, next) {
  const original = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 400 && body && typeof body === 'object' && !Array.isArray(body)) {
      let changed = false;
      const out = { ...body };
      for (const key of ['message', 'error']) {
        if (isTechnical(out[key])) {
          console.error(`[XATO ${res.statusCode}] ${req.method} ${req.originalUrl}: ${String(out[key]).slice(0, 400)}`);
          out[key] = friendlyFor(res.statusCode);
          changed = true;
        }
      }
      if (changed && out.message === undefined) out.message = friendlyFor(res.statusCode);
      if (changed) out.success = false;
      return original(changed ? out : body);
    }
    return original(body);
  };
  next();
}

module.exports = { friendlyErrors, isTechnical, friendlyFor };
