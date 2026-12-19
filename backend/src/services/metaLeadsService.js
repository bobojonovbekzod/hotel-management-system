const { PrismaClient } = require('@prisma/client');
const ads = require('./adsService');

const prisma = new PrismaClient();
const GRAPH_BASE = 'https://graph.facebook.com/v20.0';

function cleanMetaVal(str, fallback = '') {
  if (!str) return fallback;
  if (typeof str !== 'string') return String(str);
  if (str.includes('<test lead:') || str.includes('dummy data for')) {
    if (str.includes('ism') || str.includes('name')) return 'Test Mijoz (Meta Test)';
    if (str.includes('phone') || str.includes('telefon') || str.includes('bog\'lanish')) return '+998901234567';
    if (str.includes('filial') || str.includes('shaxar') || str.includes('city')) return 'Toshkent Filiali';
    return str.replace(/<test lead: dummy data for |>/gi, '').trim();
  }
  return str.trim();
}

function normalizePhone(val) {
  if (!val) return '';
  let cleaned = String(val).replace(/[^\d+]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('+')) return cleaned;
  if (cleaned.startsWith('998') && cleaned.length === 12) return '+' + cleaned;
  if (cleaned.length === 9) return '+998' + cleaned;
  return '+' + cleaned;
}

function parseMetaFieldData(fieldData = [], { allowTestDummy = true } = {}) {
  let firstName = '';
  let lastName = '';
  let extractedName = '';
  let extractedPhone = '';
  let fallbackPhone = '';
  let extractedCity = '';
  const extraNotes = [];
  let isTestDummy = false;

  for (const field of Array.isArray(fieldData) ? fieldData : []) {
    const rawVal = Array.isArray(field.values) && field.values[0] ? String(field.values[0]) : '';
    if (rawVal.includes('<test lead:') || rawVal.includes('dummy data for')) {
      isTestDummy = true;
    }
    const lowerName = (field.name || '').toLowerCase();
    const lowerVal = rawVal.toLowerCase();

    // 1. Ism
    if (lowerName === 'first_name') {
      firstName = cleanMetaVal(rawVal, '');
    } else if (lowerName === 'last_name') {
      lastName = cleanMetaVal(rawVal, '');
    } else if (lowerName.includes('ism') || lowerName.includes('name') || lowerName.includes('full_name')) {
      if (!extractedName) extractedName = cleanMetaVal(rawVal, 'Meta Mijoz');
    }
    // 2. Telefon (typed_phone birinchi navbatda, avtomatik phone_number zaxirada)
    else if (lowerName.includes('typed_phone') || lowerName.includes('telefon')) {
      extractedPhone = cleanMetaVal(rawVal, '');
    } else if (lowerName.includes('phone') || lowerName.includes('raqam') || lowerName.includes('tel')) {
      fallbackPhone = cleanMetaVal(rawVal, '');
    }
    // 3. Shahar / Hudud / q3
    else if (
      lowerName === 'q3' ||
      lowerName.includes('shaxar') ||
      lowerName.includes('shahar') ||
      lowerName.includes('filial') ||
      lowerName.includes('city') ||
      lowerName.includes('region') ||
      lowerName.includes('hudud')
    ) {
      if (lowerVal.includes('q3_o1') || lowerVal.includes('toshkent')) {
        extractedCity = 'Toshkent';
      } else if (lowerVal.includes('q3_o2') || lowerVal.includes('samarqand')) {
        extractedCity = 'Samarqand';
      } else if (lowerVal.includes('q3_o3') || lowerVal.includes('buxoro')) {
        extractedCity = 'Buxoro';
      } else {
        extractedCity = cleanMetaVal(rawVal, 'Toshkent');
      }
      extraNotes.push(`Tanlangan shahar: ${extractedCity}`);
    } else if (rawVal) {
      extraNotes.push(`${field.name}: ${cleanMetaVal(rawVal, '')}`);
    }
  }

  if (!extractedName && (firstName || lastName)) {
    extractedName = [firstName, lastName].filter(Boolean).join(' ').trim();
  }

  const finalPhone = normalizePhone(extractedPhone) || normalizePhone(fallbackPhone) || '+998901234567';

  if (isTestDummy && !allowTestDummy) return null;

  return {
    name: extractedName || 'Meta Mijoz',
    phone: finalPhone,
    region: extractedCity || 'Toshkent',
    notes: extraNotes.join('\n'),
    isTestDummy
  };
}

