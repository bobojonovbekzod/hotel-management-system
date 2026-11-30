const cron = require('node-cron');
const { PrismaClient } = require('@prisma/client');
const eskiz = require('../services/eskizService');

const prisma = new PrismaClient();
const TZ_OFFSET_MS = 5 * 60 * 60 * 1000;

function getTashkentTodayParts() {
  const now = new Date(Date.now() + TZ_OFFSET_MS);
  return {
    year: now.getUTCFullYear(),
    month: now.getUTCMonth() + 1,
    day: now.getUTCDate(),
    dateStr: now.toISOString().slice(0, 10),
  };
}

function formatBirthdayMessage(template, user) {
  const rawTpl = template || eskiz.DEFAULT_BIRTHDAY_TEMPLATE;
  const fullName = (user.name || 'Hamkasb').trim();
  const branchName = user.branch?.name || 'Family Hotel';
  return rawTpl
    .replace(/\{name\}|\{ism\}/gi, fullName)
    .replace(/\{branch\}|\{filial\}/gi, branchName)
    .replace(/[‘’`ʻʼ]/g, "'");
}

async function runBirthdayCheck({ force = false } = {}) {
  const cfg = eskiz.readConfig();
  if (!force && !cfg.autoBirthdayEnabled) {
    return { skipped: true, reason: 'autoBirthdayEnabled is false' };
  }
  if (!cfg.email || !cfg.secretKey) {
    return { skipped: true, reason: 'Eskiz API configured emas' };
  }

  const { year, month, day, dateStr } = getTashkentTodayParts();

  const activeStaff = await prisma.user.findMany({
    where: {
      isActive: true,
      birthDate: { not: null },
      role: { not: 'superadmin' },
    },
    include: {
      branch: { select: { id: true, name: true } },
    },
  });

  const sentLog = { ...(cfg.birthdaySentLog || {}) };
  const toSend = [];

  for (const u of activeStaff) {
    if (!u.birthDate) continue;
    const bd = new Date(u.birthDate);
    const bMonth = bd.getUTCMonth() + 1;
    const bDay = bd.getUTCDate();
    if (bMonth !== month || bDay !== day) continue;

    const validPhone = eskiz.normalizeUzPhone(u.phone);
    if (!validPhone) continue;

    const logKey = `${year}_${u.id}`;
    if (!force && sentLog[logKey]) continue;

    toSend.push({
      user: u,
      phone: validPhone,
      logKey,
      text: formatBirthdayMessage(cfg.birthdayTemplate, u),
    });
  }

  if (toSend.length === 0) {
    return { sent: 0, date: dateStr };
  }

  let sentCount = 0;
  for (const item of toSend) {
    try {
      await eskiz.sendPersonalizedSmsList(
        [{ phone: item.phone, text: item.text, name: item.user.name }],
        {
          type: 'birthday_auto',
          branchLabel: `🎂 Tug'ilgan kun: ${item.user.name} (${item.user.branch?.name || 'Bosh ofis'})`,
          userName: 'Avtomatik (Tug‘ilgan kun)',
        }
      );
      sentLog[item.logKey] = dateStr;
      sentCount++;
    } catch (e) {
      console.error(`[BIRTHDAY_SMS] Xato (${item.user.name}):`, e.message);
    }
  }

  eskiz.writeConfig({ birthdaySentLog: sentLog });
  return { sent: sentCount, date: dateStr };
}

function initStaffBirthdaySms() {
  // Har kuni ertalab Toshkent vaqti bilan soat 09:00 da (04:00 UTC) tekshiradi
  cron.schedule('0 4 * * *', () => {
    runBirthdayCheck().catch((e) => console.error('[BIRTHDAY_SMS] Cron xato:', e.message));
  });
  console.log('🎂 Xodimlar tug\'ilgan kuni SMS xabarnomasi cron ishga tushdi (09:00 Toshkent)');
}

initStaffBirthdaySms.runBirthdayCheck = runBirthdayCheck;
initStaffBirthdaySms.formatBirthdayMessage = formatBirthdayMessage;

module.exports = initStaffBirthdaySms;
