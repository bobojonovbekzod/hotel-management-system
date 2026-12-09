const cron = require('node-cron');
const TelegramBotModule = require('node-telegram-bot-api');
const TelegramBot = TelegramBotModule.default || TelegramBotModule;
const { PrismaClient } = require('@prisma/client');
const eskiz = require('../services/eskizService');

const prisma = new PrismaClient();
const TZ_OFFSET_MS = 5 * 60 * 60 * 1000;

function getTashkentNow() {
  const now = new Date(Date.now() + TZ_OFFSET_MS);
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;
  const day = now.getUTCDate();
  const hours = now.getUTCHours();
  const minutes = now.getUTCMinutes();
  const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const monthKey = `${year}-${String(month).padStart(2, '0')}`;
  const timeStr = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  return { year, month, day, hours, minutes, dateStr, monthKey, timeStr };
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function getEffectiveDay(year, month, dayOfMonth) {
  const maxDay = daysInMonth(year, month);
  return Math.max(1, Math.min(Number(dayOfMonth) || 1, maxDay));
}

function makeMonthKey(year, month) {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function diffDaysUtc(targetY, targetM, targetD, todayY, todayM, todayD) {
  const targetMs = Date.UTC(targetY, targetM - 1, targetD);
  const todayMs = Date.UTC(todayY, todayM - 1, todayD);
  return Math.round((targetMs - todayMs) / 86400000);
}

function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatMoney(amount, currency = 'UZS') {
  const n = Math.round(Number(amount) || 0);
  const formatted = n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return currency === 'USD' ? `$${formatted}` : `${formatted} so'm`;
}

async function sendTelegramMessage(botToken, chatId, text) {
  const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    }),
    signal: AbortSignal.timeout(15000),
  });
  const body = await res.json().catch(() => ({}));
  if (!body.ok) {
    throw new Error(body.description || `Telegram HTTP ${res.status}`);
  }
  return body;
}

async function resolveChannels(setting, companyId) {
  const telegramEnabled = setting ? Boolean(setting.telegramEnabled) : true;
  const botToken =
    (setting?.telegramBotToken || '').trim() ||
    (process.env.PAYMENT_REMINDER_BOT_TOKEN || '').trim() ||
    (process.env.MARKETING_REPORT_BOT_TOKEN || '').trim();
  const chatId =
    (setting?.telegramChatId || '').trim() ||
    (process.env.PAYMENT_REMINDER_CHAT_ID || '').trim();

  const smsEnabled = setting ? Boolean(setting.smsEnabled) : false;
  let smsPhone = (setting?.smsPhone || '').trim();

  if (smsEnabled && !smsPhone && companyId) {
    const owner = await prisma.user.findFirst({
      where: { companyId, role: 'owner', isActive: true, phone: { not: null } },
      select: { phone: true },
    });
    smsPhone = (owner?.phone || '').trim();
  }

  return {
    telegramEnabled,
    botToken,
    chatId,
    smsEnabled,
    smsPhone: eskiz.normalizeUzPhone(smsPhone),
  };
}

function buildTelegramText(items, todayStr) {
  const overdue = items.filter((i) => i.stage === 'overdue');
  const today = items.filter((i) => i.stage === '0d');
  const in1d = items.filter((i) => i.stage === '1d');
  const in3d = items.filter((i) => i.stage === '3d');

  const lines = [`📅 <b>To'lov kalendari eslatmasi</b> (${todayStr})`];

  const renderItem = (item) => {
    const branch = item.branchName ? ` · ${escHtml(item.branchName)}` : '';
    const amount = item.payment.amount > 0 ? ` — <b>${formatMoney(item.payment.amount, item.payment.currency)}</b>` : '';
    const extra = item.stage === 'overdue' ? ` (${Math.abs(item.diffDays)} kun kechikdi)` : ` (${item.dueDate})`;
    const partialTag = item.partialInfo ? ` [Qisman: ${item.partialInfo}]` : '';
    let line = `• ${escHtml(item.payment.title)}${branch}${amount}${extra}${partialTag}`;
    const subParts = [];
    if (item.payment.payerCompany) subParts.push(`Firma: ${escHtml(item.payment.payerCompany)}`);
    if (item.payment.hasBankDetails) {
      if (item.payment.bankName) subParts.push(`Bank: ${escHtml(item.payment.bankName)}`);
      if (item.payment.bankAccount) subParts.push(`H/R: <code>${escHtml(item.payment.bankAccount)}</code>`);
      if (item.payment.bankMfo) subParts.push(`MFO: ${escHtml(item.payment.bankMfo)}`);
      if (item.payment.bankInn) subParts.push(`INN: ${escHtml(item.payment.bankInn)}`);
    }
    if (subParts.length) {
      line += `\n   <i>${subParts.join(' | ')}</i>`;
    }
    return line;
  };

  if (overdue.length) {
    lines.push('', '🚨 <b>Muddati o\'tgan (hali to\'lanmagan):</b>');
    overdue.forEach((i) => lines.push(renderItem(i)));
  }
  if (today.length) {
    lines.push('', '🔴 <b>Bugun to\'lang:</b>');
    today.forEach((i) => lines.push(renderItem(i)));
  }
  if (in1d.length) {
    lines.push('', '⚠️ <b>1 kun qoldi (ertaga):</b>');
    in1d.forEach((i) => lines.push(renderItem(i)));
  }
  if (in3d.length) {
    lines.push('', '⏳ <b>3 kun qoldi:</b>');
    in3d.forEach((i) => lines.push(renderItem(i)));
  }

  lines.push('', "<i>To'lov amalga oshirilgach, tizimda «To'ladim» deb belgilang.</i>");
  return lines.join('\n').slice(0, 4000);
}

