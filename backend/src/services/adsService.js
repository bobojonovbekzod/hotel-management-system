// Targetolog agenti: Meta reklama hisobini o'qiydi, tahlil qiladi, tavsiya beradi va (tasdiq bilan) boshqaradi.
// Hamma yozish amallari himoyalangan: MARKETING_ADS_WRITE=1 kerak, byudjet chegaralari va jurnal bor.
const graph = require('./metaGraph');
const marketing = require('./marketingService');

const ACT = () => process.env.META_AD_ACCOUNT_ID;
// Oldingi targetolog hisobi: faqat ko'rish uchun o'qiladi (META_OLD_AD_ACCOUNT_IDS, birinchisi)
function actOf(account) {
  if (account !== 'old') return ACT();
  const id = (process.env.META_OLD_AD_ACCOUNT_IDS || '').split(',')[0].trim();
  if (!id) throw userError('Eski reklama hisobi sozlanmagan', 404);
  return id.startsWith('act_') ? id : `act_${id}`;
}
const TZ_OFFSET_MS = 5 * 60 * 60 * 1000;
const CACHE_TTL_MS = 3 * 60 * 1000;

const config = () => ({
  writeEnabled: process.env.MARKETING_ADS_WRITE === '1',
  maxAdsetDaily: parseFloat(process.env.MARKETING_ADS_MAX_ADSET_DAILY || '10'),
  maxAccountDaily: parseFloat(process.env.MARKETING_ADS_MAX_ACCOUNT_DAILY || '40'),
  maxIncreasePct: parseFloat(process.env.MARKETING_ADS_MAX_INCREASE_PCT || '30'),
});

const userError = (message, status = 400) => Object.assign(new Error(message), { status });
const num = (x) => parseFloat(x) || 0;
const fromMinor = (x) => (parseInt(x, 10) || 0) / 100; // USD: sent -> dollar
const toMinor = (usd) => Math.round(usd * 100);
const round2 = (x) => Math.round(x * 100) / 100;