// Meta bitta lidni qayta yuborishi yoki sinxronizatsiya bilan kesishishi mumkin: leadgen_id bo'yicha takror yozilmaydi.
const recentLeadgens = new Map();
function claimLeadgen(id) {
  const now = Date.now();
  for (const [k, t] of recentLeadgens) {
    if (now - t > 24 * 3600 * 1000) recentLeadgens.delete(k);
  }
  if (recentLeadgens.has(id)) return false;
  recentLeadgens.set(id, now);
  return true;
}

function releaseLeadgen(id) {
  recentLeadgens.delete(id);
}

async function leadgenExists(id) {
  const found = await prisma.lead.findFirst({
    where: { notes: { contains: `Leadgen ID: ${id}` } },
    select: { id: true }
  });
  return !!found;
}

function getMetaToken(overrideToken) {
  return (overrideToken || process.env.META_ACCESS_TOKEN || process.env.META_PAGE_ACCESS_TOKEN || process.env.META_MARKETING_PAGE_TOKEN || '').trim();
}

function getCandidateMetaTokens(overrideToken) {
  const list = overrideToken
    ? [overrideToken]
    : [process.env.META_ACCESS_TOKEN, process.env.META_PAGE_ACCESS_TOKEN, process.env.META_MARKETING_PAGE_TOKEN];
  return [...new Set(list.map((t) => (t || '').trim()).filter(Boolean))];
}

async function fetchMetaLeadDetails(leadgenId, accessToken) {
  if (!leadgenId) return null;
  try {
    const tokens = getCandidateMetaTokens(accessToken);
    if (!tokens.length) {
      console.warn('[META-LEADS] Meta token topilmadi (META_ACCESS_TOKEN / META_PAGE_ACCESS_TOKEN)');
      return null;
    }

    for (const token of tokens) {
      const res = await fetch(
        `${GRAPH_BASE}/${leadgenId}?fields=id,created_time,field_data,ad_id,form_id&access_token=${encodeURIComponent(token)}`,
        { signal: AbortSignal.timeout(15000) }
      );
      const data = await res.json();
      console.log('📦 META GRAPH API LEAD DATA:', JSON.stringify(data, null, 2));

      if (data && data.error) {
        console.warn(`[META-LEADS] Leadgen ${leadgenId} Graph API xatosi:`, data.error.message || data.error);
        continue;
      }

      if (data && data.field_data) {
        const parsed = parseMetaFieldData(data.field_data, { allowTestDummy: true });
        if (!parsed) return null;
        return {
          ...parsed,
          leadgenId: String(leadgenId),
          adId: data.ad_id || null,
          formId: data.form_id || null,
          createdTime: data.created_time ? new Date(data.created_time) : null
        };
      }
    }
  } catch (err) {
    console.error('Error fetching Meta lead details:', err.message);
  }
  return null;
}

async function createLeadFromCandidate(c, io) {
  const savedLead = await prisma.lead.create({
    data: {
      companyId: c.companyId || 1,
      name: c.name || 'Yangi Mijoz',
      phone: c.phone || '+998',
      region: c.region !== undefined ? c.region : 'toshkent_shaxri',
      source: c.source || 'Instagram Ads (Meta Direct)',
      notes: c.notes || '',
      stage: 'new',
      revenue: 0,
      adId: /^\d{5,25}$/.test(String(c.adId || '')) ? String(c.adId) : null,
      ...(c.createdAt instanceof Date && !Number.isNaN(c.createdAt.getTime()) ? { createdAt: c.createdAt } : {})
    }
  });

  const names = savedLead.adId ? (await ads.resolveAdNames([savedLead.adId]).catch(() => new Map())).get(savedLead.adId) : null;
  const leadPayload = {
    id: `Lead #${savedLead.id}`,
    dbId: savedLead.id,
    name: savedLead.name,
    phone: savedLead.phone,
    region: savedLead.region,
    source: savedLead.source,
    campaignName: names?.campaign || null,
    adName: names?.ad || null,
    notes: savedLead.notes,
    stage: savedLead.stage,
    revenue: savedLead.revenue,
    createdAt: savedLead.createdAt
  };

  if (io) io.emit('new_lead_received', leadPayload);
  return leadPayload;
}

