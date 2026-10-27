// Bi-directional transliteration and tolerant search for Latin/Cyrillic Uzbek & Russian text

const CYR_TO_LAT_MAP = {
  'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'yo',
  'ж': 'j', 'з': 'z', 'и': 'i', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm',
  'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u',
  'ф': 'f', 'х': 'x', 'ҳ': 'h', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh', 'щ': 'sh',
  'ъ': '', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ya', 'ў': 'o', 'ғ': 'g', 'қ': 'q'
};

export function toLatin(str = '') {
  if (!str) return '';
  return str.toString().toLowerCase().replace(/[а-яёўғқҳ]/g, c => CYR_TO_LAT_MAP[c] || c);
}

export function normalizeForSearch(str = '') {
  return toLatin(str)
    .replace(/['`’ʻʼ\s]/g, '')
    .replace(/h/g, 'x'); // Treat 'h' and 'x' identically for search tolerance
}

/**
 * Checks if haystack matches query in either Latin or Cyrillic, with h/x tolerance
 */
export function matchesSearch(haystack = '', query = '') {
  if (!query) return true;
  if (!haystack) return false;
  const hRaw = haystack.toString().toLowerCase();
  const qRaw = query.toString().toLowerCase().trim();
  if (hRaw.includes(qRaw)) return true;
  return normalizeForSearch(hRaw).includes(normalizeForSearch(qRaw));
}
