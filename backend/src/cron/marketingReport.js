// Marketing: har kuni ertalab kechagi kun hisobotini Telegram guruhga yuboradi (reklama, Instagram, postlar, lidlar).
// Faqat O'QIYDI. Alohida bot kerak: MARKETING_REPORT_BOT_TOKEN + MARKETING_REPORT_CHAT_ID (guruh id, -100...).
// Vaqt: MARKETING_REPORT_TIME (Toshkent, default 09:00). O'chirish: MARKETING_REPORT_DISABLED=1.
const cron = require('node-cron');
const { PrismaClient } = require('@prisma/client');
const ads = require('../services/adsService');
const marketing = require('../services/marketingService');

const prisma = new PrismaClient();
const TZ_OFFSET_MS = 5 * 60 * 60 * 1000;
const KIND_LABELS = { dm: 'yozishma', lead: 'lid', click: 'klik', engagement: 'faollik', reach: 'qamrov' };

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const usd = (x) => `$${(Number(x) || 0).toFixed(2)}`;
const tashkentDate = (msAgo = 0) => new Date(Date.now() + TZ_OFFSET_MS - msAgo).toISOString().slice(0, 10);
// Toshkent kuni [00:00, 24:00) UTC vaqtida
const dayBounds = (date) => {
  const start = new Date(Date.parse(date) - TZ_OFFSET_MS);
  return { gte: start, lt: new Date(start.getTime() + 86400000) };
};

function trend(now, before) {
  if (!before) return '';
  const pct = Math.round(((now - before) / before) * 100);
  return pct === 0 ? ' (o‘zgarmadi)' : ` (${pct > 0 ? '▲' : '▼'}${Math.abs(pct)}%)`;
}

async function adsSection(date, prevDate) {
  const [day, prev] = await Promise.all([
    ads.getOverview({ since: date, until: date, force: true }),
    ads.getOverview({ since: prevDate, until: prevDate }).catch(() => null),
  ]);
  const t = day.totals;
  const lines = ['📣 <b>Reklama</b>'];

  if (!day.account.healthy) {
    const due = day.account.balanceDue > 0 ? `, qarz ${usd(day.account.balanceDue)}` : '';
    lines.push(`⛔️ Hisob: ${esc(day.account.statusText)}${due}. Reklamalar ko‘rsatilmayapti, Business Manager → To‘lovlar bo‘limida to‘lang.`);
  }

  lines.push(`Sarf: <b>${usd(t.spend)}</b>${prev ? trend(t.spend, prev.totals.spend) : ''}`);
  if (t.dm.results > 0 || (prev && prev.totals.dm.results > 0)) {
    lines.push(`Direct yozishmalar: <b>${t.dm.results}</b>${t.dm.cost != null ? ` · 1 tasi ${usd(t.dm.cost)}` : ''}${prev ? trend(t.dm.results, prev.totals.dm.results) : ''}`);
  }
  if (t.lead.results > 0 || (prev && prev.totals.lead.results > 0)) {
    lines.push(`Lid formalar: <b>${t.lead.results}</b>${t.lead.cost != null ? ` · 1 tasi ${usd(t.lead.cost)}` : ''}${prev ? trend(t.lead.results, prev.totals.lead.results) : ''}`);
  }

  const sets = day.campaigns.flatMap(c => c.adsets).filter(s => s.spend > 0).sort((a, b) => b.spend - a.spend);
  const active = day.campaigns.flatMap(c => c.adsets).filter(s => s.status === 'ACTIVE');
  if (day.account.healthy && active.length > 0 && t.spend === 0) {
    lines.push(`⚠️ ${active.length} ta faol to‘plam bor, lekin kecha sarf 0. Ads Manager'da sababini ko‘ring.`);
  }

  if (sets.length) {
    lines.push('', '<b>To‘plamlar (sarf bo‘yicha):</b>');
    for (const s of sets.slice(0, 6)) {
      const res = s.results > 0 ? `${s.results} ${KIND_LABELS[s.kind] || ''} · ${usd(s.costPerResult)}` : 'natija yo‘q';
      lines.push(`• ${esc(s.name)} — ${usd(s.spend)}, ${res}`);
    }
    if (sets.length > 6) lines.push(`… yana ${sets.length - 6} ta`);
  }

  // Qimmatlashgan yoki natijasiz to'plamlar: bir xil turdagi o'rtacha narxdan 2 baravar qimmat
  const warn = [];
  for (const s of sets) {
    const avg = t[s.kind]?.cost;
    if (['dm', 'lead'].includes(s.kind) && s.spend >= 2 && s.results === 0) warn.push(`• ${esc(s.name)}: ${usd(s.spend)} sarf, ${KIND_LABELS[s.kind]} yo‘q`);
    else if (avg && s.costPerResult && s.spend >= 2 && s.costPerResult > avg * 2) warn.push(`• ${esc(s.name)}: 1 ${KIND_LABELS[s.kind]} ${usd(s.costPerResult)} (o‘rtacha ${usd(avg)})`);
  }
  for (const a of day.alerts.filter(x => x.severity === 'high' && x.title.startsWith('Reklama rad'))) warn.push(`• ${esc(a.detail)}`);
  if (warn.length) lines.push('', '⚠️ <b>E‘tibor bering:</b>', ...warn.slice(0, 5));

  lines.push('', `Faol kunlik byudjet: ${usd(day.limits.activeDailyTotal)}`);
  return lines;
}