async function fetchAllLeadForms(pageId, token, limitForms) {
  const allForms = [];
  let nextUrl = `${GRAPH_BASE}/${pageId}/leadgen_forms?fields=id,name,status,leads_count&limit=${limitForms}&access_token=${encodeURIComponent(token)}`;
  for (let page = 0; page < 5 && nextUrl; page++) {
    const formsRes = await fetch(nextUrl, { signal: AbortSignal.timeout(15000) });
    const formsJson = await formsRes.json();
    if (!formsRes.ok || formsJson.error) {
      throw new Error(formsJson?.error?.message || `Meta forms HTTP ${formsRes.status}`);
    }
    if (Array.isArray(formsJson.data)) allForms.push(...formsJson.data);
    nextUrl = formsJson.paging?.next || null;
  }
  return allForms;
}

async function syncMetaLeads({ io = null, limitForms = 100, limitLeads = 25 } = {}) {
  const tokens = getCandidateMetaTokens();
  const pageId = (process.env.META_PAGE_ID || '').trim();
  if (!tokens.length || !pageId) {
    console.warn(`[META-LEADS-SYNC] Sozlama yetishmaydi: token=${tokens.length > 0}, pageId=${Boolean(pageId)}`);
    return { synced: 0, skipped: 0, formsChecked: 0, leads: [] };
  }

  let token = tokens[0];
  let allForms = null;
  let lastErr = null;
  for (const t of tokens) {
    try {
      allForms = await fetchAllLeadForms(pageId, t, limitForms);
      token = t;
      break;
    } catch (err) {
      lastErr = err;
      console.warn(`[META-LEADS-SYNC] Token bilan leadgen_forms o'qib bo'lmadi: ${err.message}`);
    }
  }
  if (!allForms) {
    throw lastErr || new Error('Meta leadgen_forms yuklanmadi');
  }

  const forms = allForms.filter((f) => (f.leads_count || 0) > 0 || f.status === 'ACTIVE');
  const created = [];
  let skipped = 0;

  for (const form of forms) {
    const leadsRes = await fetch(
      `${GRAPH_BASE}/${form.id}/leads?fields=id,created_time,field_data,ad_id,form_id&limit=${limitLeads}&access_token=${encodeURIComponent(token)}`,
      { signal: AbortSignal.timeout(15000) }
    );
    const leadsJson = await leadsRes.json();
    if (!leadsRes.ok || leadsJson.error) {
      console.warn(`[META-LEADS-SYNC] Form ${form.id} o'qishda xato:`, leadsJson?.error?.message || leadsRes.status);
      continue;
    }

    for (const item of leadsJson.data || []) {
      const leadgenId = String(item.id || '');
      if (!/^\d{5,25}$/.test(leadgenId)) continue;

      if (!claimLeadgen(leadgenId)) {
        skipped++;
        continue;
      }

      try {
        if (await leadgenExists(leadgenId)) {
          skipped++;
          continue;
        }

        const parsed = parseMetaFieldData(item.field_data, { allowTestDummy: false });
        if (!parsed) {
          skipped++;
          continue;
        }

        const notes = [parsed.notes, `Meta Form: ${form.name}`, `Leadgen ID: ${leadgenId}`].filter(Boolean).join('\n');
        const payload = await createLeadFromCandidate(
          {
            leadgenId,
            companyId: 1,
            name: parsed.name,
            phone: parsed.phone,
            region: parsed.region,
            source: 'Instagram Ads (Meta Direct)',
            notes,
            adId: item.ad_id || null,
            createdAt: item.created_time ? new Date(item.created_time) : undefined
          },
          io
        );
        created.push(payload);
        console.log(`[META-LEADS-SYNC] Yangi lid sinxronlandi: ${payload.id} (${payload.name}, ${payload.phone})`);
      } catch (err) {
        releaseLeadgen(leadgenId);
        console.error(`[META-LEADS-SYNC] Leadgen ${leadgenId} saqlashda xato:`, err.message);
      }
    }
  }

  return { synced: created.length, skipped, formsChecked: forms.length, leads: created };
}

module.exports = {
  cleanMetaVal,
  parseMetaFieldData,
  claimLeadgen,
  releaseLeadgen,
  leadgenExists,
  fetchMetaLeadDetails,
  createLeadFromCandidate,
  syncMetaLeads
};