const cache = new Map();
async function cached(key, fn, force) {
  const hit = cache.get(key);
  if (!force && hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.data;
  const data = await fn();
  cache.set(key, { at: Date.now(), data });
  return data;
}
const clearCache = () => cache.clear();

function assertConfigured() {
  if (!graph.isConfigured()) throw userError('Reklama hisobi ulanmagan: META_AD_ACCOUNT_ID yoki token yo‘q', 503);
}

// ---------------------------------------------------------------- Natija turlari
const RESULT_BY_GOAL = {
  CONVERSATIONS: { kind: 'dm', types: ['onsite_conversion.messaging_conversation_started_7d', 'onsite_conversion.total_messaging_connection'] },
  LEAD_GENERATION: { kind: 'lead', types: ['lead', 'onsite_conversion.lead_grouped', 'offsite_complete_registration_add_meta_leads'] },
  QUALITY_LEAD: { kind: 'lead', types: ['lead', 'onsite_conversion.lead_grouped', 'offsite_complete_registration_add_meta_leads'] },
  LINK_CLICKS: { kind: 'click', types: ['link_click'] },
  LANDING_PAGE_VIEWS: { kind: 'click', types: ['landing_page_view'] },
  POST_ENGAGEMENT: { kind: 'engagement', types: ['post_engagement'] },
  THRUPLAY: { kind: 'video', types: ['video_view'] },
  PAGE_LIKES: { kind: 'engagement', types: ['like'] },
};
const KIND_LABELS = { dm: 'DM suhbat', lead: 'Lid', click: 'Klik', engagement: 'Faollik', video: 'Video ko‘rish', reach: 'Qamrov' };

function pickResult(actions, goal) {
  const def = RESULT_BY_GOAL[goal];
  if (!def) return { kind: 'reach', results: 0 };
  const map = Object.fromEntries((actions || []).map(a => [a.action_type, num(a.value)]));
  const type = def.types.find(t => map[t] !== undefined);
  return { kind: def.kind, results: type ? map[type] : 0 };
}

function metricsOf(row = {}, goal) {
  const spend = num(row.spend);
  const { kind, results } = pickResult(row.actions, goal);
  return {
    spend: round2(spend),
    impressions: num(row.impressions),
    reach: num(row.reach),
    clicks: num(row.clicks),
    ctr: round2(num(row.ctr)),
    cpc: round2(num(row.cpc)),
    cpm: round2(num(row.cpm)),
    frequency: round2(num(row.frequency)),
    kind,
    results,
    costPerResult: results > 0 ? round2(spend / results) : null,
  };
}

// ---------------------------------------------------------------- Sana oralig'i
function resolveRange({ days, since, until } = {}) {
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  const today = new Date(Date.now() + TZ_OFFSET_MS).toISOString().slice(0, 10);
  if (DATE.test(since || '') && DATE.test(until || '') && since <= until) return { since, until: until > today ? today : until };
  const n = [7, 14, 30, 90].includes(parseInt(days, 10)) ? parseInt(days, 10) : 30;
  return { since: new Date(Date.now() + TZ_OFFSET_MS - (n - 1) * 86400000).toISOString().slice(0, 10), until: today };
}

// ---------------------------------------------------------------- Hisob holati
const ACCOUNT_STATUS = {
  1: 'Faol', 2: 'O‘chirilgan', 3: 'To‘lanmagan qarz bor', 7: 'Xavfsizlik tekshiruvida', 8: 'To‘lov kutilmoqda', 9: 'Imtiyozli muddat', 100: 'Yopilmoqda', 101: 'Yopilgan',
};

async function getAccount({ force = false, act = ACT() } = {}) {
  assertConfigured();
  return cached(`account:${act}`, async () => {
    const a = await graph.get(act, { fields: 'name,account_status,disable_reason,currency,amount_spent,balance,spend_cap,timezone_name,min_daily_budget,funding_source_details' });
    return {
      id: a.id,
      name: a.name,
      status: a.account_status,
      statusText: ACCOUNT_STATUS[a.account_status] || `Holat ${a.account_status}`,
      healthy: a.account_status === 1,
      currency: a.currency,
      totalSpent: fromMinor(a.amount_spent),
      balanceDue: fromMinor(a.balance),
      spendCap: fromMinor(a.spend_cap),
      minDailyBudget: fromMinor(a.min_daily_budget),
      timezone: a.timezone_name,
      paymentMethod: a.funding_source_details?.display_string || null,
    };
  }, force);
}

// Hisob sog'lom bo'lmasa Meta API orqali HAR QANDAY o'zgartirishni (to'xtatishni ham) rad etadi (Ads Manager UI boshqacha bo'lishi mumkin): Meta'ga yubormasdan, aniq xabar beramiz
async function assertAccountOk() {
  const a = await getAccount({ force: true });
  if (!a.healthy) {
    const due = a.balanceDue > 0 ? `, to‘lanmagan $${a.balanceDue.toFixed(2)}` : '';
    throw userError(`Reklama hisobida to‘lov muammosi bor (${a.statusText}${due}). Meta bunday hisobda bizning tizim (API) orqali o‘zgartirishga ruxsat bermayapti. Reklamani to‘xtatish shart bo‘lsa, Meta Reklama menejerida (Ads Manager) qo‘lda to‘xtating, yoki avval Business Manager → Hisoblar va to‘lov bo‘limida qarzni to‘lang.`, 409);
  }
}

// ---------------------------------------------------------------- Daraxt: kampaniya -> to'plam -> reklama
function targetingText(t = {}) {
  const geo = t.geo_locations || {};
  const places = [
    ...(geo.countries || []),
    ...(geo.cities || []).map(c => c.name || c.key),
    ...(geo.regions || []).map(r => r.name || r.key),
    ...(geo.custom_locations || []).map(l => l.name || 'maxsus joy'),
  ].filter(Boolean);
  const genders = t.genders && t.genders.length === 1 ? (t.genders[0] === 1 ? 'erkak' : 'ayol') : 'hammasi';
  return `${places.slice(0, 3).join(', ') || 'joy belgilanmagan'} · ${t.age_min || 18}–${t.age_max || 65} yosh · ${genders}`;
}

const insightFields = (idField) => `${idField},spend,impressions,reach,clicks,ctr,cpc,cpm,frequency,actions`;
const insightsRows = (act, level, idField, range) => graph.getAll(`${act}/insights`, { level, time_range: range, fields: insightFields(idField) }, 4);

async function buildTree(range, act) {
  const [campsAll, setsAll, adsAll, iC, iS, iA] = await Promise.all([
    graph.getAll(`${act}/campaigns`, { fields: 'id,name,objective,effective_status,daily_budget,lifetime_budget' }),
    graph.getAll(`${act}/adsets`, { fields: 'id,name,campaign_id,effective_status,configured_status,daily_budget,lifetime_budget,optimization_goal,destination_type,targeting{geo_locations,age_min,age_max,genders},start_time,end_time' }),
    graph.getAll(`${act}/ads`, { fields: 'id,name,adset_id,campaign_id,effective_status,creative{id,title,body,thumbnail_url}' }),
    insightsRows(act, 'campaign', 'campaign_id', range),
    insightsRows(act, 'adset', 'adset_id', range),
    insightsRows(act, 'ad', 'ad_id', range),
  ]);

  const live = (x) => !['ARCHIVED', 'DELETED'].includes(x.effective_status);
  const camps = campsAll.filter(live);
  const sets = setsAll.filter(live);
  const ads = adsAll.filter(live);

  const byCamp = new Map(iC.map(r => [r.campaign_id, r]));
  const bySet = new Map(iS.map(r => [r.adset_id, r]));
  const byAd = new Map(iA.map(r => [r.ad_id, r]));
  const goalOfSet = new Map(sets.map(s => [s.id, s.optimization_goal]));

  const adsetNodes = sets.map(s => ({
    id: s.id,
    name: s.name,
    campaignId: s.campaign_id,
    status: s.effective_status,
    configuredStatus: s.configured_status,
    dailyBudget: s.daily_budget ? fromMinor(s.daily_budget) : null,
    goal: s.optimization_goal,
    destination: s.destination_type || null,
    targeting: targetingText(s.targeting),
    ...metricsOf(bySet.get(s.id), s.optimization_goal),
    ads: [],
  }));
  const setById = new Map(adsetNodes.map(s => [s.id, s]));

  for (const a of ads) {
    const parent = setById.get(a.adset_id);
    const node = {
      id: a.id,
      name: a.name,
      adsetId: a.adset_id,
      campaignId: a.campaign_id,
      status: a.effective_status,
      title: a.creative?.title || null,
      body: (a.creative?.body || '').slice(0, 300),
      thumbnail: a.creative?.thumbnail_url || null,
      ...metricsOf(byAd.get(a.id), goalOfSet.get(a.adset_id)),
    };
    if (parent) parent.ads.push(node);
  }

  const campaignNodes = camps.map(c => {
    const children = adsetNodes.filter(s => s.campaignId === c.id);
    const base = metricsOf(byCamp.get(c.id), null);
    // Kampaniya natijasi: eng ko'p sarflagan to'plam turi bo'yicha, shu turdagi to'plamlar yig'indisi
    const lead = [...children].sort((a, b) => b.spend - a.spend)[0];
    const sameKind = lead ? children.filter(s => s.kind === lead.kind) : [];
    const results = sameKind.reduce((s, x) => s + x.results, 0);
    const kindSpend = sameKind.reduce((s, x) => s + x.spend, 0);
    return {
      id: c.id,
      name: c.name,
      objective: c.objective,
      status: c.effective_status,
      dailyBudget: c.daily_budget ? fromMinor(c.daily_budget) : null,
      ...base,
      kind: lead ? lead.kind : 'reach',
      results,
      costPerResult: results > 0 ? round2(kindSpend / results) : null,
      adsets: children,
    };
  }).sort((a, b) => (b.spend - a.spend) || (a.status === 'ACTIVE' ? -1 : 1));

  return campaignNodes;
}

async function buildDaily(range, act) {
  const sets = await graph.getAll(`${act}/adsets`, { fields: 'id,optimization_goal' });
  const goalOfSet = new Map(sets.map(s => [s.id, s.optimization_goal]));
  const rows = await graph.getAll(`${act}/insights`, { level: 'adset', time_range: range, time_increment: 1, fields: 'adset_id,spend,actions' }, 8);
  const days = new Map();
  for (const r of rows) {
    const d = days.get(r.date_start) || { date: r.date_start, spend: 0, dm: 0, lead: 0 };
    d.spend += num(r.spend);
    const { kind, results } = pickResult(r.actions, goalOfSet.get(r.adset_id));
    if (kind === 'dm') d.dm += results;
    if (kind === 'lead') d.lead += results;
    days.set(r.date_start, d);
  }
  // Sarfi 0 bo'lgan kunlar ham ko'rinsin (reklama to'xtaganini ko'rsatadi)
  const out = [];
  for (let t = Date.parse(range.since); t <= Date.parse(range.until); t += 86400000) {
    const date = new Date(t).toISOString().slice(0, 10);
    const d = days.get(date) || { date, spend: 0, dm: 0, lead: 0 };
    out.push({ ...d, spend: round2(d.spend) });
  }
  return out;
}

function buildTotals(account, campaigns) {
  const all = campaigns.flatMap(c => c.adsets);
  const sum = (arr, f) => arr.reduce((s, x) => s + f(x), 0);
  const group = (kind) => {
    const sets = all.filter(s => s.kind === kind);
    const results = sum(sets, s => s.results);
    const spend = sum(sets, s => s.spend);
    return { results, spend: round2(spend), cost: results > 0 ? round2(spend / results) : null };
  };
  const spend = sum(campaigns, c => c.spend);
  const impressions = sum(campaigns, c => c.impressions);
  const clicks = sum(campaigns, c => c.clicks);
  return {
    spend: round2(spend),
    impressions,
    clicks,
    reach: account.reach,
    ctr: impressions > 0 ? round2((clicks / impressions) * 100) : 0,
    cpc: clicks > 0 ? round2(spend / clicks) : 0,
    cpm: impressions > 0 ? round2((spend / impressions) * 1000) : 0,
    frequency: account.frequency,
    dm: group('dm'),
    lead: group('lead'),
  };
}

// Faol kunlik byudjet: faol to'plamlar byudjeti + faol kampaniyalarning (CBO) byudjeti
const activeDailyOf = (campaigns) => round2(
  campaigns.flatMap(c => c.adsets).filter(s => s.status === 'ACTIVE').reduce((t, s) => t + (s.dailyBudget || 0), 0)
  + campaigns.filter(c => c.status === 'ACTIVE').reduce((t, c) => t + (c.dailyBudget || 0), 0),
);

// ---------------------------------------------------------------- Ogohlantirishlar
function buildAlerts(account, campaigns, daily, range) {
  const alerts = [];
  const adsets = campaigns.flatMap(c => c.adsets);
  const active = adsets.filter(s => s.status === 'ACTIVE');

  if (!account.healthy) {
    alerts.push({
      severity: 'high',
      title: `Reklama hisobi: ${account.statusText}`,
      detail: `To'lanmagan summa: $${account.balanceDue.toFixed(2)}${account.paymentMethod ? ` (${account.paymentMethod})` : ''}. Meta to'lov o'tmaguncha reklamalarni yetkazmaydi va bu tizim orqali o'zgartirishga ruxsat bermaydi (kerak bo'lsa, Meta Reklama menejerida qo'lda to'xtating). Business Manager → Hisoblar va to'lov bo'limida qarzni to'lang yoki kartani yangilang.`,
    });
  }

  const today = new Date(Date.now() + TZ_OFFSET_MS).toISOString().slice(0, 10);
  if (active.length > 0 && range.until === today) {
    const recent = daily.filter(d => d.date >= new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10));
    const lastSpendDay = [...daily].reverse().find(d => d.spend > 0);
    if (recent.length > 0 && recent.every(d => d.spend === 0)) {
      alerts.push({
        severity: 'high',
        title: 'Faol reklamalar yetkazilmayapti',
        detail: `${active.length} ta faol reklama to'plami bor, lekin kecha va bugun sarf 0.${lastSpendDay ? ` Oxirgi sarf: ${lastSpendDay.date}.` : ''} Eng ko'p uchraydigan sabab: to'lov muammosi yoki reklama tekshiruvda.`,
      });
    }
  }

  for (const s of active) {
    if (s.frequency > 3 && s.spend >= 5) {
      alerts.push({ severity: 'medium', title: 'Reklama charchagan', detail: `"${s.name}": bir kishiga o'rtacha ${s.frequency} marta ko'rsatilgan. Yangi matn yoki rasm sinab ko'ring.`, targetId: s.id });
    }
    if (['dm', 'lead'].includes(s.kind) && s.spend >= 10 && s.results === 0) {
      alerts.push({ severity: 'medium', title: 'Natijasiz sarf', detail: `"${s.name}": $${s.spend} sarflandi, ${KIND_LABELS[s.kind]} yo'q. To'xtatishni ko'rib chiqing.`, targetId: s.id });
    }
  }

  for (const c of campaigns) {
    for (const s of c.adsets) {
      for (const a of s.ads) {
        if (['DISAPPROVED', 'WITH_ISSUES'].includes(a.status)) {
          alerts.push({ severity: 'high', title: 'Reklama rad etilgan yoki muammoli', detail: `"${a.name}" (${a.status}). Reklama menejerida sababini ko'ring.`, targetId: a.id });
        }
      }
    }
  }

  const dailyTotal = activeDailyOf(campaigns);
  const cfg = config();
  if (dailyTotal > cfg.maxAccountDaily) {
    alerts.push({ severity: 'info', title: 'Kunlik byudjet chegaradan oshgan', detail: `Faol to'plamlarning kunlik byudjeti $${dailyTotal}, tizim chegarasi $${cfg.maxAccountDaily}.` });
  }
  return alerts;
}

