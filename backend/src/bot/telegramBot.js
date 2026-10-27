// Hotelbase | Tozalik xizmati boti foydalanuvchi talabiga ko'ra o'chirib qo'yilgan (disabled)

const setupBot = () => {
  console.log("Hotelbase | Tozalik xizmati boti o'chirib qo'yilgan (disabled).");
};

const sendBotMessage = (chatId, text, options) => {
  // Tozalik boti o'chirilgan, xabarlar no-op tarzda xatosiz qaytadi
  return Promise.resolve();
};

module.exports = { setupBot, sendBotMessage };
