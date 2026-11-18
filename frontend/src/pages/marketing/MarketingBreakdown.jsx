import { Loader2 } from 'lucide-react';

const money = (n) => (n === null || n === undefined ? '—' : `$${Number(n).toFixed(2)}`);
const int = (n) => new Intl.NumberFormat('ru-RU').format(Math.round(n || 0));
const pct = (n) => `${n >= 10 || n === 0 ? Math.round(n) : n.toFixed(1)}%`;

const TABS = [['age_gender', 'Yosh va jins'], ['region', 'Hudud'], ['placement', 'Joylashuv']];
const MIN_SPEND = 0.5; // bundan kam sarflangan qatorlar "Boshqa" ga yig'iladi
const MIN_RESULTS_FOR_BEST = 20; // "eng arzon" xulosasi uchun kamida shuncha natija kerak (kichik namuna aldamasin)

const REGIONS = {
  'Tashkent Region': 'Toshkent', 'Samarqand Region': 'Samarqand', 'Bukhara Region': 'Buxoro', 'Navoiy Region': 'Navoiy',
  'Sirdaryo Region': 'Sirdaryo', 'Qashqadaryo Region': 'Qashqadaryo', 'Xorazm Region': 'Xorazm', Karakalpakstan: 'Qoraqalpog‘iston',
  'Andijan Region': 'Andijon', 'Jizzakh Region': 'Jizzax', 'Fergana Region': 'Farg‘ona', 'Namangan Region': 'Namangan',
  'Surxondaryo Region': 'Surxondaryo', 'South Kazakhstan Region': 'Janubiy Qozog‘iston', Unknown: 'Noma‘lum',
};
const BRANCH_REGIONS = new Set(['Toshkent', 'Samarqand', 'Buxoro']); // filiallar shu hududlarda
const PLATFORMS = { instagram: 'Instagram', facebook: 'Facebook', audience_network: 'Hamkor ilovalar', messenger: 'Messenger' };
const POSITIONS = {
  instagram_reels: 'Reels', facebook_reels: 'Reels', facebook_reels_overlay: 'Reels (qo‘shimcha)', feed: 'Lenta', instagram_stories: 'Stories',
  facebook_stories: 'Stories', story: 'Stories', instagram_search: 'Qidiruv', search: 'Qidiruv', instagram_explore: 'Explore',
  instagram_explore_grid_home: 'Explore', facebook_profile_feed: 'Profil lentasi', marketplace: 'Marketplace', video_feeds: 'Video lenta', right_hand_column: 'O‘ng ustun',
};
const AGE_ORDER = ['18-24', '25-34', '35-44', '45-54', '55-64', '65+'];

const sum = (rows, f) => rows.reduce((s, r) => s + f(r), 0);
const regionName = (r) => REGIONS[r] || String(r || '').replace(/ Region$/, '');
const positionName = (p) => POSITIONS[p] || String(p || '').replace(/_/g, ' ');

// Qimmat/arzon belgisi: o'rtacha narxga nisbatan
function costTone(cost, avg) {
  if (cost === null || cost === undefined || !avg) return 'bg-slate-100 text-slate-500';
  if (cost <= avg * 0.85) return 'bg-emerald-50 text-emerald-700';
  if (cost >= avg * 1.3) return 'bg-rose-50 text-rose-700';
  return 'bg-slate-100 text-slate-700';
}

