import { useState, useEffect, useMemo } from 'react';
import toast from 'react-hot-toast';
import { format } from 'date-fns';
import api from '../../lib/api';
import { CalendarClock, PlusCircle, AlertTriangle, Loader2, Search, Pencil, Wallet, HelpCircle } from 'lucide-react';
import ReserveModal from '../../components/admin/ReserveModal';
import { EditReservationModal, DepositModal, CancelReservationModal, ArrivalModal } from '../../components/admin/ReservationModals';

const FILTERS = [
  { id: 'all', label: 'Hammasi' },
  { id: 'today', label: 'Bugun' },
  { id: 'upcoming', label: 'Kelgusi' },
  { id: 'late', label: 'Kechikkan' },
  { id: 'tbd', label: 'Sana aniq emas' },
];

const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };

// Bron holati: sana aniq emas / bugun / kechikkan (kelish kuni o'tib ketgan) / kutilmoqda
const kindOf = (r) => {
  if (r.checkInTbd) return 'tbd';
  const t = new Date(r.checkIn).getTime();
  const today = startOfToday();
  if (t < today) return 'late';
  if (t < today + 86400000) return 'today';
  return 'upcoming';
};

const BADGES = {
  tbd: { text: 'Sana aniq emas', cls: 'bg-purple-500/20 text-purple-500 border-purple-500/30', icon: HelpCircle },
  today: { text: 'Bugun keladi', cls: 'bg-orange-500/20 text-orange-500 border-orange-500/30', icon: AlertTriangle },
  late: { text: 'Kechikdi', cls: 'bg-red-500/20 text-red-500 border-red-500/30', icon: AlertTriangle },
  upcoming: { text: 'Kutilmoqda', cls: 'bg-blue-500/20 text-blue-500 border-blue-500/30', icon: null },
};