// ---------------------------------------------------------------- Asosiy panel
async function getOverview({ days, since, until, force, account } = {}) {
  assertConfigured();
  const range = resolveRange({ days, since, until });
  const act = actOf(account);
  const readOnly = account === 'old';
  return cached(`overview:${act}:${range.since}:${range.until}`, async () => {
    const [acct, campaigns, daily, acctInsights] = await Promise.all([
      getAccount({ act }),
      buildTree(range, act),
      buildDaily(range, act),
      graph.get(`${act}/insights`, { time_range: range, fields: 'reach,frequency' }),
    ]);
    const acctRow = acctInsights.data?.[0] || {};
    const totals = buildTotals({ reach: num(acctRow.reach), frequency: round2(num(acctRow.frequency)) }, campaigns);
    const cfg = config();
    return {
      range,
      account: acct,
      totals,
      daily,
      campaigns,
      alerts: buildAlerts(acct, campaigns, daily, range),
      limits: {
        writeEnabled: readOnly ? false : cfg.writeEnabled,
        writeBlocked: !acct.healthy,
        maxAdsetDaily: cfg.maxAdsetDaily,
        maxAccountDaily: cfg.maxAccountDaily,
        maxIncreasePct: cfg.maxIncreasePct,
        activeDailyTotal: activeDailyOf(campaigns),
      },
      fetchedAt: new Date().toISOString(),
    };
  }, force);
}

// Kartadan yechilgan to'lovlar (Meta hodisalar jurnali). Vaqt va davr Toshkent bo'yicha
async function getBilling({ days, since, until, account } = {}) {
  assertConfigured();
  const range = resolveRange({ days, since, until });
  const act = actOf(account);
  return cached(`billing:${act}:${range.since}:${range.until}`, async () => {
    const shift = (date, n) => new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10);
    const [acct, events] = await Promise.all([
      getAccount({ act }),
      graph.getAll(`${act}/activities`, { fields: 'event_type,event_time,extra_data', since: shift(range.since, -1), until: shift(range.until, 2) }, 12),
    ]);
    const charges = [];
    for (const e of events) {
      if (e.event_type !== 'ad_account_billing_charge') continue;
      let extra = {};
      try { extra = JSON.parse(e.extra_data || '{}'); } catch (err) { /* summasiz hodisa o'tkazib yuboriladi */ }
      const amountUsd = fromMinor(extra.new_value);
      const local = new Date(Date.parse(e.event_time) + TZ_OFFSET_MS).toISOString();
      if (amountUsd > 0 && local.slice(0, 10) >= range.since && local.slice(0, 10) <= range.until) charges.push({ time: `${local.slice(0, 10)} ${local.slice(11, 16)}`, amountUsd });
    }
    charges.sort((a, b) => (a.time < b.time ? -1 : 1));
    return { range, charges, totalUsd: round2(charges.reduce((sum, c) => sum + c.amountUsd, 0)), balanceDue: acct.balanceDue, paymentMethod: acct.paymentMethod };
  });
}

// ---------------------------------------------------------------- Taqsimotlar
const BREAKDOWNS = {
  age_gender: { param: 'age,gender', label: r => `${r.age} · ${r.gender === 'male' ? 'erkak' : r.gender === 'female' ? 'ayol' : 'noma\'lum'}` },
  region: { param: 'region', label: r => r.region },
  placement: { param: 'publisher_platform,platform_position', label: r => `${r.publisher_platform} · ${r.platform_position}` },
};

async function getBreakdown(kind, query = {}) {
  assertConfigured();
  const def = BREAKDOWNS[kind];
  if (!def) throw userError('Noma‘lum taqsimot turi');
  const range = resolveRange(query);
  const act = actOf(query.account);
  return cached(`breakdown:${act}:${kind}:${range.since}:${range.until}`, async () => {
    const rows = await graph.getAll(`${act}/insights`, { time_range: range, breakdowns: def.param, fields: 'spend,impressions,clicks,ctr,actions' }, 3);
    const out = rows.map(r => {
      const dm = pickResult(r.actions, 'CONVERSATIONS').results;
      const lead = pickResult(r.actions, 'LEAD_GENERATION').results;
      const spend = num(r.spend);
      const results = dm + lead;
      // Xom maydonlar ham qaytariladi: interfeys o'zbekcha nom va guruhlashni o'zi qiladi
      const raw = { age: r.age, gender: r.gender, region: r.region, platform: r.publisher_platform, position: r.platform_position };
      for (const k of Object.keys(raw)) if (raw[k] === undefined) delete raw[k];
      return { label: def.label(r), ...raw, spend: round2(spend), impressions: num(r.impressions), clicks: num(r.clicks), ctr: round2(num(r.ctr)), results, costPerResult: results > 0 ? round2(spend / results) : null };
    }).sort((a, b) => b.spend - a.spend);
    return { range, kind, rows: out.slice(0, 30) };
  });
}

// ---------------------------------------------------------------- Yozish amallari uchun himoya
function assertWritable() {
  if (!config().writeEnabled) throw userError('Reklamani boshqarish hozircha o‘chirilgan (faqat ko‘rish). Yoqish uchun serverda MARKETING_ADS_WRITE=1 qo‘yiladi.', 403);
}

async function liveBudgets() {
  const [camps, sets] = await Promise.all([
    graph.getAll(`${ACT()}/campaigns`, { fields: 'id,effective_status,daily_budget' }),
    graph.getAll(`${ACT()}/adsets`, { fields: 'id,campaign_id,effective_status,configured_status,daily_budget' }),
  ]);
  return { camps, sets };
}

const activeTotal = ({ camps, sets }) =>
  sets.filter(s => s.effective_status === 'ACTIVE').reduce((t, s) => t + fromMinor(s.daily_budget), 0)
  + camps.filter(c => c.effective_status === 'ACTIVE').reduce((t, c) => t + fromMinor(c.daily_budget), 0);

const LEVELS = { campaign: 'campaign', adset: 'adset', ad: 'ad' };
const READ_FIELDS = {
  campaign: 'id,name,effective_status,configured_status,daily_budget',
  adset: 'id,name,campaign_id,effective_status,configured_status,daily_budget,account_id',
  ad: 'id,name,adset_id,effective_status,configured_status,account_id',
};

// Boshqa (eski) hisobdagi reklamaga bu tizimdan tegilmaydi: oldingi targetolog ishiga aralashmaslik uchun
function assertOwnAccount(row) {
  if (String(row.account_id) !== ACT().replace('act_', '')) throw userError('Bu reklama eski hisobga tegishli, uni bu yerdan o‘zgartirib bo‘lmaydi', 403);
  return row;
}

async function readTarget(level, id) {
  if (!LEVELS[level]) throw userError('Noma‘lum daraja');
  if (!/^\d{5,25}$/.test(String(id))) throw userError('Noto‘g‘ri ID');
  // Sahifa tokeni bilan kampaniyani ID orqali o'qib bo'lmaydi (Meta "Unsupported get request" beradi), hisob ro'yxati orqali o'qiymiz
  if (level === 'campaign') {
    const res = await graph.get(`${ACT()}/campaigns`, { fields: READ_FIELDS.campaign, filtering: [{ field: 'id', operator: 'IN', value: [String(id)] }] });
    if (!res.data?.[0]) throw userError('Kampaniya topilmadi', 404);
    return res.data[0];
  }
  return assertOwnAccount(await graph.get(id, { fields: READ_FIELDS[level] }));
}

async function setStatus({ level, id, status }) {
  assertConfigured();
  assertWritable();
  if (!['ACTIVE', 'PAUSED'].includes(status)) throw userError('Holat ACTIVE yoki PAUSED bo‘lishi kerak');
  await assertAccountOk();
  const before = await readTarget(level, id);
  if (before.configured_status === status) throw userError(`Bu allaqachon ${status === 'ACTIVE' ? 'yoqilgan' : 'to‘xtatilgan'}`);

  if (status === 'ACTIVE') {
    if (level !== 'ad') {
      const live = await liveBudgets();
      let added = 0;
      if (level === 'adset') added = fromMinor(before.daily_budget);
      if (level === 'campaign') {
        added = fromMinor(before.daily_budget) + live.sets.filter(s => s.campaign_id === id && s.configured_status !== 'PAUSED').reduce((t, s) => t + fromMinor(s.daily_budget), 0);
      }
      const total = activeTotal(live) + added;
      if (total > config().maxAccountDaily) {
        throw userError(`Yoqilsa, kunlik umumiy byudjet $${round2(total)} bo‘ladi, chegara $${config().maxAccountDaily}.`);
      }
    }
  }
  await graph.post(id, { status });
  clearCache();
  const after = await readTarget(level, id);
  return { target: { id, name: before.name }, before: { status: before.configured_status }, after: { status: after.configured_status, effective: after.effective_status } };
}

