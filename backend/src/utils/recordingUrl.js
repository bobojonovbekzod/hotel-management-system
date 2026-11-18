const crypto = require('crypto');

// Qo'ng'iroq yozuvlarini ko'ra oladigan rollar
const RECORDING_ROLES = ['owner', 'superadmin', 'director', 'supervisor', 'operator'];

// <audio src> Authorization header yubora olmaydi, shuning uchun havolaga muddatli imzo qo'shamiz
const LINK_TTL_SECONDS = 6 * 60 * 60;

const makeSignature = (filename, phone, exp) =>
  crypto
    .createHmac('sha256', process.env.JWT_SECRET)
    .update(`${filename}|${phone}|${exp}`)
    .digest('base64url');

// '/api/recordings/fetch?...' havolasiga exp va sig qo'shadi, boshqa havolalarni o'zgartirmaydi
function signRecordingUrl(url) {
  if (!url || typeof url !== 'string' || !url.startsWith('/api/recordings/fetch')) return url;
  const parsed = new URL(url, 'http://local');
  const filename = parsed.searchParams.get('filename') || '';
  const phone = parsed.searchParams.get('phone') || '';
  const exp = Math.floor(Date.now() / 1000) + LINK_TTL_SECONDS;
  parsed.searchParams.set('exp', String(exp));
  parsed.searchParams.set('sig', makeSignature(filename, phone, exp));
  return parsed.pathname + parsed.search;
}

function isValidRecordingSignature(query) {
  const { filename = '', phone = '', exp, sig } = query;
  if (!exp || !sig || Number(exp) < Math.floor(Date.now() / 1000)) return false;
  const expected = Buffer.from(makeSignature(filename, phone, exp));
  const given = Buffer.from(String(sig));
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

module.exports = { RECORDING_ROLES, signRecordingUrl, isValidRecordingSignature };
