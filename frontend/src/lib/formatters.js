/**
 * Raqamlarni probel bilan formatlash (masalan: 1 200 000).
 * Faqat raqamlar (0-9) qabul qilinadi — harf, nuqta, vergul va boshqa belgilar tozalanadi.
 */
export const formatNumberInput = (value) => {
  if (value === '' || value === null || value === undefined) return '';

  const digits = value.toString().replace(/\D/g, '');
  if (!digits) return '';

  // Oldidagi ortiqcha nollarni olib tashlash (faqat "0" bo'lsa qoladi)
  const normalized = digits.replace(/^0+(?=\d)/, '');

  return normalized.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
};

/**
 * Formatlangan raqamdan faqat raqamlarni ajratib olish (bazaga saqlash uchun).
 * Nuqta, vergul, harf, probel va maxsus belgilarni olib tashlaydi.
 */
export const parseNumberInput = (value) => {
  if (value === '' || value === null || value === undefined) return '';
  return value.toString().replace(/\D/g, '');
};