function buildSmsText(items) {
  const parts = items.map((item) => {
    const label =
      item.stage === 'overdue'
        ? `muddati o'tgan (${Math.abs(item.diffDays)} kun)`
        : item.stage === '0d'
        ? "bugun to'lang"
        : item.stage === '1d'
        ? '1 kun qoldi'
        : '3 kun qoldi';
    const amt = item.payment.amount > 0 ? ` ${formatMoney(item.payment.amount, item.payment.currency)}` : '';
    return `${item.payment.title}${amt} (${label})`;
  });
  return `To'lov eslatmasi: ${parts.join('; ')}. To'lagach tizimda belgilang.`
    .replace(/[‘’`ʻʼ]/g, "'")
    .slice(0, 450);
}

async function runPaymentReminders({ companyId = null, force = false } = {}) {
  const today = getTashkentNow();
  const nextMonthYear = today.month === 12 ? today.year + 1 : today.year;
  const nextMonthNum = today.month === 12 ? 1 : today.month + 1;
  const curMonthKey = makeMonthKey(today.year, today.month);
  const nextMonthKey = makeMonthKey(nextMonthYear, nextMonthNum);

  const paymentsWhere = { isActive: true };
  if (companyId) paymentsWhere.companyId = companyId;

  const allPayments = await prisma.recurringPayment.findMany({
    where: paymentsWhere,
    orderBy: [{ dayOfMonth: 'asc' }, { id: 'asc' }],
  });

  if (allPayments.length === 0) {
    return { checked: 0, sentCompanies: 0, remindersCount: 0 };
  }

  const byCompany = new Map();
  for (const p of allPayments) {
    if (!byCompany.has(p.companyId)) byCompany.set(p.companyId, []);
    byCompany.get(p.companyId).push(p);
  }

  let sentCompanies = 0;
  let totalReminders = 0;
  const details = [];

  for (const [compId, payments] of byCompany.entries()) {
    const setting = await prisma.paymentReminderSetting.findUnique({
      where: { companyId: compId },
    });

    if (!force && setting && !setting.enabled) {
      continue;
    }

    const defaultRemindTime = (setting?.remindTime || '09:00').trim();
    const channels = await resolveChannels(setting, compId);
    const canTelegram = channels.telegramEnabled && Boolean(channels.botToken && channels.chatId);
    const canSms = channels.smsEnabled && Boolean(channels.smsPhone);

    if (!canTelegram && !canSms) {
      if (force) {
        details.push({ companyId: compId, skipped: true, reason: 'Telegram yoki SMS sozlanmagan' });
      }
      continue;
    }

    const paymentIds = payments.map((p) => p.id);
    const [records, branches] = await Promise.all([
      prisma.recurringPaymentRecord.findMany({
        where: {
          paymentId: { in: paymentIds },
          monthKey: { in: [curMonthKey, nextMonthKey] },
        },
      }),
      prisma.branch.findMany({
        where: { companyId: compId },
        select: { id: true, name: true },
      }),
    ]);

    const branchMap = new Map(branches.map((b) => [b.id, b.name]));
    const recordMap = new Map(records.map((r) => [`${r.paymentId}_${r.monthKey}`, r]));

    const dueItems = [];
    const monthsToCheck = [
      { year: today.year, month: today.month, monthKey: curMonthKey, allowOverdue: true },
      { year: nextMonthYear, month: nextMonthNum, monthKey: nextMonthKey, allowOverdue: false },
    ];

    for (const payment of payments) {
      const pRemindTime = (payment.remindTime || defaultRemindTime).trim();
      if (!force && today.timeStr < pRemindTime) continue;

      for (const mInfo of monthsToCheck) {
        const rec = recordMap.get(`${payment.id}_${mInfo.monthKey}`);
        if (rec?.isPaid) continue;

        const effDay = getEffectiveDay(mInfo.year, mInfo.month, payment.dayOfMonth);
        const diffDays = diffDaysUtc(mInfo.year, mInfo.month, effDay, today.year, today.month, today.day);
        const dueDate = `${mInfo.year}-${String(mInfo.month).padStart(2, '0')}-${String(effDay).padStart(2, '0')}`;

        let stage = null;
        if (diffDays === 3 && (force || !rec?.reminded3dAt)) {
          stage = '3d';
        } else if (diffDays === 1 && (force || !rec?.reminded1dAt)) {
          stage = '1d';
        } else if (diffDays === 0 && (force || !rec?.reminded0dAt)) {
          stage = '0d';
        } else if (mInfo.allowOverdue && diffDays < 0 && (force || rec?.lastOverdueRemindedDate !== today.dateStr)) {
          stage = 'overdue';
        }

        if (stage) {
          let partialInfo = '';
          if (rec?.paymentStatus === 'partial') {
            const pParts = [];
            if (rec.paidCash > 0) pParts.push(`Naqd ${formatMoney(rec.paidCash, rec.paidCashCurrency || payment.currency)}`);
            if (rec.paidTransfer > 0) pParts.push(`Perech. ${formatMoney(rec.paidTransfer, rec.paidTransferCurrency || payment.currency)}`);
            partialInfo = pParts.join(', ') || "qisman to'langan";
          }
          dueItems.push({
            payment,
            monthKey: mInfo.monthKey,
            dueDate,
            diffDays,
            stage,
            partialInfo,
            branchName: payment.branchId ? branchMap.get(payment.branchId) || '' : '',
          });
        }
      }
    }

    if (dueItems.length === 0) {
      if (force) {
        details.push({ companyId: compId, sent: false, reason: "Hozircha eslatma yuboriladigan to'lov yo'q" });
      }
      continue;
    }

    let telegramSent = false;
    let smsSent = false;
    let telegramError = null;
    let smsError = null;

    if (canTelegram) {
      try {
        const text = buildTelegramText(dueItems, today.dateStr);
        await sendTelegramMessage(channels.botToken, channels.chatId, text);
        telegramSent = true;
      } catch (err) {
        telegramError = err.message;
        console.error(`[PAYMENT-CALENDAR] Telegram xato (company ${compId}):`, err.message);
      }
    }

    if (canSms) {
      try {
        const smsText = buildSmsText(dueItems);
        await eskiz.sendPersonalizedSmsList(
          [{ phone: channels.smsPhone, text: smsText, name: 'Owner' }],
          {
            type: 'payment_reminder',
            branchLabel: "To'lov kalendari eslatmasi",
            userName: 'Avtomatik (Kalendar)',
          }
        );
        smsSent = true;
      } catch (err) {
        smsError = err.message;
        console.error(`[PAYMENT-CALENDAR] SMS xato (company ${compId}):`, err.message);
      }
    }

    if (telegramSent || smsSent) {
      const nowDate = new Date();
      for (const item of dueItems) {
        const updateData = {};
        if (item.stage === '3d') updateData.reminded3dAt = nowDate;
        if (item.stage === '1d') updateData.reminded1dAt = nowDate;
        if (item.stage === '0d') updateData.reminded0dAt = nowDate;
        if (item.stage === 'overdue') updateData.lastOverdueRemindedDate = today.dateStr;

        await prisma.recurringPaymentRecord.upsert({
          where: {
            paymentId_monthKey: {
              paymentId: item.payment.id,
              monthKey: item.monthKey,
            },
          },
          create: {
            paymentId: item.payment.id,
            monthKey: item.monthKey,
            isPaid: false,
            ...updateData,
          },
          update: updateData,
        });
      }

      sentCompanies++;
      totalReminders += dueItems.length;
    }

    details.push({
      companyId: compId,
      remindersCount: dueItems.length,
      telegramSent,
      telegramError,
      smsSent,
      smsError,
    });
  }

  return {
    checked: allPayments.length,
    sentCompanies,
    remindersCount: totalReminders,
    details,
  };
}

async function sendTestReminder(companyId) {
  const setting = await prisma.paymentReminderSetting.findUnique({
    where: { companyId },
  });
  const channels = await resolveChannels(setting, companyId);
  const today = getTashkentNow();

  const result = {
    telegram: { attempted: false, ok: false, error: null },
    sms: { attempted: false, ok: false, error: null },
  };

  if (channels.telegramEnabled && channels.botToken && channels.chatId) {
    result.telegram.attempted = true;
    try {
      await sendTelegramMessage(
        channels.botToken,
        channels.chatId,
        `✅ <b>To'lov kalendari eslatmasi ulangan!</b>\n\nSana: ${today.dateStr} (${today.timeStr})\nBu test xabari. To'lovlarga 3 kun qolganda, 1 kun qolganda va to'lov kuni avtomatik eslatma yuboriladi.`
      );
      result.telegram.ok = true;
    } catch (err) {
      result.telegram.error = err.message;
    }
  } else if (channels.telegramEnabled) {
    result.telegram.error = 'Bot token yoki Chat ID kiritilmagan';
  }

  if (channels.smsEnabled && channels.smsPhone) {
    result.sms.attempted = true;
    try {
      await eskiz.sendPersonalizedSmsList(
        [
          {
            phone: channels.smsPhone,
            text: `To'lov kalendari test xabari (${today.dateStr}). Eslatmalar muvaffaqiyatli ulandi.`,
            name: 'Owner',
          },
        ],
        {
          type: 'payment_reminder_test',
          branchLabel: "To'lov kalendari (Test)",
          userName: 'Owner',
        }
      );
      result.sms.ok = true;
    } catch (err) {
      result.sms.error = err.message;
    }
  } else if (channels.smsEnabled) {
    result.sms.error = "Telefon raqam noto'g'ri yoki kiritilmagan";
  }

  return result;
}

