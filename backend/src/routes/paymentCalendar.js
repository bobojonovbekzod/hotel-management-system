const express = require('express');
const { PrismaClient } = require('@prisma/client');
const { authenticate, authorize } = require('../middleware/auth');
const reminderCron = require('../cron/paymentCalendarReminder');

const router = express.Router();
const prisma = new PrismaClient();

// Barcha endpointlar faqat owner uchun
router.use(authenticate, authorize('owner'));

const DEFAULT_CATEGORIES = [
  'Ijara',
  'Kommunal',
  'Soliq',
  'Kredit',
  'Maosh / Avans',
  'Tursbor',
  "Qo'riqlash",
  'Boshqa',
];

function parseMonthKey(raw) {
  if (typeof raw === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw.trim())) {
    const [y, m] = raw.trim().split('-').map(Number);
    return { year: y, month: m, monthKey: raw.trim() };
  }
  const now = reminderCron.getTashkentNow();
  return { year: now.year, month: now.month, monthKey: now.monthKey };
}

// GET /api/payment-calendar?month=YYYY-MM
router.get('/', async (req, res) => {
  try {
    const companyId = req.user.companyId;
    const { year, month, monthKey } = parseMonthKey(req.query.month);
    const today = reminderCron.getTashkentNow();
    const totalDays = reminderCron.daysInMonth(year, month);

    const [payments, branches, setting, customCategories] = await Promise.all([
      prisma.recurringPayment.findMany({
        where: { companyId, isActive: true },
        orderBy: [{ dayOfMonth: 'asc' }, { id: 'asc' }],
      }),
      prisma.branch.findMany({
        where: { companyId, isActive: true },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
      prisma.paymentReminderSetting.findUnique({
        where: { companyId },
      }),
      prisma.paymentCalendarCategory.findMany({
        where: { companyId },
        orderBy: { name: 'asc' },
      }),
    ]);

    const categorySet = new Set(DEFAULT_CATEGORIES);
    for (const c of customCategories) categorySet.add(c.name);
    for (const p of payments) {
      if (p.category) categorySet.add(p.category);
    }
    const categories = Array.from(categorySet);

    const paymentIds = payments.map((p) => p.id);
    const records = paymentIds.length
      ? await prisma.recurringPaymentRecord.findMany({
          where: { paymentId: { in: paymentIds }, monthKey },
        })
      : [];

    const recordMap = new Map(records.map((r) => [r.paymentId, r]));
    const branchMap = new Map(branches.map((b) => [b.id, b.name]));

    let paidCount = 0;
    let partialCount = 0;
    let unpaidCount = 0;
    let overdueCount = 0;
    let totalUzs = 0;
    let paidUzs = 0;
    let overdueUzs = 0;
    let totalUsd = 0;
    let paidUsd = 0;
    let overdueUsd = 0;

    const items = payments.map((p) => {
      const rec = recordMap.get(p.id);
      const effectiveDay = reminderCron.getEffectiveDay(year, month, p.dayOfMonth);
      const dueDate = `${year}-${String(month).padStart(2, '0')}-${String(effectiveDay).padStart(2, '0')}`;
      const daysLeft = reminderCron.diffDaysUtc(year, month, effectiveDay, today.year, today.month, today.day);
      const paymentStatus = rec?.paymentStatus || (rec?.isPaid ? 'paid' : 'unpaid');
      const isPaid = paymentStatus === 'paid';
      const isPartial = paymentStatus === 'partial';
      const paidCash = Number(rec?.paidCash || 0);
      const paidCashCurrency = rec?.paidCashCurrency || p.currency || 'UZS';
      const paidTransfer = Number(rec?.paidTransfer || 0);
      const paidTransferCurrency = rec?.paidTransferCurrency || p.currency || 'UZS';
      const paidTotal = Number(rec?.paidAmount ?? (paidCash + paidTransfer)) || 0;

      let status = 'upcoming';
      if (isPaid) status = 'paid';
      else if (isPartial) status = 'partial';
      else if (daysLeft < 0) status = 'overdue';
      else if (daysLeft === 0) status = 'today';
      else if (daysLeft <= 3) status = 'soon';

      if (isPaid) {
        paidCount++;
      } else {
        unpaidCount++;
        if (isPartial) partialCount++;
        if (daysLeft < 0) overdueCount++;
      }

      const amt = Number(p.amount) || 0;
      const rate = Number(rec?.usdRate) || 0;
      if (p.currency === 'USD') {
        totalUsd += amt;
      } else {
        totalUzs += amt;
      }

      let paidInItemCurrency = 0;
      if (p.currency === 'USD') {
        if (paidCash > 0) paidInItemCurrency += paidCashCurrency === 'USD' ? paidCash : (rate > 0 ? paidCash / rate : 0);
        if (paidTransfer > 0) paidInItemCurrency += paidTransferCurrency === 'USD' ? paidTransfer : (rate > 0 ? paidTransfer / rate : 0);
      } else {
        if (paidCash > 0) paidInItemCurrency += paidCashCurrency !== 'USD' ? paidCash : (rate > 0 ? paidCash * rate : 0);
        if (paidTransfer > 0) paidInItemCurrency += paidTransferCurrency !== 'USD' ? paidTransfer : (rate > 0 ? paidTransfer * rate : 0);
      }

      const remainingInItemCurrency = isPaid ? 0 : Math.max(0, amt - paidInItemCurrency);

      if (!isPaid && daysLeft < 0 && remainingInItemCurrency > 0) {
        if (p.currency === 'USD') overdueUsd += remainingInItemCurrency;
        else overdueUzs += remainingInItemCurrency;
      }

      if (paidCash > 0 || paidTransfer > 0) {
        if (paidCash > 0) {
          if (paidCashCurrency === 'USD') paidUsd += paidCash;
          else paidUzs += paidCash;
        }
        if (paidTransfer > 0) {
          if (paidTransferCurrency === 'USD') paidUsd += paidTransfer;
          else paidUzs += paidTransfer;
        }
      } else if (isPaid && amt > 0) {
        if (p.currency === 'USD') paidUsd += amt;
        else paidUzs += amt;
      }

      return {
        id: p.id,
        title: p.title,
        amount: amt,
        currency: p.currency || 'UZS',
        dayOfMonth: p.dayOfMonth,
        remindTime: p.remindTime || '09:00',
        effectiveDay,
        dueDate,
        daysLeft,
        branchId: p.branchId,
        branchName: p.branchId ? branchMap.get(p.branchId) || '' : '',
        category: p.category || '',
        payerCompany: p.payerCompany || '',
        hasBankDetails: Boolean(p.hasBankDetails),
        bankName: p.bankName || '',
        bankAccount: p.bankAccount || '',
        bankMfo: p.bankMfo || '',
        bankInn: p.bankInn || '',
        notes: p.notes || '',
        isPaid,
        isPartial,
        paymentStatus,
        paidCash,
        paidCashCurrency,
        paidTransfer,
        paidTransferCurrency,
        usdRate: rec?.usdRate ?? null,
        paidAt: rec?.paidAt || null,
        paidAmount: paidTotal,
        status,
        reminded3dAt: rec?.reminded3dAt || null,
        reminded1dAt: rec?.reminded1dAt || null,
        reminded0dAt: rec?.reminded0dAt || null,
        lastOverdueRemindedDate: rec?.lastOverdueRemindedDate || null,
      };
    });

    res.json({
      success: true,
      data: {
        monthKey,
        year,
        month,
        daysInMonth: totalDays,
        today: today.dateStr,
        branches,
        categories,
        items,
        summary: {
          totalCount: items.length,
          paidCount,
          partialCount,
          unpaidCount,
          overdueCount,
          totalUzs,
          paidUzs,
          unpaidUzs: Math.max(0, totalUzs - paidUzs),
          overdueUzs,
          totalUsd,
          paidUsd,
          unpaidUsd: Math.max(0, totalUsd - paidUsd),
          overdueUsd,
        },
        settings: {
          enabled: setting ? setting.enabled : true,
          telegramEnabled: setting ? setting.telegramEnabled : true,
          telegramBotToken: setting?.telegramBotToken || '',
          telegramChatId: setting?.telegramChatId || '',
          hasEnvTelegram: Boolean(
            (process.env.PAYMENT_REMINDER_BOT_TOKEN || process.env.MARKETING_REPORT_BOT_TOKEN) &&
            process.env.PAYMENT_REMINDER_CHAT_ID
          ),
          smsEnabled: setting ? setting.smsEnabled : false,
          smsPhone: setting?.smsPhone || '',
          remindTime: setting?.remindTime || '09:00',
        },
      },
    });
  } catch (err) {
    console.error('[PAYMENT-CALENDAR] GET error:', err);
    res.status(500).json({ success: false, message: "To'lov kalendarini yuklashda xatolik." });
  }
});

// POST /api/payment-calendar/categories
router.post('/categories', async (req, res) => {
  try {
    const companyId = req.user.companyId;
    const name = String(req.body?.name || '').trim();
    if (!name) {
      return res.status(400).json({ success: false, message: 'Kategoriya nomini kiriting.' });
    }
    const saved = await prisma.paymentCalendarCategory.upsert({
      where: { companyId_name: { companyId, name } },
      create: { companyId, name },
      update: {},
    });
    res.status(201).json({ success: true, data: saved });
  } catch (err) {
    console.error('[PAYMENT-CALENDAR] POST category error:', err);
    res.status(500).json({ success: false, message: "Kategoriyani qo'shishda xatolik." });
  }
});

// POST /api/payment-calendar
router.post('/', async (req, res) => {
  try {
    const companyId = req.user.companyId;
    const {
      title,
      amount,
      currency,
      dayOfMonth,
      remindTime,
      branchId,
      category,
      payerCompany,
      hasBankDetails,
      bankName,
      bankAccount,
      bankMfo,
      bankInn,
      notes,
    } = req.body || {};

    const cleanTime =
      typeof remindTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(remindTime.trim())
        ? remindTime.trim()
        : '09:00';

    const cleanTitle = String(title || '').trim();
    if (!cleanTitle) {
      return res.status(400).json({ success: false, message: "To'lov nomini kiriting." });
    }

    const dayNum = parseInt(dayOfMonth, 10);
    if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > 31) {
      return res.status(400).json({ success: false, message: "Oyning kunini 1 dan 31 gacha kiriting." });
    }

    const parsedAmount = Number(amount) || 0;
    if (parsedAmount < 0) {
      return res.status(400).json({ success: false, message: "Summa manfiy bo'lishi mumkin emas." });
    }

    const validCurrency = currency === 'USD' ? 'USD' : 'UZS';
    const parsedBranchId = branchId ? parseInt(branchId, 10) : null;
    const withBank = Boolean(hasBankDetails);
    const cleanStr = (v) => (v !== undefined && v !== null && String(v).trim() ? String(v).trim() : null);

    const created = await prisma.recurringPayment.create({
      data: {
        companyId,
        branchId: Number.isInteger(parsedBranchId) ? parsedBranchId : null,
        title: cleanTitle,
        amount: parsedAmount,
        currency: validCurrency,
        dayOfMonth: dayNum,
        remindTime: cleanTime,
        category: cleanStr(category),
        payerCompany: cleanStr(payerCompany),
        hasBankDetails: withBank,
        bankName: withBank ? cleanStr(bankName) : null,
        bankAccount: withBank ? cleanStr(bankAccount) : null,
        bankMfo: withBank ? cleanStr(bankMfo) : null,
        bankInn: withBank ? cleanStr(bankInn) : null,
        notes: cleanStr(notes),
        isActive: true,
        createdById: req.user.id,
      },
    });

    res.status(201).json({ success: true, data: created });
  } catch (err) {
    console.error('[PAYMENT-CALENDAR] POST error:', err);
    res.status(500).json({ success: false, message: "To'lovni saqlashda xatolik." });
  }
});

// PUT /api/payment-calendar/settings
router.put('/settings', async (req, res) => {
  try {
    const companyId = req.user.companyId;
    const {
      enabled,
      telegramEnabled,
      telegramBotToken,
      telegramChatId,
      smsEnabled,
      smsPhone,
      remindTime,
    } = req.body || {};

    const cleanTime =
      typeof remindTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(remindTime.trim())
        ? remindTime.trim()
        : '09:00';

    const saved = await prisma.paymentReminderSetting.upsert({
      where: { companyId },
      create: {
        companyId,
        enabled: enabled !== undefined ? Boolean(enabled) : true,
        telegramEnabled: telegramEnabled !== undefined ? Boolean(telegramEnabled) : true,
        telegramBotToken: telegramBotToken ? String(telegramBotToken).trim() : null,
        telegramChatId: telegramChatId ? String(telegramChatId).trim() : null,
        smsEnabled: smsEnabled !== undefined ? Boolean(smsEnabled) : false,
        smsPhone: smsPhone ? String(smsPhone).trim() : null,
        remindTime: cleanTime,
      },
      update: {
        enabled: enabled !== undefined ? Boolean(enabled) : true,
        telegramEnabled: telegramEnabled !== undefined ? Boolean(telegramEnabled) : true,
        telegramBotToken: telegramBotToken !== undefined ? (String(telegramBotToken).trim() || null) : undefined,
        telegramChatId: telegramChatId !== undefined ? (String(telegramChatId).trim() || null) : undefined,
        smsEnabled: smsEnabled !== undefined ? Boolean(smsEnabled) : false,
        smsPhone: smsPhone !== undefined ? (String(smsPhone).trim() || null) : undefined,
        remindTime: cleanTime,
      },
    });

    res.json({ success: true, data: saved });
  } catch (err) {
    console.error('[PAYMENT-CALENDAR] settings error:', err);
    res.status(500).json({ success: false, message: 'Sozlamalarni saqlashda xatolik.' });
  }
});

// POST /api/payment-calendar/test-reminder
router.post('/test-reminder', async (req, res) => {
  try {
    const result = await reminderCron.sendTestReminder(req.user.companyId);
    const anyOk = result.telegram.ok || result.sms.ok;
    res.json({
      success: anyOk,
      data: result,
      message: anyOk
        ? 'Test xabar muvaffaqiyatli yuborildi!'
        : result.telegram.error || result.sms.error || 'Hech qaysi kanal yoqilmagan yoki sozlanmagan.',
    });
  } catch (err) {
    console.error('[PAYMENT-CALENDAR] test-reminder error:', err);
    res.status(500).json({ success: false, message: err.message || 'Test xabar yuborishda xatolik.' });
  }
});

// POST /api/payment-calendar/send-now
router.post('/send-now', async (req, res) => {
  try {
    const result = await reminderCron.runPaymentReminders({
      companyId: req.user.companyId,
      force: true,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    console.error('[PAYMENT-CALENDAR] send-now error:', err);
    res.status(500).json({ success: false, message: err.message || 'Eslatma yuborishda xatolik.' });
  }
});

// PUT /api/payment-calendar/:id
router.put('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const companyId = req.user.companyId;
    const existing = await prisma.recurringPayment.findFirst({
      where: { id, companyId },
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: "To'lov topilmadi." });
    }

    const {
      title,
      amount,
      currency,
      dayOfMonth,
      remindTime,
      branchId,
      category,
      payerCompany,
      hasBankDetails,
      bankName,
      bankAccount,
      bankMfo,
      bankInn,
      notes,
    } = req.body || {};
    const cleanTitle = title !== undefined ? String(title).trim() : existing.title;
    if (!cleanTitle) {
      return res.status(400).json({ success: false, message: "To'lov nomini kiriting." });
    }

    const dayNum = dayOfMonth !== undefined ? parseInt(dayOfMonth, 10) : existing.dayOfMonth;
    if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > 31) {
      return res.status(400).json({ success: false, message: "Oyning kunini 1 dan 31 gacha kiriting." });
    }

    const parsedAmount = amount !== undefined ? Number(amount) || 0 : existing.amount;
    if (parsedAmount < 0) {
      return res.status(400).json({ success: false, message: "Summa manfiy bo'lishi mumkin emas." });
    }

    const validCurrency = currency !== undefined ? (currency === 'USD' ? 'USD' : 'UZS') : existing.currency;
    const parsedBranchId = branchId !== undefined ? (branchId ? parseInt(branchId, 10) : null) : existing.branchId;
    const cleanTime =
      remindTime !== undefined
        ? (typeof remindTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(remindTime.trim()) ? remindTime.trim() : '09:00')
        : (existing.remindTime || '09:00');

    const withBank = hasBankDetails !== undefined ? Boolean(hasBankDetails) : existing.hasBankDetails;
    const cleanStr = (v) => (v !== undefined && v !== null && String(v).trim() ? String(v).trim() : null);

    const updated = await prisma.recurringPayment.update({
      where: { id },
      data: {
        title: cleanTitle,
        amount: parsedAmount,
        currency: validCurrency,
        dayOfMonth: dayNum,
        remindTime: cleanTime,
        branchId: Number.isInteger(parsedBranchId) ? parsedBranchId : null,
        category: category !== undefined ? cleanStr(category) : existing.category,
        payerCompany: payerCompany !== undefined ? cleanStr(payerCompany) : existing.payerCompany,
        hasBankDetails: withBank,
        bankName: withBank ? (bankName !== undefined ? cleanStr(bankName) : existing.bankName) : null,
        bankAccount: withBank ? (bankAccount !== undefined ? cleanStr(bankAccount) : existing.bankAccount) : null,
        bankMfo: withBank ? (bankMfo !== undefined ? cleanStr(bankMfo) : existing.bankMfo) : null,
        bankInn: withBank ? (bankInn !== undefined ? cleanStr(bankInn) : existing.bankInn) : null,
        notes: notes !== undefined ? cleanStr(notes) : existing.notes,
      },
    });

    res.json({ success: true, data: updated });
  } catch (err) {
    console.error('[PAYMENT-CALENDAR] PUT error:', err);
    res.status(500).json({ success: false, message: "To'lovni yangilashda xatolik." });
  }
});