export default function ReservationsPage() {
  const [reservations, setReservations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showReserveModal, setShowReserveModal] = useState(false);
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [modal, setModal] = useState(null); // { type: 'edit'|'deposit'|'cancel'|'arrival', r }

  useEffect(() => {
    fetchReservations();
  }, []);

  const fetchReservations = async () => {
    try {
      const res = await api.get('/bookings', { params: { status: 'reserved' } });
      setReservations(res.data.data);
    } catch {
      toast.error("Bronlarni yuklashda xato");
    } finally {
      setLoading(false);
    }
  };

  const counts = useMemo(() => {
    const c = { all: reservations.length, today: 0, upcoming: 0, late: 0, tbd: 0 };
    reservations.forEach((r) => { c[kindOf(r)]++; });
    return c;
  }, [reservations]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    return reservations
      .filter((r) => filter === 'all' || kindOf(r) === filter)
      .filter((r) => {
        if (!q) return true;
        const name = `${r.primaryGuest?.firstName || ''} ${r.primaryGuest?.lastName || ''}`.toLowerCase();
        return name.includes(q)
          || String(r.room?.roomNumber || '').toLowerCase() === q
          || (digits.length >= 3 && (r.primaryGuest?.phone || '').replace(/\D/g, '').includes(digits))
          || (r.primaryGuest?.passportNumber || '').toLowerCase().includes(q);
      })
      .sort((a, b) => (a.checkInTbd - b.checkInTbd) || (new Date(a.checkIn) - new Date(b.checkIn)));
  }, [reservations, filter, query]);

  const closeModal = () => setModal(null);
  const done = () => { setModal(null); fetchReservations(); };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 bg-orange-500/20 rounded-xl flex items-center justify-center text-orange-400">
            <CalendarClock size={24} />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Oldindan Bron qilinganlar</h1>
            <p className="text-slate-600">Kutilayotgan mehmonlar va zakladlar ro'yxati</p>
          </div>
        </div>

        <button onClick={() => setShowReserveModal(true)} className="btn-primary flex items-center gap-2">
          <PlusCircle size={20} /> Yangi Bron Qilish
        </button>
      </div>

      <div className="card space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {FILTERS.map((f) => (
            <button key={f.id} onClick={() => setFilter(f.id)}
              className={`px-3 py-1.5 rounded-full text-sm font-medium border transition-all ${filter === f.id ? 'bg-primary-500 text-white border-primary-500' : 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'}`}>
              {f.label} <span className="opacity-70">{counts[f.id]}</span>
            </button>
          ))}
          <div className="relative ml-auto w-full sm:w-64">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className="input-field pl-9" placeholder="Ism, telefon, xona..." value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
        </div>

        {loading ? (
          <div className="py-10 text-center text-slate-600"><Loader2 className="w-6 h-6 animate-spin mx-auto text-slate-500" /></div>
        ) : visible.length === 0 ? (
          <div className="py-10 text-center flex flex-col items-center">
            <CalendarClock size={48} className="text-slate-700 mb-4" />
            <p className="text-slate-600">{reservations.length === 0 ? "Hozircha oldindan bron qilingan xonalar yo'q." : "Bu filtr bo'yicha bron topilmadi."}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="table-th">Mehmon</th>
                  <th className="table-th text-center">Xona</th>
                  <th className="table-th">Kelish / Ketish</th>
                  <th className="table-th text-right">Kelishilgan narx</th>
                  <th className="table-th text-right">Zaklad</th>
                  <th className="table-th text-center">Holat</th>
                  <th className="table-th"></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => {
                  const kind = kindOf(r);
                  const badge = BADGES[kind];
                  const BadgeIcon = badge.icon;
                  return (
                    <tr key={r.id} className="table-row">
                      <td className="table-td">
                        <p className="font-semibold text-slate-900">{r.primaryGuest?.firstName} {r.primaryGuest?.lastName}</p>
                        <p className="text-xs text-slate-600">{r.primaryGuest?.phone}</p>
                        {r.notes && <p className="text-xs text-slate-500 italic mt-0.5 max-w-[220px] break-words">{r.notes}</p>}
                      </td>
                      <td className="table-td text-center">
                        <span className="px-3 py-1 bg-slate-100 rounded-lg text-slate-900 font-bold border border-slate-300">
                          {r.room?.roomNumber}
                        </span>
                      </td>
                      <td className="table-td text-sm text-slate-800">
                        <div className="flex flex-col">
                          <span className={kind === 'today' ? 'text-orange-500 font-bold' : kind === 'late' ? 'text-red-500 font-bold' : ''}>
                            K: {format(new Date(r.checkIn), 'dd.MM.yyyy')}{r.checkInTbd && ' (taxminiy)'}
                          </span>
                          <span>Ch: {format(new Date(r.checkOutExpected), 'dd.MM.yyyy')}</span>
                        </div>
                      </td>
                      <td className="table-td text-right font-medium text-slate-800">
                        {r.totalPrice.toLocaleString()} <span className="text-xs text-slate-600">so'm</span>
                      </td>
                      <td className="table-td text-right font-medium text-emerald-500">
                        {r.paidAmount.toLocaleString()} <span className="text-xs text-slate-600">so'm</span>
                      </td>
                      <td className="table-td text-center">
                        <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border ${badge.cls}`}>
                          {BadgeIcon && <BadgeIcon size={12} />} {badge.text}
                        </span>
                      </td>
                      <td className="table-td text-right">
                        <div className="flex items-center justify-end gap-2 flex-wrap">
                          <button onClick={() => setModal({ type: 'arrival', r })} className="btn-primary px-3 py-1.5 text-xs bg-emerald-500 hover:bg-emerald-600 shadow-none">
                            Xonaga kiritish
                          </button>
                          <button onClick={() => setModal({ type: 'edit', r })} title="Tahrirlash" className="btn-secondary px-2.5 py-1.5 text-xs flex items-center gap-1">
                            <Pencil size={13} /> Tahrirlash
                          </button>
                          <button onClick={() => setModal({ type: 'deposit', r })} title="Zaklad qo'shish" className="btn-secondary px-2.5 py-1.5 text-xs flex items-center gap-1">
                            <Wallet size={13} /> Zaklad
                          </button>
                          <button onClick={() => setModal({ type: 'cancel', r })} className="btn-secondary px-3 py-1.5 text-xs text-red-400 hover:text-white hover:bg-red-500/20">
                            Bekor qilish
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modal?.type === 'edit' && <EditReservationModal reservation={modal.r} onClose={closeModal} onSuccess={done} />}
      {modal?.type === 'deposit' && <DepositModal reservation={modal.r} onClose={closeModal} onSuccess={done} />}
      {modal?.type === 'cancel' && <CancelReservationModal reservation={modal.r} onClose={closeModal} onSuccess={done} />}
      {modal?.type === 'arrival' && <ArrivalModal reservation={modal.r} onClose={closeModal} onSuccess={done} />}

      {showReserveModal && (
        <ReserveModal
          onClose={() => setShowReserveModal(false)}
          onSuccess={() => { setShowReserveModal(false); fetchReservations(); }}
        />
      )}
    </div>
  );
}