async function instagramSection() {
  // Instagram kunlik ko'rsatkichi: oxirgi to'liq kun (end_time bo'yicha) seriyaning oxirgi qiymati
  const o = await marketing.getOverview({ force: true, days: 2 });
  const lines = ['📸 <b>Instagram</b>', `Obunachilar: <b>${o.profile.followers_count}</b>`];
  const follow = o.insights.followerChange?.series?.at(-1);
  if (follow) lines.push(`Kechagi yangi obunachilar: ${follow.value >= 0 ? '+' : ''}${follow.value}`);
  const reach = o.insights.reach?.series?.at(-1);
  if (reach) lines.push(`Kechagi qamrov: ${reach.value}`);
  return lines;
}

async function postsSection(date, companyId) {
  const [published, pending, broken] = await Promise.all([
    prisma.socialPost.findMany({ where: { companyId, status: 'published', publishedAt: dayBounds(date) }, select: { format: true, permalink: true } }),
    prisma.socialPost.count({ where: { companyId, status: { in: ['draft', 'scheduled'] } } }),
    prisma.socialPost.count({ where: { companyId, status: { in: ['failed', 'needs_check'] } } }),
  ]);
  const lines = ['📝 <b>HotelBase postlari</b>', `Kecha joylandi: ${published.length}`];
  for (const p of published) lines.push(`• ${p.format === 'REELS' ? 'Reels' : 'Post'}${p.permalink ? ` — ${esc(p.permalink)}` : ''}`);
  if (pending) lines.push(`Navbatda / qoralama: ${pending}`);
  if (broken) lines.push(`⚠️ Xato yoki tekshirish kerak: ${broken}`);
  return lines;
}

async function leadsSection(date, companyId) {
  const rows = await prisma.lead.groupBy({ by: ['source'], where: { companyId, createdAt: dayBounds(date) }, _count: { _all: true } });
  const total = rows.reduce((s, r) => s + r._count._all, 0);
  const lines = ['👥 <b>CRM lidlar</b>', `Kecha yangi lidlar: <b>${total}</b>`];
  for (const r of rows.sort((a, b) => b._count._all - a._count._all).slice(0, 4)) lines.push(`• ${esc(r.source || 'Noma‘lum')}: ${r._count._all}`);
  return lines;
}

// Bitta bo'lim xato bersa ham qolgani yuborilsin
async function section(name, fn) {
  try { return await fn(); } catch (e) {
    console.error(`[MARKETING-REPORT] ${name}:`, e.message);
    return [`<b>${name}</b>: ma‘lumot olinmadi (${esc(e.message).slice(0, 150)})`];
  }
}

async function buildReport(date = tashkentDate(86400000)) {
  const prevDate = new Date(Date.parse(date) - 86400000).toISOString().slice(0, 10);
  const companyId = parseInt(process.env.MARKETING_COMPANY_ID || '1', 10);
  const parts = await Promise.all([
    section('Reklama', () => adsSection(date, prevDate)),
    section('Instagram', () => instagramSection()),
    section('Postlar', () => postsSection(date, companyId)),
    section('Lidlar', () => leadsSection(date, companyId)),
  ]);
  const [y, m, d] = date.split('-');
  return [`📊 <b>Marketing hisoboti — ${d}.${m}.${y}</b>`, ...parts.flatMap(p => ['', ...p])].join('\n').slice(0, 4000);
}

async function sendTelegram(text) {
  const tokenValue = process.env.MARKETING_REPORT_BOT_TOKEN;
  const chatId = process.env.MARKETING_REPORT_CHAT_ID;
  if (!tokenValue || !chatId) throw Object.assign(new Error('MARKETING_REPORT_BOT_TOKEN yoki MARKETING_REPORT_CHAT_ID sozlanmagan'), { status: 503 });
  const res = await fetch(`https://api.telegram.org/bot${tokenValue}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
    signal: AbortSignal.timeout(20000),
  });
  const body = await res.json().catch(() => ({}));
  if (!body.ok) throw Object.assign(new Error(`Telegram: ${body.description || res.status}`), { status: 502 });
}

let lastSentDate = null;
async function sendDailyReport({ date, force = false } = {}) {
  const day = date || tashkentDate(86400000);
  if (!force && lastSentDate === day) return { skipped: true };
  const text = await buildReport(day);
  await sendTelegram(text);
  lastSentDate = day;
  console.log(`[MARKETING-REPORT] ${day} hisoboti yuborildi`);
  return { sent: true, date: day };
}

function initMarketingReport() {
  if (process.env.MARKETING_REPORT_DISABLED === '1' || !process.env.MARKETING_REPORT_BOT_TOKEN || !process.env.MARKETING_REPORT_CHAT_ID) {
    console.log('[MARKETING-REPORT] Kunlik hisobot o‘chiq (bot token yoki guruh id yo‘q)');
    return;
  }
  const [hh, mm] = (process.env.MARKETING_REPORT_TIME || '09:00').split(':').map(n => parseInt(n, 10));
  cron.schedule(`${mm || 0} ${hh || 9} * * *`, () => {
    sendDailyReport().catch(e => console.error('[MARKETING-REPORT] yuborilmadi:', e.message));
  }, { timezone: 'Asia/Tashkent' });
  console.log(`[MARKETING-REPORT] Kunlik hisobot har kuni ${String(hh || 9).padStart(2, '0')}:${String(mm || 0).padStart(2, '0')} (Toshkent) da yuboriladi`);
}

module.exports = initMarketingReport;
module.exports.buildReport = buildReport;
module.exports.sendDailyReport = sendDailyReport;
