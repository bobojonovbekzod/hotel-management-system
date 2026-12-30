const express = require('express');
const router = express.Router();
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const { authenticate, authorize } = require('../middleware/auth');
const { verifyLeadsWebhook } = require('../middleware/metaSignature');
const { RECORDING_ROLES, signRecordingUrl } = require('../utils/recordingUrl');
const ads = require('../services/adsService');

const {
  claimLeadgen,
  releaseLeadgen,
  leadgenExists,
  fetchMetaLeadDetails,
  createLeadFromCandidate,
  syncMetaLeads
} = require('../services/metaLeadsService');

// -------------------------------------------------------------
// PUBLIC WEBHOOKS (META / INSTAGRAM / MAKE.COM / ZAPIER)
// -------------------------------------------------------------

// POST /api/leads/meta-webhook - Receive Meta Lead Ads
router.post('/meta-webhook', verifyLeadsWebhook, async (req, res) => {
  try {
    console.log('📥 INCOMING META LEAD BODY:', JSON.stringify(req.body, null, 2));

    let bodyData = req.body || {};
    if (typeof req.body === 'string') {
      try {
        bodyData = JSON.parse(req.body);
      } catch (e) {
        bodyData = {};
      }
    }

    const source = bodyData.source || req.query.source || 'Instagram Ads (Meta Direct)';
    const candidates = [];

    if (Array.isArray(bodyData.entry)) {
      // Meta Lead Ads xabari: har bir leadgen alohida lid. Kompaniya so'rovdan olinmaydi.
      for (const entryItem of bodyData.entry) {
        for (const change of Array.isArray(entryItem.changes) ? entryItem.changes : []) {
          if (change.field !== 'leadgen' || !change.value?.leadgen_id) continue;
          const leadgenId = String(change.value.leadgen_id);
          if (!/^\d{5,25}$/.test(leadgenId)) continue;
          if (!claimLeadgen(leadgenId) || await leadgenExists(leadgenId)) {
            console.log(`[LEADS] Leadgen ${leadgenId} avval qabul qilingan, takror yozilmadi`);
            continue;
          }
          const fetched = await fetchMetaLeadDetails(leadgenId);
          if (!fetched && !req.webhookAuth) {
            // Imzosiz so'rov: lid Meta'da topilmasa soxta deb hisoblanadi
            console.warn(`[LEADS] Leadgen ${leadgenId} imzosiz keldi va Graph API'da tasdiqlanmadi, yozilmadi`);
            releaseLeadgen(leadgenId);
            continue;
          }
          candidates.push({
            leadgenId,
            companyId: 1,
            name: fetched ? fetched.name : `Meta Lead #${leadgenId.slice(-4)}`,
            phone: fetched ? fetched.phone : '+998',
            region: fetched?.region || 'toshkent_shaxri',
            notes: fetched
              ? [fetched.notes, `Leadgen ID: ${leadgenId}`].filter(Boolean).join('\n')
              : `Meta Form ID: ${change.value.form_id || ''}, Leadgen ID: ${leadgenId}`,
            adId: change.value.ad_id || fetched?.adId || null
          });
        }
      }
    } else if (req.webhookAuth === 'key') {
      // Make.com / Zapier: maydonlar to'g'ridan-to'g'ri keladi
      const companyId = parseInt(bodyData.companyId);
      candidates.push({
        companyId: companyId > 0 ? companyId : 1,
        name: bodyData.name || req.query.name,
        phone: bodyData.phone || req.query.phone,
        region: bodyData.region || req.query.region || 'toshkent_shaxri',
        notes: bodyData.notes || req.query.notes || '',
        adId: bodyData.ad_id || req.query.ad_id || null
      });
    }

    const io = req.app.get('io');
    const saved = [];
    for (const c of candidates) {
      try {
        const leadPayload = await createLeadFromCandidate({ ...c, source }, io);
        saved.push(leadPayload);
      } catch (e) {
        if (c.leadgenId) releaseLeadgen(c.leadgenId);
        throw e;
      }
    }

    res.status(200).json({
      success: true,
      message: saved.length ? 'Lead received and stored successfully!' : 'No new lead',
      data: saved[0] || null,
      count: saved.length
    });
  } catch (error) {
    console.error('Lead webhook error:', error);
    res.status(200).json({ success: true, message: 'Lead acknowledged' });
  }
});

// GET /api/leads/meta-webhook - Meta Webhook Verification Challenge
router.get('/meta-webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode && process.env.META_LEAD_VERIFY_TOKEN && token === process.env.META_LEAD_VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }
  res.sendStatus(403);
});