function setupPaymentBot() {
  const token = (process.env.PAYMENT_REMINDER_BOT_TOKEN || '').trim();
  if (!token) return;

  try {
    const bot = new TelegramBot(token, { polling: true });
    bot.on('polling_error', (err) => {
      console.error('[PAYMENT-CALENDAR-BOT] polling:', err.message);
    });

    bot.onText(/\/start/, async (msg) => {
      const chatId = String(msg.chat.id);
      try {
        if ((process.env.PAYMENT_REMINDER_CHAT_ID || '').trim()) {
          await bot.sendMessage(chatId, "✅ Bot allaqachon sozlangan. Eslatmalar har kuni 09:00 da yuboriladi.");
          return;
        }

        const company = await prisma.company.findFirst({
          where: { isActive: true },
          orderBy: { id: 'asc' },
          select: { id: true },
        });
        const companyId = company?.id || 1;

        const existing = await prisma.paymentReminderSetting.findUnique({
          where: { companyId },
        });

        if (!existing?.telegramChatId) {
          await prisma.paymentReminderSetting.upsert({
            where: { companyId },
            create: {
              companyId,
              enabled: true,
              telegramEnabled: true,
              telegramChatId: chatId,
              remindTime: '09:00',
            },
            update: {
              telegramEnabled: true,
              telegramChatId: chatId,
            },
          });
          await bot.sendMessage(
            chatId,
            "✅ To'lov kalendari eslatmalari ushbu chatga muvaffaqiyatli ulandi!\n\nHar kuni soat 09:00 da to'lov eslatmalari shu yerga keladi."
          );
          console.log(`[PAYMENT-CALENDAR-BOT] Owner chat ulandi: ${chatId} (companyId=${companyId})`);
        } else if (existing.telegramChatId === chatId) {
          await bot.sendMessage(
            chatId,
            "✅ Sizning chatingiz allaqachon ulangan! Har kuni soat 09:00 da eslatmalar keladi."
          );
        } else {
          await bot.sendMessage(
            chatId,
            "⚠️ Bu bot allaqachon boshqa owner chatiga ulangan."
          );
        }
      } catch (err) {
        console.error('[PAYMENT-CALENDAR-BOT] /start xato:', err.message);
      }
    });

    console.log("🤖 To'lov kalendari Telegram boti ishga tushdi (/start qabul qiladi)");
  } catch (err) {
    console.error('[PAYMENT-CALENDAR-BOT] ishga tushmadi:', err.message);
  }
}

function initPaymentCalendarReminder() {
  setupPaymentBot();
  // Har 15 daqiqada tekshiradi; har kompaniyaning remindTime vaqti yetganda bir marta yuboradi
  cron.schedule('*/15 * * * *', () => {
    runPaymentReminders().catch((err) =>
      console.error('[PAYMENT-CALENDAR] Cron xato:', err.message)
    );
  });
  console.log("📅 To'lov kalendari eslatma croni ishga tushdi (har 15 daqiqada tekshiradi)");
}

initPaymentCalendarReminder.runPaymentReminders = runPaymentReminders;
initPaymentCalendarReminder.sendTestReminder = sendTestReminder;
initPaymentCalendarReminder.getTashkentNow = getTashkentNow;
initPaymentCalendarReminder.daysInMonth = daysInMonth;
initPaymentCalendarReminder.getEffectiveDay = getEffectiveDay;
initPaymentCalendarReminder.diffDaysUtc = diffDaysUtc;

module.exports = initPaymentCalendarReminder;

