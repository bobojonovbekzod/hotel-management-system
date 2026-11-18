import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import { format } from 'date-fns';
import { Loader2 } from 'lucide-react';
import ModalPortal from '../common/ModalPortal';
import api from '../../lib/api';
import { formatNumberInput, parseNumberInput } from '../../lib/formatters';

const METHODS = [
  { id: 'cash', label: 'Naqd pul' },
  { id: 'terminal', label: 'Terminal' },
  { id: 'qrcode', label: 'QR Code / Click' },
];

const pad = (n) => String(n).padStart(2, '0');
// ISO -> <input type="datetime-local"> qiymati (brauzer vaqti bilan)
export const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
// <input type="datetime-local"> qiymati -> aniq vaqt (server mintaqasiga bog'liq bo'lmasin)
const toIso = (local) => (local ? new Date(local).toISOString() : '');
const errText = (err) => err.response?.data?.message || 'Xatolik yuz berdi';

function Shell({ title, onClose, children }) {
  return (
    <ModalPortal>
      <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <div className="modal-content max-w-xl p-6">
          <h2 className="text-xl font-bold text-slate-900 mb-1">{title}</h2>
          {children}
        </div>
      </div>
    </ModalPortal>
  );
}

function Footer({ onClose, loading, label, danger }) {
  return (
    <div className="flex justify-end gap-3 pt-4 border-t border-slate-300">
      <button type="button" onClick={onClose} className="px-6 py-2 rounded-lg text-slate-800 hover:bg-slate-100">Yopish</button>
      <button type="submit" disabled={loading} className={`${danger ? 'px-8 py-2.5 rounded-xl bg-red-500 hover:bg-red-600 text-white font-semibold' : 'btn-primary px-8'} flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed`}>
        {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : label}
      </button>
    </div>
  );
}

function MethodPicker({ value, onChange }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {METHODS.map((m) => (
        <button key={m.id} type="button" onClick={() => onChange(m.id)}
          className={`p-2.5 rounded-xl border text-sm font-bold transition-all ${value === m.id ? 'bg-primary-500/20 border-primary-500 text-primary-400' : 'bg-slate-100 border-slate-300 text-slate-600 hover:bg-slate-200'}`}>
          {m.label}
        </button>
      ))}
    </div>
  );
}

// Bronni tahrirlash
export function EditReservationModal({ reservation: r, onClose, onSuccess }) {
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({
    roomId: String(r.roomId),
    firstName: r.primaryGuest?.firstName || '',
    lastName: r.primaryGuest?.lastName || '',
    phone: r.primaryGuest?.phone || '',
    passportNumber: r.primaryGuest?.passportNumber || '',
    checkIn: toLocalInput(r.checkIn),
    checkOutExpected: toLocalInput(r.checkOutExpected),
    checkInTbd: !!r.checkInTbd,
    totalPrice: String(r.totalPrice ?? ''),
    notes: r.notes || '',
  });

  useEffect(() => {
    api.get('/rooms').then((res) => setRooms(res.data.data)).catch(() => {});
  }, []);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const save = async (force = false) => {
    setLoading(true);
    try {
      await api.put(`/bookings/${r.id}/reservation`, {
        roomId: form.roomId,
        firstName: form.firstName,
        lastName: form.lastName,
        phone: form.phone,
        passportNumber: form.passportNumber,
        checkIn: toIso(form.checkIn),
        checkOutExpected: toIso(form.checkOutExpected),
        checkInTbd: form.checkInTbd,
        totalPrice: parseFloat(parseNumberInput(form.totalPrice)) || 0,
        notes: form.notes,
        force,
      });
      toast.success('Bron yangilandi');
      onSuccess();
    } catch (err) {
      if (err.response?.status === 409 && err.response?.data?.needsForce) {
        if (window.confirm(err.response.data.message)) return save(true);
      } else {
        toast.error(errText(err));
      }
    } finally {
      setLoading(false);
    }
  };

  const submit = (e) => { e.preventDefault(); save(false); };

  return (
    <Shell title="Bronni tahrirlash" onClose={onClose}>
      <p className="text-sm text-slate-600 mb-4">Zaklad: <b className="text-emerald-600">{(r.paidAmount || 0).toLocaleString()} so'm</b> (zaklad summasi bu yerda o'zgarmaydi, uni "Zaklad qo'shish" orqali oshiring)</p>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-slate-800 mb-1">Ism</label>
            <input className="input-field" value={form.firstName} onChange={(e) => set('firstName', e.target.value)} required />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-800 mb-1">Familiya</label>
            <input className="input-field" value={form.lastName} onChange={(e) => set('lastName', e.target.value)} required />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-800 mb-1">Telefon</label>
            <input className="input-field" value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="+998" />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-800 mb-1">Passport / ID</label>
            <input className="input-field" value={form.passportNumber} onChange={(e) => set('passportNumber', e.target.value)} />
          </div>
          <div className="col-span-2">
            <label className="block text-sm font-medium text-slate-800 mb-1">Xona</label>
            <select className="input-field" value={form.roomId} onChange={(e) => set('roomId', e.target.value)}>
              {rooms.map((room) => (
                <option key={room.id} value={room.id}>{room.roomNumber} - {(room.roomType || '').replace('_', ' ')}</option>
              ))}
            </select>
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm font-medium text-slate-800 cursor-pointer">
          <input type="checkbox" className="w-4 h-4" checked={form.checkInTbd} onChange={(e) => set('checkInTbd', e.target.checked)} />
          Kelish sanasi hali aniq emas
        </label>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-slate-800 mb-1">{form.checkInTbd ? 'Taxminiy kelish' : 'Kelish'}</label>
            <input type="datetime-local" className="input-field" value={form.checkIn} onChange={(e) => set('checkIn', e.target.value)} required />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-800 mb-1">{form.checkInTbd ? 'Taxminiy ketish' : 'Ketish'}</label>
            <input type="datetime-local" className="input-field" value={form.checkOutExpected} onChange={(e) => set('checkOutExpected', e.target.value)} required />
          </div>
        </div>
        {form.checkInTbd && <p className="text-xs text-slate-500 -mt-2">Mehmon kelganda "Xonaga kiritish" da haqiqiy kelish vaqti kiritiladi, qolish muddati (kunlar soni) saqlanadi.</p>}

        <div>
          <label className="block text-sm font-medium text-slate-800 mb-1">Kelishilgan umumiy narx</label>
          <input inputMode="decimal" className="input-field" value={formatNumberInput(form.totalPrice)} onChange={(e) => set('totalPrice', parseNumberInput(e.target.value))} required />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-800 mb-1">Izoh</label>
          <textarea className="input-field" rows={2} maxLength={500} value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Masalan: kelish kuni hali aniq emas, 20-nodan keyin" />
        </div>
        <Footer onClose={onClose} loading={loading} label="Saqlash" />
      </form>
    </Shell>
  );
}