function BarRow({ label, tag, spend, share, results, cost, ctr, avg, indent, hideCtr }) {
  return (
    <div className={`py-2 border-t border-slate-100 first:border-t-0 ${indent ? 'pl-4' : ''}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex items-center gap-2">
          <span className={`text-sm truncate ${indent ? 'text-slate-600' : 'font-medium text-slate-800'}`}>{label}</span>
          {tag && <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200 whitespace-nowrap">{tag}</span>}
        </div>
        <div className="flex items-center gap-3 text-xs shrink-0">
          {ctr > 0 && !hideCtr && <span className="text-slate-500 hidden sm:inline" title="Bosish foizi (CTR)">CTR {ctr}%</span>}
          <span className="text-slate-700 w-14 text-right" title="Natija: DM suhbat + lid">{int(results)} ta</span>
          <span className={`px-1.5 py-0.5 rounded font-semibold w-14 text-center ${costTone(cost, avg)}`} title="Bitta natija narxi">{money(cost)}</span>
        </div>
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden"><div className={`h-full rounded-full ${indent ? 'bg-sky-300' : 'bg-sky-500'}`} style={{ width: `${Math.max(1, Math.min(100, share))}%` }} /></div>
        <span className="text-[11px] text-slate-500 w-24 text-right">{money(spend)} · {pct(share)}</span>
      </div>
    </div>
  );
}

// Kichik qatorlarni "Boshqa" ga yig'adi
function withOther(items, totalSpend) {
  const main = items.filter(i => i.spend >= MIN_SPEND);
  const rest = items.filter(i => i.spend < MIN_SPEND && (i.spend > 0 || i.results > 0));
  if (rest.length) {
    const spend = sum(rest, r => r.spend);
    const results = sum(rest, r => r.results);
    main.push({ id: 'other', label: `Boshqa (${rest.length} ta)`, spend, results, cost: results > 0 ? spend / results : null, ctr: 0, share: (spend / totalSpend) * 100, hideCtr: true });
  }
  return main;
}

function insightLine(items, minResults = MIN_RESULTS_FOR_BEST) {
  if (items.length === 0) return null;
  const top = [...items].sort((a, b) => b.spend - a.spend)[0];
  const cheap = [...items].filter(i => i.results >= minResults && i.cost).sort((a, b) => a.cost - b.cost)[0];
  return (
    <div className="flex flex-wrap gap-2 mb-3 text-xs">
      <span className="px-2.5 py-1 rounded-full bg-sky-50 text-sky-800 border border-sky-200">Eng ko‘p sarf: <b>{top.label}</b> ({pct(top.share)})</span>
      {cheap && <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">Eng arzon natija: <b>{cheap.label}</b> ({money(cheap.cost)})</span>}
    </div>
  );
}

function prepare(rows, labelOf, extra = {}) {
  const live = rows.filter(r => r.spend > 0 || r.results > 0);
  const totalSpend = sum(live, r => r.spend) || 1;
  const totalResults = sum(live, r => r.results);
  const avg = totalResults > 0 ? totalSpend / totalResults : null;
  const items = live.map(r => ({ id: r.label, label: labelOf(r), spend: r.spend, results: r.results, cost: r.costPerResult, ctr: r.ctr, share: (r.spend / totalSpend) * 100, ...extra, raw: r }));
  return { items, totalSpend, totalResults, avg };
}

function AgeGender({ rows }) {
  const known = rows.filter(r => AGE_ORDER.includes(r.age));
  const live = rows.filter(r => r.spend > 0 || r.results > 0);
  const totalSpend = sum(live, r => r.spend) || 1;
  const totalResults = sum(live, r => r.results);
  const avg = totalResults > 0 ? totalSpend / totalResults : null;
  const by = (gender) => live.filter(r => r.gender === gender);
  const men = sum(by('male'), r => r.spend);
  const women = sum(by('female'), r => r.spend);
  const other = totalSpend - men - women;

  const ages = AGE_ORDER.map(age => {
    const m = known.filter(r => r.age === age && r.gender === 'male');
    const f = known.filter(r => r.age === age && r.gender === 'female');
    const all = known.filter(r => r.age === age);
    const cell = (arr) => ({ spend: sum(arr, r => r.spend), results: sum(arr, r => r.results) });
    const mc = cell(m); const fc = cell(f); const ac = cell(all);
    return { age, m: mc, f: fc, spend: ac.spend, results: ac.results, share: (ac.spend / totalSpend) * 100 };
  }).filter(a => a.spend > 0);

  const cells = ages.flatMap(a => [{ label: `${a.age} yosh erkak`, ...a.m }, { label: `${a.age} yosh ayol`, ...a.f }])
    .map(c => ({ ...c, cost: c.results ? c.spend / c.results : null, share: (c.spend / totalSpend) * 100 }));
  const costOf = (c) => (c.results > 0 ? money(c.spend / c.results) : '—');
  const tone = (c) => costTone(c.results > 0 ? c.spend / c.results : null, avg);

  return (
    <div>
      {insightLine(cells)}
      <div className="mb-4">
        <div className="text-xs text-slate-500 mb-1.5">Jins bo‘yicha sarf</div>
        <div className="flex h-3 rounded-full overflow-hidden bg-slate-100">
          <div className="bg-sky-500" style={{ width: `${(men / totalSpend) * 100}%` }} title={`Erkak ${money(men)}`} />
          <div className="bg-pink-400" style={{ width: `${(women / totalSpend) * 100}%` }} title={`Ayol ${money(women)}`} />
          <div className="bg-slate-300" style={{ width: `${(other / totalSpend) * 100}%` }} title={`Noma'lum ${money(other)}`} />
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1.5 text-xs text-slate-600">
          <span><i className="inline-block w-2 h-2 rounded-full bg-sky-500 mr-1" />Erkak {pct((men / totalSpend) * 100)} ({money(men)})</span>
          <span><i className="inline-block w-2 h-2 rounded-full bg-pink-400 mr-1" />Ayol {pct((women / totalSpend) * 100)} ({money(women)})</span>
          {other / totalSpend > 0.005 && <span><i className="inline-block w-2 h-2 rounded-full bg-slate-300 mr-1" />Noma‘lum {pct((other / totalSpend) * 100)}</span>}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-[11px] text-slate-500">
            <tr><th className="py-1.5 pr-2">Yosh</th><th className="px-2">Ulush</th><th className="px-2 text-center" title="Erkaklar: bitta natija narxi">Erkak</th><th className="px-2 text-center" title="Ayollar: bitta natija narxi">Ayol</th></tr>
          </thead>
          <tbody>
            {ages.map(a => (
              <tr key={a.age} className="border-t border-slate-100">
                <td className="py-2 pr-2 font-medium text-slate-800 whitespace-nowrap">{a.age}</td>
                <td className="px-2 sm:min-w-[140px]">
                  <div className="flex items-center gap-2">
                    <div className="flex-1 min-w-[28px] h-2 bg-slate-100 rounded-full overflow-hidden"><div className="h-full bg-sky-500 rounded-full" style={{ width: `${Math.max(1, a.share)}%` }} /></div>
                    <span className="text-[11px] text-slate-500 text-right sm:w-20"><span className="hidden sm:inline">{money(a.spend)} · </span>{pct(a.share)}</span>
                  </div>
                </td>
                <td className="px-2 text-center"><span className={`px-1.5 py-0.5 rounded text-xs font-semibold ${tone(a.m)}`} title={`${money(a.m.spend)} sarf, ${int(a.m.results)} natija`}>{costOf(a.m)}</span></td>
                <td className="px-2 text-center"><span className={`px-1.5 py-0.5 rounded text-xs font-semibold ${tone(a.f)}`} title={`${money(a.f.spend)} sarf, ${int(a.f.results)} natija`}>{costOf(a.f)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-slate-400 mt-2">Jadvaldagi narx: bitta natija (DM suhbat yoki lid) narxi. Yashil: o‘rtachadan ancha arzon, qizil: ancha qimmat. Jinsi yoki yoshi noma‘lum juda kichik qatorlar kiritilmagan.</p>
    </div>
  );
}

function Regions({ rows }) {
  const { items, totalSpend, avg } = prepare(rows, r => regionName(r.region), {});
  const named = items.map(i => ({ ...i, tag: BRANCH_REGIONS.has(i.label) ? 'filial bor' : null }));
  const shown = withOther(named, totalSpend);
  const branchShare = (sum(named.filter(i => i.tag), i => i.spend) / totalSpend) * 100;
  return (
    <div>
      {insightLine(named)}
      <div className="max-h-[28rem] overflow-y-auto pr-1">
        {shown.map(i => <BarRow key={i.id} {...i} avg={avg} />)}
      </div>
      <p className="text-[11px] text-slate-400 mt-2">Filial bor hududlarga (Toshkent, Samarqand, Buxoro) sarfning <b>{pct(branchShare)}</b> i ketgan. Boshqa hududlardagi odamlar ham safar paytida bron qilishi mumkin, shuning uchun ularning natijasiga qarab qaror qiling.</p>
    </div>
  );
}

function Placements({ rows }) {
  const { items, totalSpend, avg } = prepare(rows, r => positionName(r.position));
  const groups = {};
  for (const i of items) {
    const p = i.raw.platform || 'boshqa';
    (groups[p] ||= []).push(i);
  }
  const list = Object.entries(groups).map(([p, arr]) => {
    const spend = sum(arr, a => a.spend);
    const results = sum(arr, a => a.results);
    return { p, name: PLATFORMS[p] || p, arr, spend, results, cost: results > 0 ? spend / results : null, share: (spend / totalSpend) * 100 };
  }).sort((a, b) => b.spend - a.spend);
  const flat = items.map(i => ({ ...i, label: `${PLATFORMS[i.raw.platform] || i.raw.platform} ${i.label}` }));
  return (
    <div>
      {insightLine(flat)}
      <div className="max-h-[28rem] overflow-y-auto pr-1">
        {list.map(g => (
          <div key={g.p} className="mb-2">
            <BarRow label={g.name} spend={g.spend} share={g.share} results={g.results} cost={g.cost} ctr={0} avg={avg} />
            {withOther(g.arr, totalSpend).map(i => <BarRow key={i.id} {...i} share={i.share} avg={avg} indent />)}
          </div>
        ))}
      </div>
      <p className="text-[11px] text-slate-400 mt-2">Joylashuv: reklama qayerda ko‘rsatilgani (Reels, lenta, Stories va h.k.). Kichik joylashuvlar "Boshqa" ga yig‘ilgan.</p>
    </div>
  );
}

export default function MarketingBreakdown({ kind, rows, onKind }) {
  return (
    <div className="card">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
        <div>
          <h3 className="text-lg font-bold text-slate-900">Kimga va qayerda ko‘rsatilmoqda</h3>
          <p className="text-xs text-slate-500 mt-0.5">Natija = DM suhbat + lid. Sarfning qaysi qismi qayerga ketayotgani va bitta natija narxi.</p>
        </div>
        <div className="flex gap-1 bg-slate-100 rounded-xl p-1">
          {TABS.map(([k, label]) => (
            <button key={k} onClick={() => onKind(k)} className={`px-3 py-1 text-xs font-semibold rounded-lg ${kind === k ? 'bg-white shadow text-slate-900' : 'text-slate-500'}`}>{label}</button>
          ))}
        </div>
      </div>
      <div className="mt-3">
        {!rows ? <div className="py-8 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-slate-400" /></div>
          : rows.filter(r => r.spend > 0).length === 0 ? <div className="py-6 text-center text-sm text-slate-500">Bu davrda ma‘lumot yo‘q</div>
            : kind === 'age_gender' ? <AgeGender rows={rows} />
              : kind === 'region' ? <Regions rows={rows} />
                : <Placements rows={rows} />}
      </div>
    </div>
  );
}