// DELETE /api/payment-calendar/:id
router.delete('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const companyId = req.user.companyId;
    const existing = await prisma.recurringPayment.findFirst({
      where: { id, companyId },
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: "To'lov topilmadi." });
    }

    await prisma.recurringPayment.delete({ where: { id } });
    res.json({ success: true });
  } catch (err) {
    console.error('[PAYMENT-CALENDAR] DELETE error:', err);
    res.status(500).json({ success: false, message: "To'lovni o'chirishda xatolik." });
  }
});

// POST /api/payment-calendar/:id/toggle-paid
router.post('/:id/toggle-paid', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const companyId = req.user.companyId;
    const existing = await prisma.recurringPayment.findFirst({
      where: { id, companyId },
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: "To'lov topilmadi." });
    }

    const { monthKey } = parseMonthKey(req.body?.monthKey);
    const paidCash = Math.max(0, Number(req.body?.paidCash) || 0);
    const paidTransfer = Math.max(0, Number(req.body?.paidTransfer) || 0);
    const paidCashCurrency = req.body?.paidCashCurrency === 'USD' ? 'USD' : 'UZS';
    const paidTransferCurrency = req.body?.paidTransferCurrency === 'USD' ? 'USD' : 'UZS';
    const parsedUsdRate = Number(req.body?.usdRate) > 0 ? Number(req.body.usdRate) : null;
    const rawStatus = req.body?.paymentStatus;

    let paymentStatus = 'unpaid';
    if (rawStatus === 'paid' || rawStatus === 'partial' || rawStatus === 'unpaid') {
      paymentStatus = rawStatus;
    } else if (req.body?.isPaid) {
      paymentStatus = 'paid';
    }

    const isPaid = paymentStatus === 'paid';
    const sumPaid = paidCash + paidTransfer;
    const paidAmount =
      paymentStatus === 'unpaid'
        ? 0
        : sumPaid > 0
        ? sumPaid
        : isPaid
        ? Number(existing.amount) || 0
        : 0;

    const record = await prisma.recurringPaymentRecord.upsert({
      where: {
        paymentId_monthKey: {
          paymentId: id,
          monthKey,
        },
      },
      create: {
        paymentId: id,
        monthKey,
        isPaid,
        paymentStatus,
        paidCash: paymentStatus === 'unpaid' ? 0 : paidCash,
        paidCashCurrency,
        paidTransfer: paymentStatus === 'unpaid' ? 0 : paidTransfer,
        paidTransferCurrency,
        usdRate: paymentStatus === 'unpaid' ? null : parsedUsdRate,
        paidAt: paymentStatus === 'unpaid' ? null : new Date(),
        paidAmount: paymentStatus === 'unpaid' ? null : paidAmount,
        paidById: paymentStatus === 'unpaid' ? null : req.user.id,
      },
      update: {
        isPaid,
        paymentStatus,
        paidCash: paymentStatus === 'unpaid' ? 0 : paidCash,
        paidCashCurrency,
        paidTransfer: paymentStatus === 'unpaid' ? 0 : paidTransfer,
        paidTransferCurrency,
        usdRate: paymentStatus === 'unpaid' ? null : parsedUsdRate,
        paidAt: paymentStatus === 'unpaid' ? null : new Date(),
        paidAmount: paymentStatus === 'unpaid' ? null : paidAmount,
        paidById: paymentStatus === 'unpaid' ? null : req.user.id,
      },
    });

    res.json({ success: true, data: record });
  } catch (err) {
    console.error('[PAYMENT-CALENDAR] toggle-paid error:', err);
    res.status(500).json({ success: false, message: "To'lov holatini o'zgartirishda xatolik." });
  }
});

module.exports = router;

