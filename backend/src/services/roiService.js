// Reklama ROI (ROMI): tanlangan reklama hisobiga ketgan pul va shu hisob reklamalaridan kelgan haqiqiy mehmon to'lovlari.
// Haqiqiy daromad: reklama lidining telefoni bo'yicha mehmon topiladi va lid kelgandan keyingi bronlarning TO'LANGAN summasi olinadi.
const { PrismaClient } = require('@prisma/client');
const ads = require('./adsService');

const prisma = new PrismaClient();
const SOLD_STAGES = ['booked', 'sold', 'repeat_sale'];

const norm = (p) => String(p || '').replace(/\D/g, '').slice(-9);
const round2 = (x) => Math.round(x * 100) / 100;
const defaultRate = () => parseFloat(process.env.USD_UZS_RATE || '12700');

async function getRoi({ days, rate, companyId = 1, account } = {}) {
  const overview = await ads.getOverview({ days, account });
  const range = overview.range;
  const usdRate = parseFloat(rate) > 1000 ? parseFloat(rate) : defaultRate();
  const start = new Date(`${range.since}T00:00:00+05:00`);

  // Reklama ID -> reklama nomi, to'plam va kampaniya (Meta daraxtidan)
  const adIndex = new Map();
  for (const c of overview.campaigns) for (const s of c.adsets) for (const a of s.ads) adIndex.set(a.id, { campaign: c, adset: s, ad: a });

  // Faqat shu hisob reklamalaridan kelgan lidlar: boshqa lidlar shu hisob sarfi bilan solishtirilmaydi.
  // Eski hisob: reklama ID si yozila boshlashidan oldingi forma lidlarida ID yo'q, ular faqat eski hisobdan kelgan bo'lishi mumkin
  const isOld = account === 'old';
  const leads = await prisma.lead.findMany({
    where: { companyId, createdAt: { gte: start }, ...(isOld ? { OR: [{ adId: { not: null } }, { source: { contains: 'Meta Direct', mode: 'insensitive' } }] } : { adId: { not: null } }) },
    select: { id: true, phone: true, source: true, stage: true, revenue: true, createdAt: true, adId: true },
    orderBy: { createdAt: 'asc' },
  });
  const adLeads = leads.filter(l => adIndex.has(l.adId) || (isOld && !l.adId));

  // Bir odam bir marta: eng birinchi lidi bo'yicha
  const people = new Map();
  for (const l of adLeads) {
    const key = norm(l.phone);
    if (key.length < 9) continue;
    if (!people.has(key)) people.set(key, { first: l, adId: l.adId || null, leads: 0 });
    const p = people.get(key);
    p.leads += 1;
    if (!p.adId && l.adId) p.adId = l.adId;
  }

  // Telefon -> mehmon -> lid kelgandan keyingi bronlar
  const guests = await prisma.guest.findMany({ where: { companyId, phone: { not: null } }, select: { id: true, phone: true } });
  const guestsByPhone = new Map();
  for (const g of guests) {
    const k = norm(g.phone);
    if (k.length === 9) (guestsByPhone.get(k) || guestsByPhone.set(k, []).get(k)).push(g.id);
  }
  const matchedGuestIds = [...new Set([...people.keys()].flatMap(k => guestsByPhone.get(k) || []))];
  const bookings = matchedGuestIds.length
    ? await prisma.booking.findMany({ where: { companyId, primaryGuestId: { in: matchedGuestIds }, status: { not: 'cancelled' } }, select: { primaryGuestId: true, paidAmount: true, createdAt: true } })
    : [];
  const byGuest = new Map();
  for (const b of bookings) (byGuest.get(b.primaryGuestId) || byGuest.set(b.primaryGuestId, []).get(b.primaryGuestId)).push(b);

  let bookedPeople = 0;
  let paid = 0;
  for (const [key, p] of people) {
    const after = (guestsByPhone.get(key) || []).flatMap(g => byGuest.get(g) || []).filter(b => b.createdAt >= p.first.createdAt);
    p.paid = after.reduce((s, b) => s + (b.paidAmount || 0), 0);
    p.booked = after.length > 0;
    if (p.booked) { bookedPeople += 1; paid += p.paid; }
  }

  const byCampaign = new Map();
  for (const [, p] of people) {
    const hit = p.adId ? adIndex.get(p.adId) : null;
    if (!hit) continue;
    const row = byCampaign.get(hit.campaign.id) || { id: hit.campaign.id, name: hit.campaign.name, spendUsd: hit.campaign.spend || 0, people: 0, booked: 0, paid: 0 };
    row.people += 1;
    if (p.booked) { row.booked += 1; row.paid += p.paid; }
    byCampaign.set(hit.campaign.id, row);
  }
  const campaigns = [...byCampaign.values()].map(r => {
    const spendUzs = r.spendUsd * usdRate;
    return { ...r, spendUzs: Math.round(spendUzs), romi: spendUzs > 0 ? round2((r.paid - spendUzs) / spendUzs) : null, costPerPerson: r.people ? round2(r.spendUsd / r.people) : null };
  }).sort((a, b) => b.paid - a.paid);

  // Mehmonlar telefoni qanchalik to'liq (natija ishonchliligi uchun)
  const periodBookings = await prisma.booking.findMany({ where: { companyId, createdAt: { gte: start }, status: { not: 'cancelled' } }, select: { primaryGuestId: true } });
  const periodGuestIds = [...new Set(periodBookings.map(b => b.primaryGuestId))];
  const periodGuests = periodGuestIds.length ? await prisma.guest.findMany({ where: { id: { in: periodGuestIds } }, select: { phone: true } }) : [];
  const phoneCoverage = periodGuests.length ? Math.round((periodGuests.filter(g => norm(g.phone).length === 9).length / periodGuests.length) * 100) : null;

  // Eski hisob: Instagram DM lidlari reklamadan kelganmi yoki yo'qmi noma'lum, natijaga kirmaydi
  const unattributedLeads = isOld
    ? await prisma.lead.count({ where: { companyId, createdAt: { gte: start }, adId: null, source: { contains: 'Instagram AI', mode: 'insensitive' } } })
    : 0;

  const spendUsd = round2(overview.totals.spend);
  const spendUzs = Math.round(spendUsd * usdRate);
  const operatorBooked = adLeads.filter(l => SOLD_STAGES.includes(l.stage));
  return {
    range,
    rate: usdRate,
    account: { healthy: overview.account.healthy, statusText: overview.account.statusText },
    totals: {
      spendUsd,
      spendUzs,
      // Qamrov va Sayt reklamalari odamni Direct'ga olib kelmaydi: ularning sarfi ROMI ichida, natijasi esa yo'q
      spendNoLeadsUsd: round2(overview.campaigns.flatMap(c => c.adsets).filter(s => !['dm', 'lead'].includes(s.kind)).reduce((sum, s) => sum + s.spend, 0)),
      leads: adLeads.length,
      unattributedLeads,
      people: people.size,
      costPerPersonUsd: spendUsd > 0 && people.size ? round2(spendUsd / people.size) : null,
      bookedPeople,
      bookedPercent: people.size ? Math.round((bookedPeople / people.size) * 100) : 0,
      costPerBookedUsd: spendUsd > 0 && bookedPeople ? round2(spendUsd / bookedPeople) : null,
      paidUzs: Math.round(paid),
      romi: spendUzs > 0 ? round2((paid - spendUzs) / spendUzs) : null,
      operatorBooked: operatorBooked.length,
      operatorRevenueUzs: Math.round(operatorBooked.reduce((s, l) => s + (l.revenue || 0), 0)),
    },
    campaigns,
    phoneCoverage,
    fetchedAt: new Date().toISOString(),
  };
}

module.exports = { getRoi };