// Zaklad qo'shish
export function DepositModal({ reservation: r, onClose, onSuccess }) {
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    const value = parseFloat(parseNumberInput(amount)) || 0;
    if (value <= 0) return toast.error('Summani kiriting');
    setLoading(true);
    try {
      await api.post(`/bookings/${r.id}/reservation-payment`, { amount: value, method });
      toast.success("Zaklad qo'shildi");
      onSuccess();
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Shell title="Zaklad qo'shish" onClose={onClose}>
      <p className="text-sm text-slate-600 mb-4">{r.primaryGuest?.firstName} {r.primaryGuest?.lastName}, {r.room?.roomNumber}-xona. Hozirgi zaklad: <b>{(r.paidAmount || 0).toLocaleString()} so'm</b>. Pul hozirgi smenangiz daromadiga yoziladi.</p>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-slate-800 mb-1">Qo'shimcha zaklad summasi</label>
          <input inputMode="decimal" autoFocus className="input-field" value={formatNumberInput(amount)} onChange={(e) => setAmount(parseNumberInput(e.target.value))} placeholder="Masalan: 100000" />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-800 mb-2">To'lov usuli</label>
          <MethodPicker value={method} onChange={setMethod} />
        </div>
        <Footer onClose={onClose} loading={loading} label="Qo'shish" />
      </form>
    </Shell>
  );
}

