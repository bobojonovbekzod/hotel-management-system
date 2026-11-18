import { useState, useEffect, useCallback } from 'react';
import api from '../../lib/api';
import { Loader2, Info, AlertTriangle } from 'lucide-react';

const int = (n) => (n === null || n === undefined ? '—' : new Intl.NumberFormat('ru-RU').format(Math.round(n)));
const money = (n) => (n === null || n === undefined ? '—' : `$${Number(n).toFixed(2)}`);
const readRate = () => { try { return localStorage.getItem('roi_usd_rate') || ''; } catch (e) { return ''; } };

// "Reklama o'zini oqladimi?": reklamaga ketgan pul va undan kelgan mehmonlarning haqiqiy to'lovlari
export default function MarketingRoi({ days, account = 'new' }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [rate, setRate] = useState(readRate());

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get(`/marketing/ads/roi?days=${days}&account=${account}${rate ? `&rate=${encodeURIComponent(rate)}` : ''}`);
      setData(res.data.data);
    } catch (e) {
      setError(e.response?.data?.message || 'Hisobni olib bo‘lmadi');
    } finally { setLoading(false); }
  }, [days, rate, account]);

  useEffect(() => { load(); }, [load]);

  const saveRate = (v) => {
    setRate(v);
    try { localStorage.setItem('roi_usd_rate', v); } catch (e) { /* kerak emas */ }
  };

  const t = data?.totals;
  const good = t && t.romi !== null && t.romi >= 0;
  const pct = (x) => `${x > 0 ? '+' : ''}${Math.round(x * 100)}%`;

  return (
    <div className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Reklama o‘zini oqladimi?</h3>
          <p className="text-[11px] text-slate-500">Reklamadan kelgan odamlarning telefoni bo‘yicha mehmon bazasidan topilib, ularning haqiqiy to‘lovlari sanaladi.</p>
        </div>
        <label className="text-[11px] text-slate-600 flex items-center gap-1.5">
          1$ =
          <input className="input-field !h-8 !py-0 w-24 text-xs" inputMode="numeric" placeholder={data ? String(data.rate) : '12700'} value={rate} onChange={(e) => saveRate(e.target.value.replace(/\D/g, ''))} />
          so‘m
        </label>
      </div>

      {error && <div className="rounded-lg bg-rose-50 border border-rose-200 p-2.5 text-xs text-rose-700">{error}</div>}
      {loading && !data && <div className="flex justify-center py-6"><Loader2 className="w-6 h-6 animate-spin text-slate-400" /></div>}

      {t && (
        <>
          <div className={`rounded-xl p-3 border ${t.paidUzs === 0 ? 'bg-slate-50 border-slate-200' : good ? 'bg-emerald-50 border-emerald-200' : 'bg-amber-50 border-amber-200'}`}>
            <div className="text-sm text-slate-800">
              <b>{money(t.spendUsd)}</b> (≈ {int(t.spendUzs)} so‘m) sarflandi → <b>{t.people}</b> odam yozdi → <b>{t.bookedPeople}</b> tasi mehmon bo‘ldi ({t.bookedPercent}%) → <b>{int(t.paidUzs)} so‘m</b> to‘landi.
            </div>
            <div className="text-xs text-slate-600 mt-1">
              {t.romi !== null && t.paidUzs > 0 && <>ROMI: <b className={good ? 'text-emerald-700' : 'text-amber-700'}>{pct(t.romi)}</b> (to‘lovlar va reklama xarajati farqi). </>}
              {t.costPerBookedUsd !== null && <>Bitta mehmon reklamaga <b>kamida {money(t.costPerBookedUsd)}</b> tushdi.</>}
            </div>
          </div>

          {t.unattributedLeads > 0 && (
            <div className="flex gap-2 rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-[11px] text-amber-900">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <div>Yana <b>{int(t.unattributedLeads)} ta</b> Instagram DM lidi sanalmadi: ular reklamadan kelganmi, noma’lum. Shuning uchun bu hisob natijasi haqiqiydan <b>pastroq</b> chiqishi mumkin.</div>
            </div>
          )}

          {t.spendNoLeadsUsd > 0 && (
            <div className="flex gap-2 rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-[11px] text-amber-900">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <div>Sarfning <b>{money(t.spendNoLeadsUsd)}</b> qismi Direct yoki forma lidi keltirmaydigan reklamalarga (masalan, Qamrov va Sayt) ketgan. Ulardan kelgan mehmonlar bu yerda sanalmaydi, shuning uchun ROMI haqiqiydan <b>pastroq</b> chiqishi mumkin.</div>
            </div>
          )}

          {t.spendUsd === 0 && t.people > 0 && (
            <div className="flex gap-2 rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-[11px] text-amber-900">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <div>Bu davrda reklamaga pul sarflanmagan. Bu odamlar avvalroq ko‘rilgan reklamadan yoki reklamasiz yozgan, ya’ni natija <b>bepul reklama degani emas</b>.</div>
            </div>
          )}

          <div className="flex gap-2 rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-[11px] text-slate-600">
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <div>
              To‘lov — mehmon to‘lagan summa, sof foyda emas (xarajatlar chiqarilmagan). Faqat telefon raqami mos kelgan odamlar sanaladi,
              shuning uchun haqiqiy natija bundan <b>yuqoriroq</b> bo‘lishi mumkin{data.phoneCoverage !== null && <>: so‘nggi bronlarning {data.phoneCoverage}% ida telefon yozilgan</>}.
              {t.operatorBooked > 0 && <> Operatorlar “bron/sotildi” deb belgilagan lidlar: {t.operatorBooked} ta ({int(t.operatorRevenueUzs)} so‘m kiritilgan).</>}
            </div>
          </div>

          {data.campaigns.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr className="text-left text-slate-500"><th className="py-1.5 pr-2 font-medium">Kampaniya</th><th className="px-2 font-medium">Sarf</th><th className="px-2 font-medium">Odam</th><th className="px-2 font-medium">Mehmon</th><th className="px-2 font-medium">To‘lov</th><th className="px-2 font-medium">ROMI</th></tr></thead>
                <tbody>
                  {data.campaigns.map((c) => (
                    <tr key={c.id} className="border-t border-slate-100">
                      <td className="py-1.5 pr-2 text-slate-800 max-w-[240px] truncate" title={c.name}>{c.name}</td>
                      <td className="px-2 whitespace-nowrap">{money(c.spendUsd)}</td>
                      <td className="px-2">{c.people}</td>
                      <td className="px-2">{c.booked}</td>
                      <td className="px-2 whitespace-nowrap">{int(c.paid)} so‘m</td>
                      <td className={`px-2 whitespace-nowrap font-semibold ${c.romi >= 0 ? 'text-emerald-700' : 'text-amber-700'}`}>{c.romi === null ? '—' : `${c.romi > 0 ? '+' : ''}${Math.round(c.romi * 100)}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="flex gap-2 rounded-lg bg-sky-50 border border-sky-200 p-2.5 text-[11px] text-sky-900">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <div>{t.people > 0 ? 'Bu lidlarda reklama ID si yo‘q, shuning uchun kampaniyalar bo‘yicha ajratib bo‘lmaydi.' : 'Bu davrda hali reklamalardan lid kelmagan. Lid kelgach, qaysi kampaniya qancha mehmon keltirgani shu yerda ko‘rinadi.'}</div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