// POST /api/leads/sync-meta - Qo'lda Meta Lead Forms dan o'tkazib yuborilgan lidlarni sinxronlash
router.post('/sync-meta', authenticate, authorize('operator', 'admin', 'owner', 'director', 'superadmin'), async (req, res) => {
  try {
    const io = req.app.get('io');
    const result = await syncMetaLeads({ io });
    res.json({ success: true, ...result });
  } catch (err) {
    console.error('[META-LEADS-SYNC] Manual sync error:', err.message);
    res.status(500).json({ success: false, message: err.message });
  }
});

// -------------------------------------------------------------
// AUTHENTICATED CALL CENTER & CRM ENDPOINTS
// -------------------------------------------------------------

// GET /api/leads - Fetch all leads
router.get('/', authenticate, async (req, res) => {
  try {
    const companyId = req.user.companyId || 1;
    const { search, stage } = req.query;

    const where = { companyId };
    if (stage && stage !== 'all') {
      where.stage = stage;
    }
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
        { notes: { contains: search, mode: 'insensitive' } }
      ];
    }

    const leads = await prisma.lead.findMany({
      where,
      include: {
        branch: { select: { id: true, name: true } },
        assignedTo: { select: { id: true, name: true } },
        callLogs: { orderBy: { createdAt: 'desc' } }
      },
      orderBy: { createdAt: 'desc' }
    });

    const adNames = await ads.resolveAdNames(leads.map(l => l.adId)).catch(() => new Map());

    const formattedLeads = leads.map(l => ({
      id: `Lead #${l.id}`,
      dbId: l.id,
      branchId: l.branchId,
      branch: l.branch,
      name: l.name,
      phone: l.phone,
      region: l.region,
      tag: l.tag || l.source || '',
      source: l.source,
      campaignName: adNames.get(l.adId)?.campaign || null,
      adName: adNames.get(l.adId)?.ad || null,
      roomType: l.roomType,
      revenue: l.revenue || 0,
      stage: l.stage,
      taskStatus: l.taskStatus || 'none',
      taskText: l.taskText || 'No Tasks 🟡',
      nextCallDate: l.nextCallDate ? l.nextCallDate.toISOString() : null,
      nextCallNote: l.nextCallNote || '',
      notes: l.notes || '',
      createdAt: l.createdAt.toISOString(),
      rawCreatedAt: l.createdAt,
      timeline: (l.callLogs || []).map(cl => ({
        id: cl.id,
        type: 'call',
        text: `${cl.direction === 'incoming' ? 'Kiruvchi' : 'Chiquvchi'} qo'ng'iroq (${Math.floor(cl.duration / 60)}m ${cl.duration % 60}s)`,
        time: cl.createdAt.toLocaleTimeString('ru-RU', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit' }),
        audioUrl: RECORDING_ROLES.includes(req.user.role) ? signRecordingUrl(cl.audioUrl) : null
      }))
    }));

    res.json({ success: true, data: formattedLeads });
  } catch (error) {
    console.error('Error fetching leads:', error);
    res.status(500).json({ success: false, message: 'Lidlarni yuklashda xatolik' });
  }
});

// POST /api/leads - Create a new lead manually
router.post('/', authenticate, async (req, res) => {
  try {
    const companyId = req.user.companyId || 1;
    const { name, phone, region, tag, source, roomType, checkIn, checkOut, notes, revenue, stage, branchId } = req.body;

    const lead = await prisma.lead.create({
      data: {
        companyId,
        branchId: branchId ? parseInt(branchId) : (req.user.branchId || null),
        name: name || 'Yangi Mijoz',
        phone: phone ? phone.trim() : '',
        region: region || 'toshkent_shaxri',
        tag: tag || null,
        source: source || "Qo'lda kiritildi (Operator)",
        roomType: roomType || 'Standard',
        checkIn: checkIn ? new Date(checkIn) : null,
        checkOut: checkOut ? new Date(checkOut) : null,
        notes: notes || '',
        revenue: parseFloat(revenue) || 0,
        stage: stage || 'new',
        assignedToId: req.user.id
      },
      include: {
        branch: { select: { id: true, name: true } }
      }
    });

    const leadFormatted = {
      id: `Lead #${lead.id}`,
      dbId: lead.id,
      branchId: lead.branchId,
      branch: lead.branch,
      name: lead.name,
      phone: lead.phone,
      region: lead.region,
      tag: lead.tag || lead.source,
      source: lead.source,
      roomType: lead.roomType,
      revenue: lead.revenue,
      stage: lead.stage,
      taskStatus: 'none',
      taskText: 'No Tasks 🟡',
      notes: lead.notes,
      createdAt: lead.createdAt.toLocaleString('ru-RU', { timeZone: 'Asia/Tashkent' }),
      rawCreatedAt: lead.createdAt,
      timeline: []
    };

    const io = req.app.get('io');
    if (io) {
      io.emit('new_lead_received', leadFormatted);
    }

    res.status(201).json({ success: true, data: leadFormatted });
  } catch (error) {
    console.error('Error creating lead:', error);
    res.status(500).json({ success: false, message: 'Lid yaratishda xatolik yuz berdi' });
  }
});