// Bekor qilish (zaklad qaytarish bilan)
export function CancelReservationModal({ reservation: r, onClose, onSuccess }) {
  const paid = r.paidAmount || 0;
  const [refund, setRefund] = useState(false);
  const [amount, setAmount] = useState(String(paid));
  const [method, setMethod] = useState('cash');
  const [source, setSource] = useState('current');
  const [date, setDate] = useState(toLocalInput(new Date().toISOString()).slice(0, 10));
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    const value = parseFloat(parseNumberInput(amount)) || 0;
    if (refund && (value <= 0 || value > paid)) return toast.error(`Qaytariladigan summa 1 dan ${paid.toLocaleString()} gacha bo'lsin`);
    setLoading(true);
    try {
      await api.put(`/bookings/${r.id}/cancel`, refund
        ? { refundAmount: value, refundMethod: method, refundSource: source, refundDate: source === 'other' ? new Date(`${date}T12:00`).toISOString() : undefined }
        : {});
      toast.success(refund ? 'Bron bekor qilindi, zaklad qaytarildi' : 'Bron bekor qilindi');
      onSuccess();
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Shell title="Bronni bekor qilish" onClose={onClose}>
      <p className="text-sm text-slate-600 mb-4">{r.primaryGuest?.firstName} {r.primaryGuest?.lastName}, {r.room?.roomNumber}-xona. Zaklad: <b className="text-emerald-600">{paid.toLocaleString()} so'm</b></p>
      <form onSubmit={submit} className="space-y-4">
        {paid > 0 && (
          <div className="space-y-3">
            <label className="flex items-start gap-2 text-sm cursor-pointer">
              <input type="radio" className="mt-1" checked={!refund} onChange={() => setRefund(false)} />
              <span><b>Zaklad qaytarilmaydi</b><br /><span className="text-slate-500">Pul daromadda qoladi.</span></span>
            </label>
            <label className="flex items-start gap-2 text-sm cursor-pointer">
              <input type="radio" className="mt-1" checked={refund} onChange={() => setRefund(true)} />
              <span><b>Zaklad mehmonga qaytariladi</b><br /><span className="text-slate-500">Pul kassadan chiqim sifatida yoziladi ("Zaklad qaytarildi").</span></span>
            </label>

            {refund && (
              <div className="pl-6 space-y-3">
                <div>
                  <label className="block text-sm font-medium text-slate-800 mb-1">Qaytariladigan summa</label>
                  <input inputMode="decimal" className="input-field" value={formatNumberInput(amount)} onChange={(e) => setAmount(parseNumberInput(e.target.value))} />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-800 mb-2">Qaytarish usuli</label>
                  <MethodPicker value={method} onChange={setMethod} />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-800 mb-2">Pul qaysi kassadan chiqdi?</label>
                  <div className="space-y-2">
                    <label className="flex items-center gap-2 text-sm cursor-pointer"><input type="radio" checked={source === 'current'} onChange={() => setSource('current')} /> Joriy smenadan</label>
                    <label className="flex items-center gap-2 text-sm cursor-pointer"><input type="radio" checked={source === 'other'} onChange={() => setSource('other')} /> Boshqa kunning kassasidan</label>
                    {source === 'other' && <input type="date" className="input-field" max={format(new Date(), 'yyyy-MM-dd')} value={date} onChange={(e) => setDate(e.target.value)} required />}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
        {paid === 0 && <p className="text-sm text-slate-700">Bu bronda zaklad yo'q. Rostdan ham bekor qilasizmi?</p>}
        <Footer onClose={onClose} loading={loading} label="Bronni bekor qilish" danger />
      </form>
    </Shell>
  );
}

// Mehmon keldi: haqiqiy kelish vaqti bilan xonaga kiritish
export function ArrivalModal({ reservation: r, onClose, onSuccess }) {
  const [arrival, setArrival] = useState(toLocalInput(new Date().toISOString()));
  const [loading, setLoading] = useState(false);

  const DAY = 86400000;
  const day0 = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const preview = (() => {
    const a = new Date(arrival);
    const oldIn = new Date(r.checkIn);
    const oldOut = new Date(r.checkOutExpected);
    if (isNaN(a.getTime())) return null;
    const nights = Math.max(1, Math.round((day0(oldOut) - day0(oldIn)) / DAY));
    if (day0(a) === day0(oldIn)) return { out: oldOut, nights };
    const out = new Date(day0(a) + nights * DAY + (oldOut.getTime() - day0(oldOut)));
    return { out, nights };
  })();

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      await api.put(`/bookings/${r.id}/confirm-reservation`, { arrivalAt: toIso(arrival) });
      toast.success('Xonaga kiritildi!');
      onSuccess();
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Shell title="Mehmon keldi" onClose={onClose}>
      <p className="text-sm text-slate-600 mb-4">{r.primaryGuest?.firstName} {r.primaryGuest?.lastName}, {r.room?.roomNumber}-xona. Kelishilgan: {format(new Date(r.checkIn), 'dd.MM.yyyy')} - {format(new Date(r.checkOutExpected), 'dd.MM.yyyy')}{r.checkInTbd ? ' (sana aniq emas edi)' : ''}</p>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-slate-800 mb-1">Haqiqiy kelish vaqti</label>
          <input type="datetime-local" className="input-field" value={arrival} onChange={(e) => setArrival(e.target.value)} required />
        </div>
        {preview && (
          <p className="text-sm bg-slate-100 rounded-lg p-3 text-slate-800">
            Qolish muddati: <b>{preview.nights} kun</b>. Ketish sanasi: <b>{format(preview.out, 'dd.MM.yyyy HH:mm')}</b>
          </p>
        )}
        <Footer onClose={onClose} loading={loading} label="Xonaga kiritish" />
      </form>
    </Shell>
  );
}