async function setBudget({ level, id, dailyBudget }) {
  assertConfigured();
  assertWritable();
  if (!['adset', 'campaign'].includes(level)) throw userError('Byudjet faqat reklama to‘plami yoki kampaniya uchun o‘zgaradi');
  await assertAccountOk();
  const usd = round2(num(dailyBudget));
  const cfg = config();
  const account = await getAccount();
  const before = await readTarget(level, id);
  if (!before.daily_budget) throw userError(level === 'adset' ? 'Bu to‘plamning byudjeti kampaniya darajasida. Kampaniya byudjetini o‘zgartiring.' : 'Bu kampaniyada kunlik byudjet yo‘q (to‘plam darajasida).');
  const old = fromMinor(before.daily_budget);

  if (usd < Math.max(account.minDailyBudget, 1)) throw userError(`Kunlik byudjet kamida $${Math.max(account.minDailyBudget, 1)} bo‘lishi kerak`);
  if (usd > cfg.maxAdsetDaily) throw userError(`Bitta ${level === 'adset' ? 'to‘plam' : 'kampaniya'} uchun kunlik byudjet chegarasi $${cfg.maxAdsetDaily}`);
  if (usd > old * (1 + cfg.maxIncreasePct / 100) + 0.001) {
    throw userError(`Byudjetni bir qadamda ${cfg.maxIncreasePct}% dan ko‘p oshirib bo‘lmaydi (eng ko‘pi $${round2(old * (1 + cfg.maxIncreasePct / 100))}). Reklama o‘rganish bosqichi buzilmasligi uchun.`);
  }
  if (before.effective_status === 'ACTIVE' && usd > old) {
    const total = activeTotal(await liveBudgets()) - old + usd;
    if (total > cfg.maxAccountDaily) throw userError(`Kunlik umumiy byudjet $${round2(total)} bo‘lib qoladi, chegara $${cfg.maxAccountDaily}.`);
  }
  if (usd === old) throw userError('Byudjet o‘zgarmadi');

  await graph.post(id, { daily_budget: toMinor(usd) });
  clearCache();
  const after = await readTarget(level, id);
  return { target: { id, name: before.name }, before: { dailyBudget: old }, after: { dailyBudget: fromMinor(after.daily_budget) } };
}

// Nusxa har doim PAUSED holatda yaratiladi; yoqish alohida tasdiq talab qiladi
async function duplicate({ level, id, dailyBudget }) {
  assertConfigured();
  assertWritable();
  if (!LEVELS[level]) throw userError('Noma‘lum daraja');
  await assertAccountOk();
  const cfg = config();
  // Byudjetni nusxa yaratishdan OLDIN tekshiramiz (xato bo'lsa, ortiqcha nusxa qolmasin)
  let usd = null;
  if (dailyBudget !== undefined && dailyBudget !== null && dailyBudget !== '' && level === 'adset') {
    usd = round2(num(dailyBudget));
    if (usd < 1 || usd > cfg.maxAdsetDaily) throw userError(`Nusxa byudjeti $1–$${cfg.maxAdsetDaily} oralig‘ida bo‘lishi kerak`);
  }
  const before = await readTarget(level, id);
  const params = { status_option: 'PAUSED' };
  if (level !== 'ad') params.deep_copy = true;
  params.rename_options = { rename_suffix: ` · nusxa ${new Date(Date.now() + TZ_OFFSET_MS).toISOString().slice(5, 10)}` };
  const res = await graph.post(`${id}/copies`, params);
  const newId = res.copied_campaign_id || res.copied_adset_id || res.copied_ad_id || res.ad_object_ids?.[0]?.copied_id;
  if (!newId) throw userError('Meta nusxa ID sini qaytarmadi. Reklama menejerida tekshiring.', 502);
  if (usd !== null) await graph.post(newId, { daily_budget: toMinor(usd) });
  clearCache();
  return { target: { id, name: before.name }, before: null, after: { copiedId: newId, status: 'PAUSED', dailyBudget: usd } };
}

// Mavjud reklamadan yangi matn bilan sinov reklamasi (A/B), PAUSED holatda
async function createTestAd({ baseAdId, primaryText, headline }) {
  assertConfigured();
  assertWritable();
  await assertAccountOk();
  const text = String(primaryText || '').trim();
  if (text.length < 10 || text.length > 1500) throw userError('Reklama matni 10–1500 belgi bo‘lishi kerak');
  const base = assertOwnAccount(await graph.get(baseAdId, { fields: 'id,name,adset_id,account_id,creative{id,name,object_story_spec,instagram_user_id,url_tags}' }));
  const spec = base.creative?.object_story_spec;
  if (!spec) throw userError('Bu reklama mavjud postdan olingan, matnini o‘zgartirib bo‘lmaydi. Matni o‘zgartirilishi mumkin bo‘lgan reklamani tanlang.');
  const next = JSON.parse(JSON.stringify(spec));
  const h = String(headline || '').trim().slice(0, 100);
  if (next.link_data) { next.link_data.message = text; if (h) next.link_data.name = h; }
  else if (next.video_data) { next.video_data.message = text; if (h) next.video_data.title = h; }
  else if (next.photo_data) { next.photo_data.caption = text; }
  else throw userError('Bu reklama turini o‘zgartirib bo‘lmaydi');

  const stamp = new Date(Date.now() + TZ_OFFSET_MS).toISOString().slice(5, 10);
  const creative = await graph.post(`${ACT()}/adcreatives`, {
    name: `${base.name} · test ${stamp}`,
    object_story_spec: next,
    instagram_user_id: base.creative.instagram_user_id,
    url_tags: base.creative.url_tags,
  });
  const ad = await graph.post(`${ACT()}/ads`, { name: `${base.name} · test ${stamp}`, adset_id: base.adset_id, creative: { creative_id: creative.id }, status: 'PAUSED' });
  clearCache();
  return { target: { id: baseAdId, name: base.name }, before: null, after: { newAdId: ad.id, creativeId: creative.id, status: 'PAUSED' } };
}

// ---------------------------------------------------------------- Post-reklama (mavjud Instagram postini reklamaga aylantirish)
// Noldan kampaniya qurmaymiz: ishlayotgan to'plamning nusxasi olinadi (maqsad va DM yo'nalishi saqlanadi),
// nusxada auditoriya/byudjet/sana o'zgartiriladi va tanlangan post biriktiriladi. HAMMASI PAUSED holatda.
const UZ_REGIONS = [
  { id: 'tashkent_city', uz: 'Toshkent shahri', q: 'Tashkent', type: 'city', branch: true },
  { id: 'tashkent_region', uz: 'Toshkent viloyati', q: 'Tashkent Region', type: 'region' },
  { id: 'samarkand', uz: 'Samarqand viloyati', q: 'Samarkand', type: 'region', branch: true },
  { id: 'bukhara', uz: 'Buxoro viloyati', q: 'Bukhara', type: 'region', branch: true },
  { id: 'andijan', uz: 'Andijon viloyati', q: 'Andijan', type: 'region' },
  { id: 'fergana', uz: 'Farg‘ona viloyati', q: 'Fergana', type: 'region' },
  { id: 'namangan', uz: 'Namangan viloyati', q: 'Namangan', type: 'region' },
  { id: 'kashkadarya', uz: 'Qashqadaryo viloyati', q: 'Qashqadaryo', type: 'region' },
  { id: 'surkhandarya', uz: 'Surxondaryo viloyati', q: 'Surxondaryo', type: 'region' },
  { id: 'jizzakh', uz: 'Jizzax viloyati', q: 'Jizzakh', type: 'region' },
  { id: 'sirdarya', uz: 'Sirdaryo viloyati', q: 'Sirdaryo', type: 'region' },
  { id: 'navoi', uz: 'Navoiy viloyati', q: 'Navoiy', type: 'region' },
  { id: 'khorezm', uz: 'Xorazm viloyati', q: 'Xorazm', type: 'region' },
  { id: 'karakalpakstan', uz: 'Qoraqalpog‘iston', q: 'Karakalpakstan', type: 'region' },
];
let geoCache = null;

// Meta'ning o'z "joylashuv kalitlari"ni qidiruv orqali topamiz (kalitlarni qo'lda yozmaymiz); topilgan nomni foydalanuvchiga ko'rsatamiz
async function getGeoOptions() {
  if (geoCache && Date.now() - geoCache.at < 24 * 3600 * 1000) return geoCache.data;
  assertConfigured();
  const out = [];
  for (const r of UZ_REGIONS) {
    try {
      const res = await graph.get('search', { type: 'adgeolocation', location_types: [r.type], country_code: 'UZ', q: r.q, limit: 8 });
      const hit = (res.data || []).find(x => x.country_code === 'UZ' && x.type === r.type);
      if (hit) out.push({ id: r.id, uz: r.uz, branch: !!r.branch, type: r.type, key: String(hit.key), metaName: hit.name });
    } catch (e) { console.warn(`[ADS] joylashuv qidiruvi (${r.q}) xato: ${e.message}`); }
  }
  if (out.length) geoCache = { at: Date.now(), data: out };
  return out;
}