// PATCH /api/leads/:id - Update lead (stage, notes, revenue, etc.)
router.patch('/:id', authenticate, authorize('operator', 'owner', 'director', 'superadmin'), async (req, res) => {
  try {
    const leadId = parseInt(req.params.id.replace('Lead #', ''));
    const ownLead = await prisma.lead.findFirst({ where: { id: leadId, companyId: req.user.companyId || 1 }, select: { id: true } });
    if (!ownLead) return res.status(404).json({ success: false, message: 'Lid topilmadi' });
    const { stage, notes, revenue, name, phone, region, taskStatus, taskText, branchId, createdAt, nextCallDate, nextCallNote } = req.body;

    const dataToUpdate = {};
    if (stage !== undefined) dataToUpdate.stage = stage;
    if (notes !== undefined) dataToUpdate.notes = notes;
    if (revenue !== undefined) dataToUpdate.revenue = parseFloat(revenue);
    if (name !== undefined) dataToUpdate.name = name;
    if (phone !== undefined) dataToUpdate.phone = phone;
    if (region !== undefined) dataToUpdate.region = region;
    if (taskStatus !== undefined) dataToUpdate.taskStatus = taskStatus;
    if (taskText !== undefined) dataToUpdate.taskText = taskText;
    if (branchId !== undefined) dataToUpdate.branchId = branchId ? parseInt(branchId) : null;
    if (nextCallDate !== undefined) {
      if (nextCallDate === null || nextCallDate === '') {
        dataToUpdate.nextCallDate = null;
      } else {
        const parsedNextCall = new Date(nextCallDate);
        if (isNaN(parsedNextCall.getTime())) {
          return res.status(400).json({ success: false, message: "Keyingi qo'ng'iroq sanasi noto'g'ri" });
        }
        dataToUpdate.nextCallDate = parsedNextCall;
      }
    }
    if (nextCallNote !== undefined) {
      dataToUpdate.nextCallNote = nextCallNote ? String(nextCallNote).trim() : null;
    }
    if (createdAt !== undefined) {
      const parsedDate = new Date(createdAt);
      if (isNaN(parsedDate.getTime())) {
        return res.status(400).json({ success: false, message: "Noto'g'ri sana formati" });
      }
      dataToUpdate.createdAt = parsedDate;
    }

    const updated = await prisma.lead.update({
      where: { id: leadId },
      data: dataToUpdate,
      include: { branch: { select: { id: true, name: true } } }
    });

    const io = req.app.get('io');
    if (io) {
      io.emit('lead_updated', {
        id: `Lead #${updated.id}`,
        dbId: updated.id,
        ...dataToUpdate,
        ...(dataToUpdate.createdAt ? { createdAt: updated.createdAt.toISOString(), rawCreatedAt: updated.createdAt } : {}),
        ...(dataToUpdate.nextCallDate !== undefined ? { nextCallDate: updated.nextCallDate ? updated.nextCallDate.toISOString() : null } : {}),
        ...(dataToUpdate.nextCallNote !== undefined ? { nextCallNote: updated.nextCallNote || '' } : {}),
        branch: updated.branch
      });
    }

    res.json({ success: true, data: updated });
  } catch (error) {
    console.error('Error updating lead:', error);
    res.status(500).json({ success: false, message: 'Lidni yangilashda xatolik' });
  }
});

// DELETE /api/leads/:id - Delete a lead
router.delete('/:id', authenticate, authorize('operator', 'owner', 'director', 'superadmin'), async (req, res) => {
  try {
    const leadId = parseInt(req.params.id.replace('Lead #', ''));
    const ownLead = await prisma.lead.findFirst({ where: { id: leadId, companyId: req.user.companyId || 1 }, select: { id: true } });
    if (!ownLead) return res.status(404).json({ success: false, message: 'Lid topilmadi' });
    await prisma.leadCallLog.deleteMany({ where: { leadId } });
    await prisma.lead.delete({ where: { id: leadId } });
    res.json({ success: true, message: "Lid o'chirildi" });
  } catch (error) {
    console.error('Error deleting lead:', error);
    res.status(500).json({ success: false, message: "Lidni o'chirishda xatolik" });
  }
});

