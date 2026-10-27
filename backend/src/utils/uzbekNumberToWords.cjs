/**
 * Uzbek Number to Cyrillic Words Converter
 * Converts numbers, currencies, percentages, dates, ordinals and ratios
 * to natural, native Uzbek Cyrillic text for smooth TTS audio playback.
 *
 * Expects text that is ALREADY transliterated to Cyrillic (run latinToCyrillic first).
 */

const UNITS = ['', 'бир', 'икки', 'уч', 'тўрт', 'беш', 'олти', 'етти', 'саккиз', 'тўққиз'];
const TENS = ['', 'ўн', 'йигирма', 'ўттиз', 'қирқ', 'эллик', 'олтмиш', 'етмиш', 'саксон', 'тўқсон'];

const MONTHS = ['', 'январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];

const ORDINAL_MAP = {
  'ноль': 'нолинчи',
  'бир': 'биринчи',
  'икки': 'иккинчи',
  'уч': 'учинчи',
  'тўрт': 'тўртинчи',
  'беш': 'бешинчи',
  'олти': 'олтинчи',
  'етти': 'еттинчи',
  'саккиз': 'саккизинчи',
  'тўққиз': 'тўққизинчи',
  'ўн': 'ўнинчи',
  'йигирма': 'йигирманчи',
  'ўттиз': 'ўттизинчи',
  'қирқ': 'қирқинчи',
  'эллик': 'эллигинчи',
  'олтмиш': 'олтмишинчи',
  'етмиш': 'етмишинчи',
  'саксон': 'саксонинчи',
  'тўқсон': 'тўқсонинчи',
  'юз': 'юзинчи',
  'минг': 'мингинчи',
  'миллион': 'миллионинчи',
  'миллиард': 'миллиардинчи',
  'триллион': 'триллионинчи'
};

// JS `\b` only understands ASCII letters, so after a Cyrillic word it never matches.
// Use Unicode-aware lookarounds instead.
const NOT_LETTER_AFTER = '(?![\\p{L}\\p{N}])';
const NOT_LETTER_BEFORE = '(?<![\\p{L}\\p{N}])';

function chunkToWords(n) {
  const words = [];
  const h = Math.floor(n / 100);
  const rem = n % 100;
  const t = Math.floor(rem / 10);
  const u = rem % 10;

  if (h > 0) words.push(UNITS[h] + ' юз');
  if (t > 0) words.push(TENS[t]);
  if (u > 0) words.push(UNITS[u]);
  return words.join(' ');
}

function integerToUzbekCyrillic(num) {
  if (num === null || num === undefined) return '';
  let bNum;
  try {
    bNum = BigInt(String(num).replace(/\s/g, ''));
  } catch (e) {
    return String(num);
  }

  if (bNum === 0n) return 'ноль';
  if (bNum < 0n) return 'минус ' + integerToUzbekCyrillic(-bNum);

  const scales = [
    { value: 1000000000000n, name: 'триллион' },
    { value: 1000000000n, name: 'миллиард' },
    { value: 1000000n, name: 'миллион' },
    { value: 1000n, name: 'минг' }
  ];

  let remaining = bNum;
  const parts = [];

  for (const scale of scales) {
    if (remaining >= scale.value) {
      const count = remaining / scale.value;
      remaining = remaining % scale.value;
      // count can itself exceed 999 only for the top scale
      const countWords = count >= 1000n ? integerToUzbekCyrillic(count) : chunkToWords(Number(count));
      parts.push(countWords + ' ' + scale.name);
    }
  }

  if (remaining > 0n) {
    parts.push(chunkToWords(Number(remaining)));
  }

  return parts.join(' ').trim();
}

function makeOrdinal(cardinalWords) {
  if (!cardinalWords) return '';
  const tokens = cardinalWords.trim().split(/\s+/);
  const last = tokens[tokens.length - 1];
  tokens[tokens.length - 1] = ORDINAL_MAP[last] || (last + 'инчи');
  return tokens.join(' ');
}

/** Decimal part: "5" -> ярим, otherwise "бутун ..." */
function decimalToWords(intPart, decPart) {
  const intWords = integerToUzbekCyrillic(intPart);
  if (decPart === '5') return `${intWords} ярим`;
  // keep leading zeros meaningful: 0.05 -> ноль бутун ноль беш
  const decWords = decPart.startsWith('0')
    ? decPart.split('').map((d) => (d === '0' ? 'ноль' : UNITS[Number(d)])).join(' ')
    : integerToUzbekCyrillic(decPart);
  return `${intWords} бутун ${decWords}`;
}

function rx(pattern, flags = 'gu') {
  return new RegExp(pattern, flags);
}

function convertNumbersToUzbekCyrillic(text) {
  if (!text || typeof text !== 'string') return '';

  let res = text;

  // 1. Join digit groups: "13 490 000", "13,490,000", "13 490 000" (nbsp) -> "13490000"
  res = res.replace(rx(`${NOT_LETTER_BEFORE}\\d{1,3}(?:[ \\u00A0\\u202F,]\\d{3})+(?![\\d.,]\\d)`), (m) => m.replace(/[ \u00A0\u202F,]/g, ''));

  // 2. Dates: 15.10.2026 / 15/10/2026 -> "икки минг йигирма олтинчи йил ўн бешинчи октябрь"
  res = res.replace(rx(`${NOT_LETTER_BEFORE}(\\d{1,2})[./](\\d{1,2})[./](\\d{4})${NOT_LETTER_AFTER}`), (m, d, mo, y) => {
    const month = MONTHS[Number(mo)];
    if (!month || Number(d) < 1 || Number(d) > 31) return m;
    return `${makeOrdinal(integerToUzbekCyrillic(y))} йил ${makeOrdinal(integerToUzbekCyrillic(d))} ${month}`;
  });

  // 3. Time: 18:30 -> "ўн саккиз ўттиз", 09:05 -> "тўққиз ноль беш"
  res = res.replace(rx(`${NOT_LETTER_BEFORE}([01]?\\d|2[0-3]):([0-5]\\d)${NOT_LETTER_AFTER}`), (m, h, mi) => {
    const hw = integerToUzbekCyrillic(Number(h));
    const mw = mi === '00' ? 'ноль ноль' : (mi.startsWith('0') ? 'ноль ' + UNITS[Number(mi[1])] : integerToUzbekCyrillic(mi));
    return `${hw} ${mw}`;
  });

  // 4. Abbreviated scales: "13.5 млн" -> "ўн уч ярим миллион", "2 млрд" -> "икки миллиард"
  const scaleWord = { 'млн': 'миллион', 'миллион': 'миллион', 'млрд': 'миллиард', 'миллиард': 'миллиард', 'минг': 'минг' };
  res = res.replace(rx(`(\\d+)(?:[.,](\\d+))?\\s*(млн|миллион|млрд|миллиард|минг)\\.?${NOT_LETTER_AFTER}`, 'giu'), (m, i, d, s) => {
    const words = d ? decimalToWords(i, d) : integerToUzbekCyrillic(i);
    return `${words} ${scaleWord[s.toLowerCase()]}`;
  });
  res = res.replace(rx(`${NOT_LETTER_BEFORE}млн\\.?${NOT_LETTER_AFTER}`, 'giu'), 'миллион');
  res = res.replace(rx(`${NOT_LETTER_BEFORE}млрд\\.?${NOT_LETTER_AFTER}`, 'giu'), 'миллиард');

  // 5. Ratios: "49/55" -> "қирқ тўққиз тақсим эллик беш"
  res = res.replace(rx(`${NOT_LETTER_BEFORE}(\\d+)\\/(\\d+)${NOT_LETTER_AFTER}`), (m, n1, n2) =>
    `${integerToUzbekCyrillic(n1)} тақсим ${integerToUzbekCyrillic(n2)}`);

  // 6. Percentages: "89%", "89 %", "92.5%"
  res = res.replace(/(\d+)(?:[.,](\d+))?\s*%/g, (m, i, d) =>
    `${d ? decimalToWords(i, d) : integerToUzbekCyrillic(i)} фоиз`);

  // 7. Currency symbols: "$500" / "500 $" -> "беш юз доллар"
  res = res.replace(/\$\s*(\d+)/g, (m, n) => `${integerToUzbekCyrillic(n)} доллар`);
  res = res.replace(/(\d+)\s*\$/g, (m, n) => `${integerToUzbekCyrillic(n)} доллар`);

  // 8. Ordinals with hyphen: "1-ўрин", "14-хона", "2026-йил", "15-октябрь", "3-чи"
  res = res.replace(rx(`${NOT_LETTER_BEFORE}(\\d+)-(инчи|нчи|чи)${NOT_LETTER_AFTER}`), (m, n) =>
    makeOrdinal(integerToUzbekCyrillic(n)));
  res = res.replace(rx(`${NOT_LETTER_BEFORE}(\\d+)-(?=\\p{L})`), (m, n) =>
    makeOrdinal(integerToUzbekCyrillic(n)) + ' ');

  // 9. Year without hyphen: "2026 йил" -> "икки минг йигирма олтинчи йил"
  res = res.replace(rx(`${NOT_LETTER_BEFORE}((?:19|20)\\d\\d)\\s+(?=йил)`), (m, y) =>
    `${makeOrdinal(integerToUzbekCyrillic(y))} `);

  // 10. Signed numbers: "+150000" -> "плюс ...", "-20000" (not a hyphen between words) -> "минус ..."
  res = res.replace(/\+(\d+)/g, (m, n) => `плюс ${integerToUzbekCyrillic(n)}`);
  res = res.replace(rx(`(^|[\\s(:])[-−](\\d+)`), (m, pre, n) => `${pre}минус ${integerToUzbekCyrillic(n)}`);

  // 11. Remaining decimals: "13.5" -> "ўн уч ярим", "2,75" -> "икки бутун етмиш беш"
  res = res.replace(rx(`${NOT_LETTER_BEFORE}(\\d+)[.,](\\d+)${NOT_LETTER_AFTER}`), (m, i, d) => decimalToWords(i, d));

  // 12. Remaining integers
  res = res.replace(/\d+/g, (n) => integerToUzbekCyrillic(n));

  return res.replace(/[ \t]+/g, ' ').trim();
}

module.exports = {
  integerToUzbekCyrillic,
  convertNumbersToUzbekCyrillic,
  makeOrdinal
};