const boostLocks = new Map();

async function getBoostOptions() {
  assertConfigured();
  const [account, overview, geo, recent, leadForms] = await Promise.all([
    getAccount(),
    getOverview({ days: 30 }),
    getGeoOptions(),
    marketing.getOverview().catch(() => ({ posts: [] })),
    getLeadForms().catch(() => ({ forms: [], tosAccepted: null })),
  ]);
  const templates = overview.campaigns.flatMap(c => c.adsets.map(a => ({
    id: a.id, name: a.name, campaign: c.name, status: a.status, dailyBudget: a.dailyBudget, goal: a.goal,
    destination: a.destination, targeting: a.targeting, kind: a.kind, results: a.results, costPerResult: a.costPerResult, spend: a.spend,
  })));
  const cfg = config();
  return {
    account: { healthy: account.healthy, statusText: account.statusText, minDailyBudget: account.minDailyBudget },
    posts: (recent.posts || []).filter(p => p.type !== 'STORY').map(p => ({ id: p.id, caption: p.caption, type: p.type, image: p.image, permalink: p.permalink, timestamp: p.timestamp })),
    templates,
    regions: geo,
    leadForms: leadForms.forms,
    leadTosAccepted: leadForms.tosAccepted,
    limits: { writeEnabled: cfg.writeEnabled, maxAdsetDaily: cfg.maxAdsetDaily, maxDays: 60 },
  };
}

// Post-reklama va yangi kampaniya uchun umumiy tekshiruv: byudjet, muddat, yosh, jins, hudud
async function parseAudience({ regions, allUzbekistan, ageMin, ageMax, gender, dailyBudget, days }) {
  const cfg = config();
  const usd = round2(num(dailyBudget));
  const nDays = parseInt(days, 10);
  const aMin = parseInt(ageMin, 10), aMax = parseInt(ageMax, 10);
  if (!(nDays >= 1 && nDays <= 60)) throw userError('Davomiylik 1–60 kun bo‘lishi kerak');
  if (!(aMin >= 18 && aMax <= 65 && aMin <= aMax)) throw userError('Yosh oralig‘i 18–65 orasida bo‘lishi kerak');
  if (!['all', 'male', 'female'].includes(gender || 'all')) throw userError('Jins noto‘g‘ri');
  if (usd < 1 || usd > cfg.maxAdsetDaily) throw userError(`Kunlik byudjet $1–$${cfg.maxAdsetDaily} oralig‘ida bo‘lishi kerak`);

  // Hududlar: faqat bizning ro'yxatdagi (Meta qidiruvidan topilgan) kalitlar qabul qilinadi
  let geoLocations;
  if (allUzbekistan) {
    geoLocations = { countries: ['UZ'] };
  } else {
    const geo = await getGeoOptions();
    const picked = (Array.isArray(regions) ? regions : []).map(id => geo.find(g => g.id === id));
    if (!picked.length || picked.some(x => !x)) throw userError('Hudud tanlang (yoki "Butun O‘zbekiston")');
    geoLocations = {};
    const regs = picked.filter(g => g.type === 'region').map(g => ({ key: g.key }));
    const cits = picked.filter(g => g.type === 'city').map(g => ({ key: g.key }));
    if (regs.length) geoLocations.regions = regs;
    if (cits.length) geoLocations.cities = cits;
  }
  return { usd, nDays, aMin, aMax, geoLocations };
}

async function boostPost({ igMediaId, templateAdsetId, regions, allUzbekistan, ageMin, ageMax, gender, dailyBudget, days, name }) {
  assertConfigured();
  assertWritable();
  if (!/^\d{5,25}$/.test(String(igMediaId || ''))) throw userError('Reklama qilinadigan post tanlanmagan');
  if (!/^\d{5,25}$/.test(String(templateAdsetId || ''))) throw userError('Namuna to‘plam tanlanmagan');
  const { usd, nDays, aMin, aMax, geoLocations } = await parseAudience({ regions, allUzbekistan, ageMin, ageMax, gender, dailyBudget, days });

  await assertAccountOk();
  const account = await getAccount();
  if (usd < Math.max(account.minDailyBudget, 1)) throw userError(`Kunlik byudjet kamida $${Math.max(account.minDailyBudget, 1)} bo‘lishi kerak`);

  const lockKey = `${igMediaId}:${templateAdsetId}`;
  if (boostLocks.has(lockKey) && Date.now() - boostLocks.get(lockKey) < 60 * 1000) throw userError('Bu reklama hozirgina yaratilgan. Takror yaratmaslik uchun 1 daqiqa kuting.');
  boostLocks.set(lockKey, Date.now());

  const tpl = await graph.get(templateAdsetId, { fields: 'id,name,targeting,configured_status,effective_status' });
  if (!tpl.targeting) throw userError('Namuna to‘plamda auditoriya sozlamasi topilmadi');
  const tplAds = await graph.get(`${templateAdsetId}/ads`, { fields: 'creative{call_to_action_type,object_story_spec}', limit: 1 }).catch(() => ({ data: [] }));
  const tplCreative = tplAds.data?.[0]?.creative || {};
  const cta = tplCreative.call_to_action_type || tplCreative.object_story_spec?.link_data?.call_to_action?.type || null;

  const stamp = new Date(Date.now() + TZ_OFFSET_MS).toISOString().slice(5, 10);
  const label = String(name || '').trim().slice(0, 60) || `post ${String(igMediaId).slice(-6)}`;
  const targeting = { ...tpl.targeting, geo_locations: geoLocations, age_min: aMin, age_max: aMax };
  delete targeting.genders;
  if (gender === 'male') targeting.genders = [1];
  if (gender === 'female') targeting.genders = [2];
  const start = new Date(Date.now() + 15 * 60 * 1000);
  const end = new Date(start.getTime() + nDays * 86400000);

  let newId = null;
  try {
    const copy = await graph.post(`${templateAdsetId}/copies`, { deep_copy: false, status_option: 'PAUSED', rename_options: { rename_suffix: ` · reklama ${stamp}` } });
    newId = copy.copied_adset_id || copy.ad_object_ids?.[0]?.copied_id;
    if (!newId) throw userError('Meta nusxa ID sini qaytarmadi. Reklama menejerida tekshiring.', 502);
    await graph.post(newId, {
      name: `${label} | $${usd} | ${nDays} kun | ${stamp}`,
      targeting, daily_budget: toMinor(usd),
      start_time: start.toISOString(), end_time: end.toISOString(),
    });
    const creative = await graph.post(`${ACT()}/adcreatives`, {
      name: `${label} · post`,
      object_id: process.env.META_PAGE_ID,
      instagram_user_id: process.env.META_IG_USER_ID,
      source_instagram_media_id: String(igMediaId),
      ...(cta ? { call_to_action: { type: cta } } : {}),
    });
    const ad = await graph.post(`${ACT()}/ads`, { name: `${label} · ${stamp}`, adset_id: newId, creative: { creative_id: creative.id }, status: 'PAUSED' });
    clearCache();
    return {
      target: { id: newId, name: `${label} | $${usd} | ${nDays} kun` },
      before: null,
      after: { adsetId: newId, adId: ad.id, creativeId: creative.id, status: 'PAUSED', dailyBudget: usd, days: nDays, age: `${aMin}–${aMax}`, gender: gender || 'all', geo: allUzbekistan ? 'UZ' : geoLocations, fromTemplate: tpl.name },
    };
  } catch (e) {
    // Yarim tayyor nusxa qolib ketmasin: faqat hozir o'zimiz yaratgan to'plamni o'chiramiz
    if (newId) await graph.post(newId, { status: 'DELETED' }).catch(() => {});
    boostLocks.delete(lockKey);
    clearCache();
    throw e;
  }
}

// ---------------------------------------------------------------- Yangi kampaniya (noldan)
// Reklama videosi sahifaga e'lon qilinmagan holatda yuklanadi: sahifada post bo'lib chiqmaydi va o'zi pul sarflamaydi.
async function uploadAdVideo({ buffer, filename, mimetype }) {
  assertConfigured();
  assertWritable();
  if (!process.env.META_ADS_VIDEO_TOKEN || !process.env.META_PAGE_ID) throw userError('Video yuklash sozlanmagan: META_ADS_VIDEO_TOKEN yoki META_PAGE_ID yo‘q', 503);
  await assertAccountOk();
  const res = await graph.uploadVideo(`${process.env.META_PAGE_ID}/videos`, { buffer, filename, mimetype, title: String(filename || 'video').slice(0, 200) });
  if (!res.id) throw userError('Meta video ID sini qaytarmadi', 502);
  const videoId = String(res.id);
  // Video hech qachon sahifada ochiq qolmasin: kutilmaganda e'lon qilingan bo'lsa, darhol o'chiramiz
  const { published } = await graph.get(videoId, { fields: 'published' });
  if (published !== false) {
    await graph.del(videoId).catch(() => {});
    throw userError('Video sahifada ochiq chiqib qoldi va o‘chirildi. Qayta urinmang, administratorga ayting.', 502);
  }
  return { videoId };
}