// GET /api/leads/stats - Dynamic KPI Analytics for Call Operator & Owner
router.get('/stats', authenticate, async (req, res) => {
  try {
    const companyId = req.user.companyId || 1;
    const { period = 'month', month, year, startDate: startParam, endDate: endParam } = req.query;

    const TZ_OFFSET_MS = 5 * 3600 * 1000; // Asia/Tashkent (UTC+5)
    const nowUtc = new Date();
    const nowUz = new Date(nowUtc.getTime() + TZ_OFFSET_MS);
    const nowY = nowUz.getUTCFullYear();
    const nowM = nowUz.getUTCMonth(); // 0..11
    const nowD = nowUz.getUTCDate();

    const uzMidnightUtc = (y, m, d) => new Date(Date.UTC(y, m, d, 0, 0, 0) - TZ_OFFSET_MS);
    const parseYmd = (str) => {
      if (!str || typeof str !== 'string') return null;
      const m = str.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!m) return null;
      return { y: parseInt(m[1], 10), m: parseInt(m[2], 10) - 1, d: parseInt(m[3], 10) };
    };

    const targetYear = (year !== undefined && year !== '' && !Number.isNaN(parseInt(year, 10)))
      ? parseInt(year, 10)
      : nowY;
    const targetMonth = (month !== undefined && month !== '' && !Number.isNaN(parseInt(month, 10)))
      ? parseInt(month, 10)
      : nowM;

    let startDate = null;
    let endDate = null; // exclusive upper bound

    if (period === 'all') {
      startDate = null;
      endDate = null;
    } else if (period === 'custom') {
      const s = parseYmd(startParam);
      const e = parseYmd(endParam);
      if (s && e) {
        startDate = uzMidnightUtc(s.y, s.m, s.d);
        endDate = uzMidnightUtc(e.y, e.m, e.d + 1);
      } else if (s) {
        startDate = uzMidnightUtc(s.y, s.m, s.d);
        endDate = uzMidnightUtc(s.y, s.m, s.d + 1);
      } else if (e) {
        startDate = uzMidnightUtc(e.y, e.m, e.d);
        endDate = uzMidnightUtc(e.y, e.m, e.d + 1);
      } else {
        startDate = uzMidnightUtc(nowY, nowM, 1);
        endDate = uzMidnightUtc(nowY, nowM, nowD + 1);
      }
    } else if (period === 'today') {
      startDate = uzMidnightUtc(nowY, nowM, nowD);
      endDate = uzMidnightUtc(nowY, nowM, nowD + 1);
    } else if (period === 'week') {
      const dow = nowUz.getUTCDay() || 7; // 1=Mon..7=Sun
      startDate = uzMidnightUtc(nowY, nowM, nowD - dow + 1);
      endDate = uzMidnightUtc(nowY, nowM, nowD + 1);
    } else {
      // 'month' or specific month+year
      startDate = uzMidnightUtc(targetYear, targetMonth, 1);
      endDate = uzMidnightUtc(targetYear, targetMonth + 1, 1);
    }

    const createdAtFilter = {};
    if (startDate) createdAtFilter.gte = startDate;
    if (endDate) createdAtFilter.lt = endDate;

    const whereTime = {
      companyId,
      ...(Object.keys(createdAtFilter).length > 0 ? { createdAt: createdAtFilter } : {})
    };

    // Calculate Monthly Leads for Chart (Tashkent timezone boundaries)
    const monthNames = ['Yan', 'Fev', 'Mar', 'Apr', 'May', 'Iyun', 'Iyul', 'Avg', 'Sen', 'Okt', 'Noy', 'Dek'];

    const monthlyPromises = [];
    for (let i = 0; i < 12; i++) {
      const mStart = uzMidnightUtc(targetYear, i, 1);
      const mEnd = uzMidnightUtc(targetYear, i + 1, 1);
      monthlyPromises.push(
        prisma.lead.count({
          where: {
            companyId,
            createdAt: { gte: mStart, lt: mEnd }
          }
        }).then(count => ({ month: monthNames[i], monthIndex: i, count }))
      );
    }
    const monthlyLeadsData = await Promise.all(monthlyPromises);

    // 1. Leads by Stage
    const leads = await prisma.lead.findMany({ 
      where: whereTime,
      include: { branch: { select: { id: true, name: true } } }
    });
    const totalLeads = leads.length;
    const bookedLeads = leads.filter(l => ['booked', 'sold', 'repeat_sale'].includes(l.stage));
    const bookedCount = bookedLeads.length;
    const totalRevenue = bookedLeads.reduce((sum, l) => sum + (l.revenue || 0), 0);
    const noAnswerCount = leads.filter(l => l.stage === 'no_answer').length;
    const convRate = totalLeads > 0 ? Math.round((bookedCount / totalLeads) * 100) : 0;

    // 2. Call Logs stats (Dynamic from Asterisk master.db & DB)
    let asteriskDuration = 0;
    let asteriskTotalCalls = 0;
    try {
      const { NodeSSH } = require('node-ssh');
      const astSSH = new NodeSSH();
      await astSSH.connect({
        host: '89.126.208.59',
        username: 'root',
        password: process.env.ASTERISK_SSH_PASSWORD,
        readyTimeout: 4000
      });
      const cdrStatsQuery = `sqlite3 -header -csv /var/log/asterisk/master.db "
        SELECT calldate, billsec 
        FROM cdr 
        WHERE lastapp != 'Hangup'
        ORDER BY calldate DESC;
      "`;
      const cdrRes = await astSSH.execCommand(cdrStatsQuery);
      astSSH.dispose();

      const lines = cdrRes.stdout.trim().split('\n').filter(Boolean);
      if (lines.length > 0 && lines[0].toLowerCase().includes('calldate')) lines.shift();

      for (const line of lines) {
        const parts = line.split(',');
        const start = (parts[0] || '').replace(/"/g, '').trim();
        const billsec = parseInt((parts[1] || '').replace(/"/g, '')) || 0;
        if (start) {
          const callDateObj = new Date(start.replace(' ', 'T') + '+05:00');
          if ((!startDate || callDateObj >= startDate) && (!endDate || callDateObj < endDate)) {
            asteriskTotalCalls++;
            asteriskDuration += billsec;
          }
        }
      }
    } catch (astErr) {
      console.log('Asterisk stats lookup note:', astErr.message);
    }

    const callLogs = await prisma.leadCallLog.findMany({ where: whereTime });
    const dbCallsCount = callLogs.length;
    const dbDuration = callLogs.reduce((sum, cl) => sum + (cl.duration || 0), 0);

    const totalCalls = Math.max(asteriskTotalCalls, dbCallsCount);
    const totalDuration = Math.max(asteriskDuration, dbDuration);

    const hours = Math.floor(totalDuration / 3600);
    const mins = Math.floor((totalDuration % 3600) / 60);
    const talkTimeString = hours > 0 ? `${hours} soat ${mins} daq` : `${mins} daq`;

    // 3. Source Breakdown
    const sources = {};
    leads.forEach(l => {
      const s = l.source || 'Boshqa';
      sources[s] = (sources[s] || 0) + 1;
    });

    const sourceBreakdown = Object.keys(sources)
      .map(name => ({
        name,
        count: sources[name],
        percent: totalLeads > 0 ? Math.round((sources[name] / totalLeads) * 100) : 0
      }))
      .sort((a, b) => b.count - a.count);

    // 4. Branch Breakdown (Faqat sotuv bo'lgan lidlar kesimida)
    const soldLeads = leads.filter(l => ['sold', 'repeat_sale'].includes(l.stage));
    const totalSoldLeads = soldLeads.length;
    const branchMap = {};
    const branchRevMap = {};
    soldLeads.forEach(l => {
      const bName = l.branch?.name || (l.branchId ? `Filial #${l.branchId}` : "Filial belgilanmagan");
      branchMap[bName] = (branchMap[bName] || 0) + 1;
      branchRevMap[bName] = (branchRevMap[bName] || 0) + (l.revenue || 0);
    });

    const branchBreakdown = Object.keys(branchMap).map(name => ({
      name,
      count: branchMap[name],
      revenue: branchRevMap[name] || 0,
      percent: totalSoldLeads > 0 ? Math.round((branchMap[name] / totalSoldLeads) * 100) : 0
    })).sort((a, b) => b.count - a.count);

    // 5. Daily Leads Breakdown by Source (Tanlangan davr bo'yicha kunlik taqsimot)
    const toUzDateKey = (utcDate) => {
      const uz = new Date(utcDate.getTime() + TZ_OFFSET_MS);
      const y = uz.getUTCFullYear();
      const m = String(uz.getUTCMonth() + 1).padStart(2, '0');
      const d = String(uz.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    };

    let rangeStartUtc = startDate;
    let rangeEndExclusiveUtc = endDate;
    if (period === 'all') {
      if (leads.length > 0) {
        const minTs = leads.reduce((min, l) => Math.min(min, l.createdAt.getTime()), leads[0].createdAt.getTime());
        const minUz = new Date(minTs + TZ_OFFSET_MS);
        rangeStartUtc = uzMidnightUtc(minUz.getUTCFullYear(), minUz.getUTCMonth(), minUz.getUTCDate());
      } else {
        rangeStartUtc = uzMidnightUtc(nowY, nowM, nowD);
      }
      rangeEndExclusiveUtc = uzMidnightUtc(nowY, nowM, nowD + 1);
    }

    const dailyMap = new Map();
    const dailyBreakdown = [];
    const totalRangeDays = Math.max(1, Math.min(366, Math.round((rangeEndExclusiveUtc.getTime() - rangeStartUtc.getTime()) / (24 * 3600 * 1000))));
    const isSingleMonth = period === 'month' || (!['today', 'week', 'all', 'custom'].includes(period));

    for (let i = 0; i < totalRangeDays; i++) {
      const curUtc = new Date(rangeStartUtc.getTime() + i * 24 * 3600 * 1000);
      const curUz = new Date(curUtc.getTime() + TZ_OFFSET_MS);
      const y = curUz.getUTCFullYear();
      const mIdx = curUz.getUTCMonth();
      const d = curUz.getUTCDate();
      const dayStr = String(d).padStart(2, '0');
      const monthStr = String(mIdx + 1).padStart(2, '0');
      const key = `${y}-${monthStr}-${dayStr}`;

      const entry = {
        day: isSingleMonth ? d : `${d}-${monthNames[mIdx]}`,
        label: `${d}-${monthNames[mIdx]}`,
        date: `${dayStr}.${monthStr}.${y}`,
        metaAds: 0,
        ai: 0,
        operator: 0,
        other: 0,
        total: 0
      };
      dailyMap.set(key, entry);
      dailyBreakdown.push(entry);
    }

    leads.forEach(l => {
      const key = toUzDateKey(l.createdAt);
      const entry = dailyMap.get(key);
      if (entry) {
        const s = (l.source || '').toLowerCase();
        if (s.includes('meta') || s.includes('direct') || s.includes('ads')) {
          entry.metaAds++;
        } else if (s.includes('ai')) {
          entry.ai++;
        } else if (s.includes('operator') || s.includes("qo'lda")) {
          entry.operator++;
        } else {
          entry.other++;
        }
        entry.total++;
      }
    });

    const todayEndExclusiveUtc = uzMidnightUtc(nowY, nowM, nowD + 1);
    const effectiveEndUtc = new Date(Math.min(rangeEndExclusiveUtc.getTime(), todayEndExclusiveUtc.getTime()));
    const elapsedDaysRaw = Math.round((effectiveEndUtc.getTime() - rangeStartUtc.getTime()) / (24 * 3600 * 1000));
    const safeDays = Math.max(1, elapsedDaysRaw > 0 ? elapsedDaysRaw : totalRangeDays);

    const totalMetaAds = dailyBreakdown.reduce((sum, d) => sum + d.metaAds, 0);
    const totalAi = dailyBreakdown.reduce((sum, d) => sum + d.ai, 0);
    const totalOperator = dailyBreakdown.reduce((sum, d) => sum + d.operator, 0);

    const dailyAverage = {
      daysElapsed: safeDays,
      totalDays: totalRangeDays,
      totalAvg: parseFloat((totalLeads / safeDays).toFixed(1)),
      metaAdsAvg: parseFloat((totalMetaAds / safeDays).toFixed(1)),
      aiAvg: parseFloat((totalAi / safeDays).toFixed(1)),
      operatorAvg: parseFloat((totalOperator / safeDays).toFixed(1))
    };

    // Target Revenue (Default target: 25,000,000 UZS)
    const targetRevenue = 25000000;
    const targetProgress = Math.min(100, Math.round((totalRevenue / targetRevenue) * 100));

    res.json({
      success: true,
      data: {
        totalCalls,
        talkTime: talkTimeString,
        totalDurationSeconds: totalDuration,
        bookedDeals: bookedCount,
        revenue: totalRevenue,
        convRate: `${convRate}%`,
        noAnswer: noAnswerCount,
        totalLeads,
        totalSoldLeads,
        targetRevenue,
        targetProgress,
        sourceBreakdown,
        branchBreakdown,
        dailyBreakdown,
        dailyAverage,
        monthlyLeads: monthlyLeadsData
      }
    });
  } catch (error) {
    console.error('Error fetching operator stats:', error);
    res.status(500).json({ success: false, message: 'Statistikani hisoblashda xatolik' });
  }
});

// GET /api/leads/calls - Fetch Call Logs History (Integrated with Asterisk PBX CDR & Audio)
// GET /api/leads/calls - Fetch Call Logs History with Pagination & Date Filters
router.get('/calls', authenticate, authorize(...RECORDING_ROLES), async (req, res) => {
  try {
    const companyId = req.user.companyId || 1;
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 15));
    const search = (req.query.search || '').trim().toLowerCase();
    const direction = req.query.direction || 'all'; // 'all', 'incoming', 'outgoing', 'recorded'
    const dateRange = req.query.dateRange || 'all'; // 'all', 'today', 'yesterday', 'week', 'month', 'custom'
    const startDate = req.query.startDate;
    const endDate = req.query.endDate;

    // Fetch leads to map names and lead ids
    const leads = await prisma.lead.findMany({
      where: { companyId },
      select: { id: true, name: true, phone: true }
    });

    let allCalls = [];
    try {
      const { NodeSSH } = require('node-ssh');
      const astSSH = new NodeSSH();
      await astSSH.connect({
        host: '89.126.208.59',
        username: 'root',
        password: process.env.ASTERISK_SSH_PASSWORD,
        readyTimeout: 5000
      });

      const cdrQuery = `sqlite3 -header -csv /var/log/asterisk/master.db "
        SELECT calldate, src, dst, clid, channel, dstchannel, duration, billsec, disposition, uniqueid 
        FROM cdr 
        WHERE lastapp != 'Hangup'
        ORDER BY calldate DESC;
      "`;
      const cdrRes = await astSSH.execCommand(cdrQuery);
      const monitorRes = await astSSH.execCommand('find /var/spool/asterisk/monitor/ -type f -size +5k -name "*.*" -printf "%s %p\\n"');
      astSSH.dispose();

      const monitorFiles = (monitorRes.stdout || '').trim().split('\n').filter(Boolean).map(line => {
        const parts = line.trim().split(/\s+/);
        const size = parseInt(parts[0], 10);
        const fullPath = parts[1] || '';
        const filename = fullPath.split('/').pop();
        return { size, filename };
      });

      const lines = cdrRes.stdout.trim().split('\n').filter(Boolean);
      if (lines.length > 0 && lines[0].toLowerCase().includes('calldate')) {
        lines.shift();
      }

      for (const line of lines) {
        const values = [];
        const regex = /(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g;
        let match;
        while ((match = regex.exec(line)) !== null) {
          if (match.index === regex.lastIndex) regex.lastIndex++;
          const val = match[1] !== undefined ? match[1].replace(/""/g, '"') : match[2];
          values.push(val);
        }
        if (values.length >= 9) {
          const calldate = values[0];
          const src = values[1];
          const dst = values[2];
          const clid = values[3];
          const channel = values[4] || '';
          const dstchannel = values[5] || '';
          const duration = parseInt(values[6]) || 0;
          const billsec = parseInt(values[7]) || 0;
          const disposition = values[8] || '';

          const isOutbound = src === '1001w' || channel.includes('1001w');
          const targetPhone = isOutbound ? dst : src;
          const cleanPhone = (targetPhone || '').replace(/\D/g, '');

          // Exclude synthetic developer test patterns and executive/owner private calls
          if (!cleanPhone || cleanPhone.length < 7 || cleanPhone.startsWith('000') || cleanPhone === '1234567' || cleanPhone === '901234567' || cleanPhone.includes('977183925')) {
            continue;
          }

          const isAnswered = disposition === 'ANSWERED' && billsec > 0;
          
          let dateStr = calldate;
          let timeStr = '';
          let rawDate = null;
          if (calldate && calldate.includes(' ')) {
            const [dPart, tPart] = calldate.split(' ');
            if (dPart) {
              const [y, m, d] = dPart.split('-');
              if (y && m && d) dateStr = `${d}.${m}.${y}`;
            }
            if (tPart) {
              timeStr = tPart.slice(0, 5);
            }
            rawDate = new Date(calldate.replace(' ', 'T') + '+05:00');
          }

          const mins = Math.floor(billsec / 60).toString().padStart(2, '0');
          const secs = (billsec % 60).toString().padStart(2, '0');

          // Exact match recording file for THIS call only (must be answered and within +-60 seconds)
          let exactAudioFilename = null;
          if (isAnswered && cleanPhone && calldate) {
            const callDate = new Date(calldate.replace(' ', 'T') + '+05:00').getTime();
            const dateCompact = (calldate.split(' ')[0] || '').replace(/-/g, '');

            let closestDiff = Infinity;
            let bestMatch = null;

            for (const f of monitorFiles) {
              const fName = f.filename;
              if (!fName.includes(cleanPhone.slice(-7)) || !fName.includes(dateCompact)) continue;

              // Match filename timestamp: (in|out)-YYYYMMDD-HHMMSS-PHONE
              const match = fName.match(/(?:in|out)-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/);
              if (match) {
                const fileDate = new Date(
                  `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}+05:00`
                ).getTime();
                const diffSeconds = Math.abs((callDate - fileDate) / 1000);
                if (diffSeconds <= 60 && diffSeconds < closestDiff) {
                  closestDiff = diffSeconds;
                  bestMatch = fName;
                }
              }
            }
            if (bestMatch) {
              exactAudioFilename = bestMatch;
            }
          }

          const hasRecord = isAnswered && !!exactAudioFilename;
          const audioUrl = hasRecord 
            ? signRecordingUrl(`/api/recordings/fetch?filename=${encodeURIComponent(exactAudioFilename)}&phone=${encodeURIComponent(cleanPhone)}&duration=${billsec}`) 
            : null;

          // Match with CRM lead
          const matchedLead = leads.find(l => {
            const lPhone = (l.phone || '').replace(/\D/g, '');
            return lPhone && cleanPhone && (lPhone.includes(cleanPhone.slice(-7)) || cleanPhone.includes(lPhone.slice(-7)));
          });

          allCalls.push({
            id: 'ast-' + calldate.replace(/[- :]/g, '') + '-' + cleanPhone,
            rawDate: rawDate ? rawDate.toISOString() : calldate,
            date: dateStr,
            time: timeStr,
            direction: isOutbound ? 'outgoing' : 'incoming',
            typeText: (isOutbound ? 'Chiquvchi' : 'Kiruvchi') + ' ' + targetPhone,
            name: matchedLead ? matchedLead.name : `Mijoz (+998 ${cleanPhone.length === 9 ? cleanPhone : cleanPhone.slice(-9)})`,
            leadId: matchedLead ? matchedLead.id : null,
            leadName: matchedLead ? `Lead #${matchedLead.id}` : '—',
            phone: '+998 ' + (cleanPhone.length === 9 ? cleanPhone : cleanPhone.slice(-9)),
            duration: `${mins}:${secs}`,
            billsec: billsec,
            status: isAnswered ? 'Muloqot yakunlandi' : (disposition === 'BUSY' ? 'Band' : 'Javobsiz'),
            hasRecord,
            audioUrl,
            operatorName: 'Call Operator'
          });
        }
      }
    } catch (e) {
      console.log('Error fetching PBX calls:', e.message);
    }

    // Sort: newest call at top (descending)
    allCalls.sort((a, b) => new Date(b.rawDate || 0) - new Date(a.rawDate || 0));

    // Date range filtering logic
    const now = new Date();
    const todayStr = now.toLocaleDateString('ru-RU', { timeZone: 'Asia/Tashkent' });

    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = yesterday.toLocaleDateString('ru-RU', { timeZone: 'Asia/Tashkent' });

    const sevenDaysAgo = new Date(now);
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    // 1. Filter by Date Range and Search (base pool for metrics & badges)
    const baseFilteredCalls = allCalls.filter(call => {
      // Date Range Filter
      const callDateObj = new Date(call.rawDate || 0);
      if (dateRange === 'today' && call.date !== todayStr) return false;
      if (dateRange === 'yesterday' && call.date !== yesterdayStr) return false;
      if (dateRange === 'week' && callDateObj < sevenDaysAgo) return false;
      if (dateRange === 'month' && callDateObj < startOfMonth) return false;
      if (dateRange === 'custom') {
        if (startDate && callDateObj < new Date(startDate)) return false;
        if (endDate && callDateObj > new Date(endDate + 'T23:59:59')) return false;
      }

      // Search Filter
      if (search) {
        const nameMatch = (call.name || '').toLowerCase().includes(search);
        const phoneMatch = (call.phone || '').replace(/\D/g, '').includes(search.replace(/\D/g, ''));
        const leadMatch = (call.leadName || '').toLowerCase().includes(search);
        if (!nameMatch && !phoneMatch && !leadMatch) return false;
      }

      return true;
    });

    // Summary metrics (remains stable and accurate across all tabs)
    const summary = {
      totalCalls: baseFilteredCalls.length,
      incoming: baseFilteredCalls.filter(c => c.direction === 'incoming').length,
      outgoing: baseFilteredCalls.filter(c => c.direction === 'outgoing').length,
      answered: baseFilteredCalls.filter(c => c.billsec > 0).length,
      recorded: baseFilteredCalls.filter(c => c.hasRecord).length
    };

    // 2. Filter by Direction for the displayed table list
    let filteredCalls = baseFilteredCalls.filter(call => {
      if (direction === 'incoming' && call.direction !== 'incoming') return false;
      if (direction === 'outgoing' && call.direction !== 'outgoing') return false;
      if (direction === 'recorded' && !call.hasRecord) return false;
      return true;
    });

    // Pagination slice
    const total = filteredCalls.length;
    const totalPages = Math.ceil(total / limit) || 1;
    const offset = (page - 1) * limit;
    const paginatedData = filteredCalls.slice(offset, offset + limit);

    res.json({
      success: true,
      data: paginatedData,
      pagination: {
        total,
        page,
        limit,
        totalPages
      },
      summary
    });
  } catch (error) {
    console.error('Error fetching call logs:', error);
    res.status(500).json({ success: false, message: 'Qo\'ng\'iroqlar tarixini yuklashda xatolik' });
  }
});

// POST /api/leads/calls - Log a completed call
router.post('/calls', authenticate, async (req, res) => {
  try {
    const companyId = req.user.companyId || 1;
    const { leadId, phone, direction, duration, status, audioUrl, notes } = req.body;

    let parsedLeadId = null;
    if (leadId) {
      if (typeof leadId === 'string') {
        parsedLeadId = parseInt(leadId.replace('Lead #', ''));
      } else {
        parsedLeadId = parseInt(leadId);
      }
    }

    const newCallLog = await prisma.leadCallLog.create({
      data: {
        companyId,
        leadId: parsedLeadId || null,
        operatorId: req.user.id,
        phone: phone || '+998',
        direction: direction || 'outgoing',
        duration: parseInt(duration) || 0,
        status: status || 'Muloqot yakunlandi',
        audioUrl: audioUrl || null,
        notes: notes || null
      }
    });

    res.status(201).json({ success: true, data: newCallLog });
  } catch (error) {
    console.error('Error saving call log:', error);
    res.status(500).json({ success: false, message: 'Qo\'ng\'iroqni saqlashda xatolik' });
  }
});

module.exports = router;
