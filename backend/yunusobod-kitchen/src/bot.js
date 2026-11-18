const TelegramBot = require('node-telegram-bot-api');
const { query } = require('./db');
const { paymentLabel } = require('./paymentMethods');
const { getCashBalance } = require('./balance');
require('dotenv').config();

const token = process.env.TELEGRAM_BOT_TOKEN;
const publicUrl = process.env.PUBLIC_URL || 'https://hotelbase.uz/kitchen';

let bot = null;

// Moliyaviy hisobotni faqat shu Telegram chat ID'lar oladi (vergul bilan: OWNER_CHAT_IDS=123,456)
const OWNER_CHAT_IDS = (process.env.OWNER_CHAT_IDS || '').split(',').map(id => id.trim()).filter(Boolean);
const isOwnerChat = (chatId) => OWNER_CHAT_IDS.includes(String(chatId));

function formatMoney(num) {
  return new Intl.NumberFormat('uz-UZ').format(Math.round(num || 0)) + " so'm";
}

function initBot() {
  if (!token || token === 'disabled') {
    console.log('[BOT] Telegram bot token is missing or disabled.');
    return;
  }

  try {
    bot = new TelegramBot(token, { polling: true });
    console.log('[BOT] Yunusobod Kitchen Telegram Bot started in polling mode.');

    // Configure Telegram Menu Button to open Mini App
    bot.setChatMenuButton({
      menu_button: {
        type: 'web_app',
        text: '🍽 Oshxona',
        web_app: { url: publicUrl }
      }
    }).then(() => {
      console.log('[BOT] Set chat menu button to Mini App URL:', publicUrl);
    }).catch(err => {
      console.error('[BOT] Error setting chat menu button:', err.message);
    });

    // Handle /start
    bot.onText(/\/start/, async (msg) => {
      const chatId = msg.chat.id;
      const firstName = msg.from.first_name || 'Hurmatli foydalanuvchi';

      const welcomeText = 
`👋 <b>Assalomu alaykum, ${firstName}!</b>

🏨 <b>"Yunusobod Family Hotel" Oshxona tizimiga xush kelibsiz!</b>

Ushbu bot oshxona faoliyatini to'liq avtomatlashtirish uchun xizmat qiladi:

👑 <b>Biznes Egasi:</b>
• Yangi tovarlarni rasmi va hisob narxi bilan kirim qilish
• Sotuvchidan pul qabul qilish va qarzni kamaytirish
• Oshxona tovarlari qoldig'i (ombor nazorati)

☕ <b>Sotuvchi:</b>
• Qulay kassa (Nonushta setlari, donabay tuxum/sosiska, choy, ichimliklar)
• <b>Erkin narx qo'yish:</b> Savatda narxni o'zgartirish imkoniyati
• Naqd va karta orqali tezkor chek chiqarish
• Doimiy tovar qoldiqlari ko'rinishi

👇 <b>Tizimga kirish uchun quyidagi tugmani bosing:</b>`;

      const keyboard = {
        inline_keyboard: [
          [
            {
              text: '🚀 Oshxona Ilovasini Ochish',
              web_app: { url: publicUrl }
            }
          ],
          [
            {
              text: '📊 Joriy Balans va Qoldiq',
              callback_data: 'check_balance'
            }
          ]
        ]
      };

      bot.sendMessage(chatId, welcomeText, {
        parse_mode: 'HTML',
        reply_markup: keyboard
      }).catch(e => console.error('[BOT] Send error:', e.message));
    });

    // Handle /balans or button callback
    async function sendBalanceReport(chatId) {
      if (!isOwnerChat(chatId)) {
        console.warn(`[BOT] Ruxsatsiz balans so'rovi: chat ${chatId}`);
        bot.sendMessage(chatId, `🔒 Bu hisobot faqat Biznes Egasi uchun.\n\nSizning Telegram ID: <code>${chatId}</code>\n(Egasi bo'lsangiz, shu raqamni administratorga yuboring.)`, { parse_mode: 'HTML' });
        return;
      }
      try {
        const balance = await getCashBalance();
        const todayRes = await query(`
          SELECT payment_method, COALESCE(SUM(total_amount), 0) as total, COUNT(*) as orders_cnt
          FROM orders
          WHERE DATE(created_at AT TIME ZONE 'Asia/Tashkent') = DATE(NOW() AT TIME ZONE 'Asia/Tashkent')
          GROUP BY payment_method
        `);
        const stockRes = await query(`SELECT COUNT(*) as low FROM products WHERE stock_quantity <= 5 AND is_active = TRUE AND track_stock`);

        const todayTotal = todayRes.rows.reduce((s, r) => s + parseFloat(r.total), 0);
        const ordersCount = todayRes.rows.reduce((s, r) => s + parseInt(r.orders_cnt), 0);
        const methodLines = todayRes.rows
          .map(r => `• ${paymentLabel(r.payment_method)}: ${formatMoney(r.total)} (${r.orders_cnt} ta)`)
          .join('\n') || '• Bugun savdo bo\'lmagan';

        const report = 
`📊 <b>YUNUSOBOD FAMILY OSHXONA — HISOBOT</b>
🗓 <i>Sana: ${new Date().toLocaleDateString('uz-UZ')}</i>

💵 <b>KASSA (NAQD):</b>
• Naqd savdo: <b>${formatMoney(balance.cash_sales)}</b>
• Kassadan xarajatlar: <b>${formatMoney(balance.total_expenses)}</b>
• Owner olib ketgan: <b>${formatMoney(balance.total_payouts)}</b>
• <b>Kassada bo'lishi kerak:</b> <code>${formatMoney(balance.cash_in_register)}</code>
• Ownerga to'g'ridan-to'g'ri tushgan (terminal, QR, karta): <b>${formatMoney(balance.owner_direct_sales)}</b>

🍳 <b>BUGUNGI SAVDO (KASSA):</b>
• Jami savdo: <b>${formatMoney(todayTotal)}</b> (${ordersCount} ta chek)
${methodLines}

📦 <b>OMBOR HOLATI:</b>
• Kam qolgan mahsulotlar (<= 5 dona): <b>${stockRes.rows[0].low} ta</b>`;

        const keyboard = {
          inline_keyboard: [
            [
              {
                text: '🍽 Mini Appga o‘tish',
                web_app: { url: publicUrl }
              }
            ]
          ]
        };

        bot.sendMessage(chatId, report, {
          parse_mode: 'HTML',
          reply_markup: keyboard
        });
      } catch (err) {
        console.error('[BOT] Balance report error:', err);
        bot.sendMessage(chatId, '❌ Balansni hisoblashda xatolik yuz berdi.');
      }
    }

    bot.onText(/\/balans/, (msg) => {
      sendBalanceReport(msg.chat.id);
    });

    bot.on('callback_query', (query) => {
      if (query.data === 'check_balance') {
        sendBalanceReport(query.message.chat.id);
        bot.answerCallbackQuery(query.id);
      }
    });

    bot.on('polling_error', (error) => {
      // Ignore common network timeout hiccups in polling
      if (!error.message.includes('EFATAL')) {
        console.warn('[BOT] Polling warning:', error.message);
      }
    });

  } catch (err) {
    console.error('[BOT] Failed to initialize bot:', err.message);
  }
}

module.exports = { initBot, getBot: () => bot };