async function getAdVideoStatus(videoId) {
  assertConfigured();
  if (!/^\d{5,25}$/.test(String(videoId || ''))) throw userError('Video noto‘g‘ri');
  const v = await graph.get(String(videoId), { fields: 'status' });
  return { status: v.status?.video_status || 'processing', progress: v.status?.processing_progress ?? null };
}

async function uploadAdCover({ buffer }) {
  assertConfigured();
  assertWritable();
  const res = await graph.post(`${ACT()}/adimages`, { bytes: buffer.toString('base64') });
  const hash = Object.values(res.images || {})[0]?.hash;
  if (!hash) throw userError('Meta muqova rasmini qabul qilmadi', 502);
  return { imageHash: hash };
}

// Lid formalar sahifaga tegishli. Forma faqat ism va telefon so'raydi, lidlar mavjud webhook orqali CRM ga tushadi.
async function getLeadForms() {
  const page = process.env.META_PAGE_ID;
  if (!page) return { forms: [], tosAccepted: null };
  const [forms, info] = await Promise.all([
    graph.get(`${page}/leadgen_forms`, { fields: 'id,name,status', limit: 50 }),
    graph.get(page, { fields: 'leadgen_tos_accepted' }),
  ]);
  return { forms: (forms.data || []).filter(f => f.status === 'ACTIVE').map(f => ({ id: f.id, name: f.name })), tosAccepted: !!info.leadgen_tos_accepted };
}

async function createLeadForm({ name }) {
  assertConfigured();
  assertWritable();
  await assertAccountOk();
  const title = String(name || '').trim().slice(0, 60);
  if (title.length < 2) throw userError('Forma nomini yozing');
  if (!process.env.META_PAGE_ID) throw userError('META_PAGE_ID sozlanmagan', 503);
  const res = await graph.post(`${process.env.META_PAGE_ID}/leadgen_forms`, {
    name: title, locale: 'RU_RU',
    questions: [{ type: 'FULL_NAME' }, { type: 'PHONE' }],
    privacy_policy: { url: 'https://hotelbase.uz/privacy', link_text: 'Политика конфиденциальности' },
    follow_up_action_url: 'https://www.instagram.com/family_hotels_uz/',
  });
  if (!res.id) throw userError('Meta forma ID sini qaytarmadi', 502);
  return { target: { id: String(res.id), name: title }, before: null, after: { formId: String(res.id), name: title } };
}

// Lifetime sarfi bor kampaniya o'chirilsa, Meta uni hisobotlardan chiqaradi va ROI sarfi kamayib ketadi: shuning uchun faqat sarfsizini o'chiramiz
async function deleteCampaign({ id }) {
  assertConfigured();
  assertWritable();
  await assertAccountOk();
  const campaign = await readTarget('campaign', id);
  if (campaign.configured_status === 'ACTIVE') throw userError('Yoqilgan kampaniyani o‘chirib bo‘lmaydi. Avval to‘xtating.');
  const stats = await graph.get(`${ACT()}/insights`, { level: 'campaign', date_preset: 'maximum', fields: 'spend', filtering: [{ field: 'campaign.id', operator: 'IN', value: [String(id)] }] });
  const spent = num(stats.data?.[0]?.spend);
  if (spent > 0) throw userError(`Bu kampaniyada $${round2(spent)} sarf bor. O‘chirilsa, hisobot va ROI buziladi, shuning uchun to‘xtatilgan holatda qoldiring.`);
  await graph.post(String(id), { status: 'DELETED' });
  clearCache();
  return { target: { id: String(id), name: campaign.name }, before: { status: campaign.configured_status }, after: { status: 'DELETED' } };
}

// Kampaniya maqsadlari: Meta maqsadi, to'plam sozlamasi, reklama tugmasi va ruxsat etilgan manba
const CAMPAIGN_GOALS = {
  dm: {
    tag: 'DM', objective: 'OUTCOME_ENGAGEMENT',
    adset: () => ({ optimization_goal: 'CONVERSATIONS', destination_type: 'INSTAGRAM_DIRECT', promoted_object: { page_id: process.env.META_PAGE_ID } }),
    // Tayyor post bilan Meta tugma uchun "link" ni ham talab qiladi, odam baribir Direct'ga o'tadi
    cta: ({ fromPost }) => ({ type: 'INSTAGRAM_MESSAGE', value: { app_destination: 'INSTAGRAM_DIRECT', ...(fromPost ? { link: 'https://www.instagram.com/' } : {}) } }),
  },
  reach: {
    tag: 'Qamrov', objective: 'OUTCOME_AWARENESS',
    adset: () => ({ optimization_goal: 'REACH', promoted_object: { page_id: process.env.META_PAGE_ID } }),
    cta: () => null,
  },
  traffic: {
    tag: 'Sayt', objective: 'OUTCOME_TRAFFIC',
    adset: () => ({ optimization_goal: 'LINK_CLICKS', destination_type: 'WEBSITE' }),
    cta: ({ link }) => ({ type: 'LEARN_MORE', value: { link } }),
  },
  leads: {
    tag: 'Lid', objective: 'OUTCOME_LEADS',
    adset: () => ({ optimization_goal: 'LEAD_GENERATION', destination_type: 'ON_AD', promoted_object: { page_id: process.env.META_PAGE_ID } }),
    // Tayyor post bilan Meta bu yerda ham "link" ni talab qiladi, odam baribir formani ko'radi
    cta: ({ leadFormId, fromPost }) => ({ type: 'SIGN_UP', value: { lead_gen_form_id: leadFormId, ...(fromPost ? { link: 'https://www.instagram.com/' } : {}) } }),
  },
  video: {
    tag: 'Video', objective: 'OUTCOME_AWARENESS', source: 'video',
    adset: () => ({ optimization_goal: 'THRUPLAY', promoted_object: { page_id: process.env.META_PAGE_ID } }),
    cta: () => null,
  },
  engagement: {
    tag: 'Faollik', objective: 'OUTCOME_ENGAGEMENT', source: 'post',
    adset: () => ({ optimization_goal: 'POST_ENGAGEMENT', destination_type: 'ON_POST' }),
    cta: () => null,
  },
};

