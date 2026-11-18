// Target sahifasi hisoboti (Excel). Faqat sonlar va reklama nomlari: mijozlarning ismi va telefoni kirmaydi.
import { utils, writeFile } from 'xlsx';

const KIND_LABEL = { dm: 'DM suhbat', lead: 'Lid', click: 'Klik', engagement: 'Faollik', video: 'Video ko‘rish', reach: 'Qamrov' };
const sum = (v) => (v === null || v === undefined ? '—' : v);

function addSheet(wb, name, rows, widths) {
  const ws = utils.aoa_to_sheet(rows);
  ws['!cols'] = widths.map((wch) => ({ wch }));
  utils.book_append_sheet(wb, ws, name);
}

function summaryRows({ label, overview, roi, billing }) {
  const t = overview.totals;
  const r = roi.totals;
  const rows = [
    ['Target hisoboti', label],
    ['Davr', `${overview.range.since} — ${overview.range.until}`],
    ['Hisob', overview.account.name || ''],
    ['Hisob holati', overview.account.statusText],
    ['Karta', billing.paymentMethod || '—'],
    [],
    ['PUL ($)'],
    ['Reklama sarfi', t.spend],
    ['Davrda kartadan yechilgan', billing.totalUsd],
    ['Hozirgi to‘lanmagan qarz', billing.balanceDue],
    [],
    ['META NATIJALARI'],
    ['Forma lidlari', t.lead.results],
    ['Bitta lid narxi ($)', sum(t.lead.cost)],
    ['Direct suhbatlar', t.dm.results],
    ['Bitta suhbat narxi ($)', sum(t.dm.cost)],
    ['Qamrov', t.reach],
    ['Ko‘rsatuvlar', t.impressions],
    ['Kliklar', t.clicks],
    ['CTR (%)', t.ctr],
    ['CPC ($)', t.cpc],
    ['CPM ($)', t.cpm],
    ['Chastota', t.frequency],
    [],
    ['BIZNES NATIJASI (CRM VA MEHMONLAR BAZASI)'],
    ['Reklamadan kelgan odamlar', r.people],
    ['Mehmon bo‘lganlar', r.bookedPeople],
    ['Mehmonga aylanish (%)', r.bookedPercent],
    ['Mehmonlar to‘lagan summa (so‘m)', r.paidUzs],
    ['Dollar kursi (so‘m)', roi.rate],
    ['ROMI (%)', r.paidUzs > 0 && r.romi !== null ? Math.round(r.romi * 100) : 'To‘lov topilmagan'],
    ['Bitta mehmon narxi ($)', sum(r.costPerBookedUsd)],
    ['Operator "bron/sotildi" belgilagan lidlar', r.operatorBooked],
  ];
  if (r.unattributedLeads > 0) rows.push(['Sanalmagan Instagram DM lidlari', r.unattributedLeads]);
  rows.push([], ['Izoh', 'To‘lov — mehmon to‘lagan summa, sof foyda emas. Faqat telefon raqami mos kelgan odamlar sanaladi, shuning uchun haqiqiy natija yuqoriroq bo‘lishi mumkin.']);
  return rows;
}

function campaignRows(overview, statusLabel) {
  const metrics = (n) => [n.spend, n.kind && n.kind !== 'reach' ? n.results : '', n.kind ? KIND_LABEL[n.kind] || n.kind : '', sum(n.costPerResult), n.impressions, n.reach, n.clicks, n.ctr, n.frequency];
  const rows = [['Daraja', 'Kampaniya', 'To‘plam', 'Reklama', 'Holat', 'Kunlik byudjet ($)', 'Sarf ($)', 'Natija', 'Natija turi', 'Natija narxi ($)', 'Ko‘rsatuvlar', 'Qamrov', 'Kliklar', 'CTR (%)', 'Chastota']];
  for (const c of overview.campaigns) {
    rows.push(['Kampaniya', c.name, '', '', statusLabel(c.status), c.dailyBudget || '', ...metrics(c)]);
    for (const s of c.adsets) {
      rows.push(['To‘plam', c.name, s.name, '', statusLabel(s.status), s.dailyBudget || '', ...metrics(s)]);
      for (const a of s.ads) rows.push(['Reklama', c.name, s.name, a.name, statusLabel(a.status), '', ...metrics(a)]);
    }
  }
  return rows;
}

export function buildAdsReport({ label, overview, roi, billing, statusLabel }) {
  const wb = utils.book_new();
  addSheet(wb, 'Umumiy', summaryRows({ label, overview, roi, billing }), [44, 34]);
  addSheet(wb, 'Kunlik', [['Sana', 'Sarf ($)', 'DM suhbat', 'Lid'], ...overview.daily.map((d) => [d.date, d.spend, d.dm, d.lead])], [14, 10, 10, 8]);
  addSheet(wb, 'Kampaniyalar', campaignRows(overview, statusLabel), [11, 36, 36, 36, 18, 12, 10, 8, 13, 12, 12, 10, 9, 8, 9]);
  addSheet(wb, 'Karta to‘lovlari', [['Sana va vaqt (Toshkent)', 'Summa ($)'], ...billing.charges.map((c) => [c.time, c.amountUsd]), [], ['Jami', billing.totalUsd]], [24, 12]);
  return wb;
}

export const adsReportFileName = (label, range) => `Target_${label.replace(/\s+/g, '_')}_${range.since}_${range.until}.xlsx`;

export function downloadAdsReport(report) {
  writeFile(buildAdsReport(report), adsReportFileName(report.label, report.overview.range));
}
