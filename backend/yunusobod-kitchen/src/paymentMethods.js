// Sotuvda tanlanadigan to'lov turlari (kalit bazada saqlanadi)
const PAYMENT_METHODS = {
  cash: '💵 Naqd',
  terminal: '🏧 Terminal',
  qrcode: '📱 QR kod',
  card_transfer: '💳 Kartadan kartaga',
};

// Yangi turlar kiritilishidan oldingi cheklarda 'card' saqlangan
const LEGACY_LABELS = {
  card: '💳 Karta (eski)',
};

// Bu turlardagi pul to'g'ridan-to'g'ri ownerning hisobiga tushadi (sotuvchi qarzini kamaytiradi).
// Eski 'card' qo'shilmagan: u cheklar owner tomonidan qo'lda payout qilib yozilgan bo'lishi mumkin.
const OWNER_DIRECT_METHODS = ['terminal', 'qrcode', 'card_transfer'];

const paymentLabel = (method) => PAYMENT_METHODS[method] || LEGACY_LABELS[method] || method;

module.exports = { PAYMENT_METHODS, OWNER_DIRECT_METHODS, paymentLabel };