function parseLink(raw) {
  let url;
  try { url = new URL(String(raw || '').trim()); } catch (e) { throw userError('Sayt havolasini to‘g‘ri kiriting (https:// bilan)'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.href.length > 1000) throw userError('Sayt havolasini to‘g‘ri kiriting (https:// bilan)');
  return url.href;
}

// Namunasiz: tanlangan maqsadli kampaniya + to'plam + tanlangan post yoki yangi video. HAMMASI PAUSED holatda.
async function createCampaign({ goal = 'dm', link, leadFormId, igMediaId, videoId, imageHash, message, regions, allUzbekistan, ageMin, ageMax, gender, dailyBudget, days, name }) {
  assertConfigured();
  assertWritable();
  const goalDef = Object.prototype.hasOwnProperty.call(CAMPAIGN_GOALS, goal) ? CAMPAIGN_GOALS[goal] : null;
  if (!goalDef) throw userError('Kampaniya maqsadi noto‘g‘ri');
  if (goalDef.source === 'video' && !videoId) throw userError('Bu maqsad uchun yangi video yuklang');
  if (goalDef.source === 'post' && videoId) throw userError('Bu maqsad uchun tayyor post tanlang');
  if (goal === 'leads' && !/^\d{5,25}$/.test(String(leadFormId || ''))) throw userError('Lid formani tanlang');
  const callToAction = goalDef.cta({ link: goal === 'traffic' ? parseLink(link) : null, leadFormId: String(leadFormId || ''), fromPost: !videoId });
  const text = String(message || '').trim();
  if (videoId) {
    if (!/^\d{5,25}$/.test(String(videoId))) throw userError('Video noto‘g‘ri');
    if (!/^[a-f0-9]{16,64}$/i.test(String(imageHash || ''))) throw userError('Video uchun muqova rasmi kerak');
    if (!text || text.length > 2200) throw userError('Reklama matni 1–2200 belgi bo‘lishi kerak');
  } else if (!/^\d{5,25}$/.test(String(igMediaId || ''))) throw userError('Reklama qilinadigan post tanlanmagan');
  if (!process.env.META_PAGE_ID || !process.env.META_IG_USER_ID) throw userError('META_PAGE_ID yoki META_IG_USER_ID sozlanmagan', 503);
  const { usd, nDays, aMin, aMax, geoLocations } = await parseAudience({ regions, allUzbekistan, ageMin, ageMax, gender, dailyBudget, days });

  await assertAccountOk();
  const account = await getAccount();
  // Direct suhbat to'plami uchun Meta kuniga kamida $2 talab qiladi (hisobning umumiy minimumi $1 bo'lsa ham), hamma maqsadga bir xil chegara
  if (usd < Math.max(account.minDailyBudget, 2)) throw userError(`Kunlik byudjet kamida $${Math.max(account.minDailyBudget, 2)} bo‘lishi kerak`);

  // Video Meta'da hali tayyor bo'lmasa, kampaniya yaratishni boshlamaymiz
  if (videoId) {
    const { status } = await getAdVideoStatus(videoId);
    if (status === 'error') throw userError('Meta bu videoni qabul qilmadi. Boshqa video yuklang.');
    if (status !== 'ready') throw userError('Video hali Meta’da tayyorlanmoqda. Birozdan keyin qayta urinib ko‘ring.');
  }

  const lockKey = `new:${goal}:${videoId || igMediaId}`;
  if (boostLocks.has(lockKey) && Date.now() - boostLocks.get(lockKey) < 60 * 1000) throw userError('Bu kampaniya hozirgina yaratilgan. Takror yaratmaslik uchun 1 daqiqa kuting.');
  boostLocks.set(lockKey, Date.now());

  const stamp = new Date(Date.now() + TZ_OFFSET_MS).toISOString().slice(5, 10);
  const label = String(name || '').trim().slice(0, 60) || (videoId ? `video ${String(videoId).slice(-6)}` : `post ${String(igMediaId).slice(-6)}`);
  const targeting = {
    geo_locations: geoLocations, age_min: aMin, age_max: aMax,
    publisher_platforms: ['instagram'], instagram_positions: ['stream', 'story', 'reels'],
    targeting_automation: { advantage_audience: 0 },
  };
  if (gender === 'male') targeting.genders = [1];
  if (gender === 'female') targeting.genders = [2];
  const start = new Date(Date.now() + 15 * 60 * 1000);
  const end = new Date(start.getTime() + nDays * 86400000);

  let campaignId = null;
  try {
    const campaign = await graph.post(`${ACT()}/campaigns`, {
      name: `${label} | ${goalDef.tag} | ${stamp}`, objective: goalDef.objective, status: 'PAUSED',
      special_ad_categories: [], is_adset_budget_sharing_enabled: false,
    });
    campaignId = campaign.id;
    const adset = await graph.post(`${ACT()}/adsets`, {
      name: `${label} | $${usd} | ${nDays} kun | ${stamp}`, campaign_id: campaignId, status: 'PAUSED',
      daily_budget: toMinor(usd), billing_event: 'IMPRESSIONS', bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
      ...goalDef.adset(),
      targeting, start_time: start.toISOString(), end_time: end.toISOString(),
    });
    const creative = await graph.post(`${ACT()}/adcreatives`, videoId ? {
      name: `${label} · video`,
      object_story_spec: {
        page_id: process.env.META_PAGE_ID,
        instagram_user_id: process.env.META_IG_USER_ID,
        video_data: { video_id: String(videoId), image_hash: String(imageHash), message: text, ...(callToAction ? { call_to_action: callToAction } : {}) },
      },
    } : {
      name: `${label} · post`,
      object_id: process.env.META_PAGE_ID,
      instagram_user_id: process.env.META_IG_USER_ID,
      source_instagram_media_id: String(igMediaId),
      ...(callToAction ? { call_to_action: callToAction } : {}),
    });
    const ad = await graph.post(`${ACT()}/ads`, { name: `${label} · ${stamp}`, adset_id: adset.id, creative: { creative_id: creative.id }, status: 'PAUSED' });
    clearCache();
    return {
      target: { id: campaignId, name: `${label} | ${goalDef.tag} | ${stamp}` },
      before: null,
      after: { campaignId, adsetId: adset.id, adId: ad.id, creativeId: creative.id, goal, ...(goal === 'leads' ? { leadFormId: String(leadFormId) } : {}), source: videoId ? 'video' : 'post', status: 'PAUSED', dailyBudget: usd, days: nDays, age: `${aMin}–${aMax}`, gender: gender || 'all', geo: allUzbekistan ? 'UZ' : geoLocations },
    };
  } catch (e) {
    // Yarim tayyor kampaniya qolib ketmasin: faqat hozir o'zimiz yaratganini o'chiramiz
    if (campaignId) await graph.post(campaignId, { status: 'DELETED' }).catch(() => {});
    boostLocks.delete(lockKey);
    clearCache();
    throw e;
  }
}

// Yangi kampaniyani bitta tasdiq bilan yoqish. Kampaniya eng oxirida yoqiladi: undan oldin xato bo'lsa, pul sarflanmaydi.
async function launchCampaign({ campaignId, adsetId, adId }) {
  assertConfigured();
  assertWritable();
  await assertAccountOk();
  const [campaign, adset, ad] = await Promise.all([readTarget('campaign', campaignId), readTarget('adset', adsetId), readTarget('ad', adId)]);
  if (adset.campaign_id !== String(campaignId) || ad.adset_id !== String(adsetId)) throw userError('Kampaniya, to‘plam va reklama bir-biriga tegishli emas');
  if (campaign.configured_status === 'ACTIVE' && adset.configured_status === 'ACTIVE' && ad.configured_status === 'ACTIVE') throw userError('Bu kampaniya allaqachon yoqilgan');

  const total = activeTotal(await liveBudgets()) + (adset.effective_status === 'ACTIVE' ? 0 : fromMinor(adset.daily_budget));
  if (total > config().maxAccountDaily) throw userError(`Yoqilsa, kunlik umumiy byudjet $${round2(total)} bo‘ladi, chegara $${config().maxAccountDaily}.`);

  await graph.post(adId, { status: 'ACTIVE' });
  await graph.post(adsetId, { status: 'ACTIVE' });
  await graph.post(campaignId, { status: 'ACTIVE' });
  clearCache();
  const after = await readTarget('ad', adId);
  return { target: { id: campaignId, name: campaign.name }, before: { status: campaign.configured_status }, after: { status: 'ACTIVE', adEffective: after.effective_status, dailyBudget: fromMinor(adset.daily_budget) } };
}

// ---------------------------------------------------------------- AI tahlil
const ADS_SYSTEM_PROMPT = `Sen tajribali targetologsan (Meta/Instagram reklama). "Family Hotel" mehmonxonalar tarmog'i (Toshkent, Samarqand, Buxoro; byudjetli kunlik va oylik turar joy) reklama hisobini tahlil qilasan.
Reklamalar asosan: Instagram Direct (DM) suhbat kampaniyalari va lid formalari. Maqsad: eng arzon DM suhbat va lid olish.
Qoidalar:
- Faqat o'zbek tilida (lotin yozuvida), qisqa va aniq yoz.
- FAQAT berilgan ma'lumotga tayan. Raqam va ID larni o'ylab topma: tavsiyalarda faqat berilgan ro'yxatdagi ID lardan foydalan.
- Ma'lumot kam bo'lsa ("sarf kichik", "kunlar kam"), buni ochiq ayt va keskin xulosa qilma.
- Byudjetni bir qadamda ko'pi bilan {maxIncreasePct}% oshir, kunlik byudjet bitta to'plam uchun $${'{maxAdsetDaily}'} dan oshmasin.
- Reklama matni takliflarida narx, chegirma, telefon raqam yoki manzilni o'ylab topma.
- Matnda to'plam yoki reklamani ID bilan emas, NOMI bilan ayt (ID faqat "actions" ichida).
Javobni FAQAT shu JSON ko'rinishida ber:
{"summary":"3-4 gap umumiy xulosa","winners":["..."],"losers":["..."],"insights":["auditoriya, joylashuv, vaqt bo'yicha kuzatuvlar"],
"actions":[
 {"type":"pause","level":"adset|ad","id":"ID","reason":"..."},
 {"type":"budget","level":"adset","id":"ID","dailyBudget":number,"reason":"..."},
 {"type":"duplicate","level":"adset","id":"ID","dailyBudget":number,"reason":"eng yaxshi ishlayotgan to'plamni kengaytirish"},
 {"type":"test_ad","baseAdId":"ID","headline":"...","primaryText":"yangi reklama matni","reason":"..."}
],
"warnings":["..."]}
"actions" da ko'pi bilan 6 ta, eng muhimlari. "test_ad" lar uchun 2 tagacha, o'zbek yoki rus tilida (mavjud reklama tilida).`;

function compactDataset(overview, breakdowns) {
  const adsets = overview.campaigns.flatMap(c => c.adsets.map(s => ({ ...s, campaignName: c.name })))
    .filter(s => s.spend > 0 || s.status === 'ACTIVE').sort((a, b) => b.spend - a.spend).slice(0, 15);
  const ads = adsets.flatMap(s => s.ads.map(a => ({ ...a, adsetName: s.name }))).filter(a => a.spend > 0 || a.status === 'ACTIVE').sort((a, b) => b.spend - a.spend).slice(0, 12);
  return {
    range: overview.range,
    account: { status: overview.account.statusText, balanceDue: overview.account.balanceDue, currency: overview.account.currency },
    totals: overview.totals,
    limits: overview.limits,
    alerts: overview.alerts.map(a => `${a.title}: ${a.detail}`),
    daily: overview.daily.slice(-14),
    adsets: adsets.map(s => ({ id: s.id, name: s.name, campaign: s.campaignName, status: s.status, goal: s.goal, dailyBudget: s.dailyBudget, targeting: s.targeting, spend: s.spend, ctr: s.ctr, frequency: s.frequency, results: s.results, resultKind: s.kind, costPerResult: s.costPerResult })),
    ads: ads.map(a => ({ id: a.id, name: a.name, adset: a.adsetName, status: a.status, spend: a.spend, ctr: a.ctr, results: a.results, costPerResult: a.costPerResult, headline: a.title, text: a.body.slice(0, 160) })),
    breakdowns,
  };
}

// AI tavsiyasini real ma'lumotga qarshi tekshiradi: noto'g'ri ID, chegaradan oshgan byudjet va h.k. tashlab yuboriladi
function validateActions(rawActions, overview) {
  const cfg = config();
  const sets = new Map(overview.campaigns.flatMap(c => c.adsets).map(s => [s.id, s]));
  const ads = new Map(overview.campaigns.flatMap(c => c.adsets.flatMap(s => s.ads)).map(a => [a.id, a]));
  const out = [];
  for (const a of Array.isArray(rawActions) ? rawActions : []) {
    const reason = String(a.reason || '').slice(0, 300);
    if (a.type === 'pause') {
      const t = a.level === 'ad' ? ads.get(String(a.id)) : sets.get(String(a.id));
      if (t && t.status === 'ACTIVE') out.push({ type: 'pause', level: a.level === 'ad' ? 'ad' : 'adset', id: t.id, name: t.name, reason });
    } else if (a.type === 'budget') {
      const t = sets.get(String(a.id));
      const to = round2(num(a.dailyBudget));
      if (!t || !t.dailyBudget || t.status !== 'ACTIVE' || to === t.dailyBudget || to < 1) continue;
      const cap = Math.min(cfg.maxAdsetDaily, round2(t.dailyBudget * (1 + cfg.maxIncreasePct / 100)));
      out.push({ type: 'budget', level: 'adset', id: t.id, name: t.name, from: t.dailyBudget, to: Math.min(to, cap), reason });
    } else if (a.type === 'duplicate') {
      const t = sets.get(String(a.id));
      if (!t || t.status !== 'ACTIVE') continue;
      const to = Math.min(Math.max(round2(num(a.dailyBudget)) || t.dailyBudget || 1, 1), cfg.maxAdsetDaily);
      out.push({ type: 'duplicate', level: 'adset', id: t.id, name: t.name, dailyBudget: to, reason });
    } else if (a.type === 'test_ad') {
      const base = ads.get(String(a.baseAdId));
      const text = String(a.primaryText || '').trim();
      if (!base || text.length < 10) continue;
      out.push({ type: 'test_ad', baseAdId: base.id, baseName: base.name, headline: String(a.headline || '').slice(0, 100), primaryText: text.slice(0, 1500), reason });
    }
  }
  return out.slice(0, 8);
}

// AI ba'zan nom o'rniga uzun ID yozadi: ma'lum ID larni nomga almashtiramiz
const nameIndex = (overview) => new Map(overview.campaigns.flatMap(c => [[c.id, c.name], ...c.adsets.flatMap(s => [[s.id, s.name], ...s.ads.map(a => [a.id, a.name])])]));
const humanize = (text, names) => String(text ?? '').replace(/\b\d{10,25}\b/g, (id) => (names.has(id) ? `"${names.get(id)}"` : id));

let analysisCache = null;
const getCachedAnalysis = () => analysisCache;

async function generateAnalysis({ days } = {}) {
  const overview = await getOverview({ days });
  const [ageGender, region, placement] = await Promise.all([
    getBreakdown('age_gender', { days }).catch(() => null),
    getBreakdown('region', { days }).catch(() => null),
    getBreakdown('placement', { days }).catch(() => null),
  ]);
  const top = (b) => (b ? b.rows.slice(0, 8) : []);
  const dataset = compactDataset(overview, { ageGender: top(ageGender), region: top(region), placement: top(placement) });
  const cfg = config();
  const system = ADS_SYSTEM_PROMPT.replace('{maxIncreasePct}', String(cfg.maxIncreasePct)).replace('{maxAdsetDaily}', String(cfg.maxAdsetDaily));

  const quota = marketing.takeAiQuota();
  const { text, model } = await marketing.askAI({ system, prompt: `Ma'lumotlar (JSON):\n${JSON.stringify(dataset)}`, maxTokens: 6000 });
  let parsed;
  try {
    parsed = marketing._internal.parseJson(text);
  } catch (e) {
    throw userError('AI javobini o‘qib bo‘lmadi, qayta urinib ko‘ring', 502);
  }
  const names = nameIndex(overview);
  const h = (x) => humanize(x, names);
  analysisCache = {
    analysis: {
      summary: h(parsed.summary),
      winners: (parsed.winners || []).map(h).slice(0, 6),
      losers: (parsed.losers || []).map(h).slice(0, 6),
      insights: (parsed.insights || []).map(h).slice(0, 8),
      warnings: (parsed.warnings || []).map(h).slice(0, 5),
      actions: validateActions(parsed.actions, overview).map(a => ({ ...a, reason: h(a.reason) })),
    },
    range: overview.range,
    model,
    generatedAt: new Date().toISOString(),
    quota,
  };
  console.log(`[ADS] AI tahlil yaratildi (${model}), takliflar: ${analysisCache.analysis.actions.length}, bugun ${quota.used}/${quota.limit}`);
  return analysisCache;
}

// Lid kartasi uchun: reklama ID -> { campaign, ad } nomlari. Eski hisob reklamalari ham o'qiladi.
// Nomlar kam o'zgaradi, shuning uchun uzoq saqlanadi; ro'yxat Meta sekin bo'lsa ham kutib qolmasligi uchun vaqt chegarasi bor.
const AD_NAME_TTL_MS = 12 * 60 * 60 * 1000;
const AD_NAME_MISS_TTL_MS = 30 * 60 * 1000;
const adNames = new Map();
const adNamePending = new Map();

function fetchAdName(id) {
  if (adNamePending.has(id)) return adNamePending.get(id);
  const p = graph.get(id, { fields: 'name,campaign{name}' })
    .then((r) => ({ campaign: r.campaign?.name || null, ad: r.name || null }))
    .catch(() => null)
    .then((names) => {
      adNames.set(id, { at: Date.now(), names });
      adNamePending.delete(id);
      return names;
    });
  adNamePending.set(id, p);
  return p;
}

async function resolveAdNames(adIds, { waitMs = 2500 } = {}) {
  const out = new Map();
  const missing = [];
  for (const id of new Set(adIds.filter((x) => /^\d{5,25}$/.test(String(x || ''))).map(String))) {
    const hit = adNames.get(id);
    const ttl = hit?.names ? AD_NAME_TTL_MS : AD_NAME_MISS_TTL_MS;
    if (hit && Date.now() - hit.at < ttl) { if (hit.names) out.set(id, hit.names); } else missing.push(id);
  }
  if (missing.length && process.env.META_MARKETING_PAGE_TOKEN) {
    // Bir vaqtda ko'pi bilan 5 ta so'rov; vaqt tugasa qolganlari keyingi yuklashda chiqadi
    const queue = [...missing];
    const worker = async () => { while (queue.length) { const id = queue.shift(); const names = await fetchAdName(id); if (names) out.set(id, names); } };
    const all = Promise.all(Array.from({ length: Math.min(5, queue.length) }, worker));
    await Promise.race([all, new Promise((r) => setTimeout(r, waitMs))]);
  }
  return out;
}

module.exports = {
  resolveAdNames,
  config, getAccount, getOverview, getBilling, getBreakdown, generateAnalysis, getCachedAnalysis,
  setStatus, setBudget, duplicate, createTestAd, boostPost, createCampaign, launchCampaign, uploadAdVideo, getAdVideoStatus, uploadAdCover, createLeadForm, deleteCampaign, getBoostOptions, getGeoOptions, clearCache,
  _internal: { resolveRange, pickResult, validateActions, metricsOf, humanize },
};
