import React, { useState, useEffect } from 'react';
import api from '../../lib/api';
import { useAuth } from '../../contexts/AuthContext';
import {
  Star,
  Users,
  Building2,
  Filter,
  RefreshCw,
  Search,
  MessageSquare,
  Sparkles,
  ShieldCheck,
  Award,
  ChevronRight,
  TrendingUp,
  BedDouble,
  User,
  Clock,
  ThumbsUp,
  CheckCircle2
} from 'lucide-react';
import toast, { Toaster } from 'react-hot-toast';
import { io } from 'socket.io-client';

export default function GuestFeedbacksPage() {
  const { user } = useAuth();
  const isSuperOrOwner = user?.role === 'superadmin' || user?.role === 'owner';

  const [feedbacks, setFeedbacks] = useState([]);
  const [stats, setStats] = useState({
    totalReviews: 0,
    hotelAvgRating: 0,
    hotelReviewCount: 0,
    staffAvgRating: 0,
    staffReviewCount: 0,
    topStaff: [],
    ratingDistribution: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 }
  });
  const [branches, setBranches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Filters
  const [selectedBranchId, setSelectedBranchId] = useState(isSuperOrOwner ? 'all' : (user?.branchId || 'all'));
  const [typeFilter, setTypeFilter] = useState('all'); // all | hotel | staff
  const [ratingFilter, setRatingFilter] = useState('all'); // all | 5 | 4 | 3 | 2 | 1
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStaffId, setSelectedStaffId] = useState(null);

  // Load branches for owner
  useEffect(() => {
    if (isSuperOrOwner) {
      api.get('/branches')
        .then(res => {
          if (res.data?.success) {
            setBranches(res.data.data || []);
          }
        })
        .catch(err => console.error('[Fetch Branches Error]', err));
    }
  }, [isSuperOrOwner]);

  // Load feedbacks
  const fetchFeedbacks = async (showLoading = true) => {
    try {
      if (showLoading) setLoading(true);
      else setRefreshing(true);

      const params = new URLSearchParams();
      if (selectedBranchId && selectedBranchId !== 'all') {
        params.append('branchId', selectedBranchId);
      }
      if (typeFilter && typeFilter !== 'all') {
        params.append('type', typeFilter);
      }
      if (ratingFilter && ratingFilter !== 'all') {
        params.append('rating', ratingFilter);
      }

      const res = await api.get(`/guest/admin/feedbacks?${params.toString()}`);
      if (res.data?.success) {
        setFeedbacks(res.data.data || []);
        if (res.data.stats) {
          setStats(res.data.stats);
        }
      }
    } catch (err) {
      console.error('[Fetch Feedbacks Error]', err);
      toast.error('Baholarni yuklashda xatolik yuz berdi');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchFeedbacks(true);
  }, [selectedBranchId, typeFilter, ratingFilter]);

  // Real-time socket listener
  useEffect(() => {
    const socketUrl = window.location.origin;
    const socket = io(socketUrl, {
      path: '/socket.io',
      transports: ['websocket', 'polling']
    });

    socket.on('new_guest_feedback', (newFeedback) => {
      // Check branch match
      if (!isSuperOrOwner && user?.branchId && newFeedback.branchId !== user.branchId) {
        return;
      }
      if (selectedBranchId !== 'all' && parseInt(selectedBranchId, 10) !== newFeedback.branchId) {
        return;
      }

      toast.success(
        `Yangi baho: ${newFeedback.rating}★ (${newFeedback.type === 'hotel' ? 'Mehmonxona' : 'Xodim'}) - Xona ${newFeedback.roomNumber}`,
        { duration: 5000, icon: '⭐' }
      );

      setFeedbacks(prev => [newFeedback, ...prev]);
      // Silently re-fetch stats
      fetchFeedbacks(false);
    });

    return () => {
      socket.disconnect();
    };
  }, [isSuperOrOwner, user?.branchId, selectedBranchId]);

  // Filtered feedbacks
  const filteredFeedbacks = feedbacks.filter(f => {
    if (selectedStaffId && f.targetUserId !== selectedStaffId) {
      return false;
    }
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const matchRoom = f.roomNumber?.toString().toLowerCase().includes(q);
      const matchStaff = f.targetUser?.name?.toLowerCase().includes(q);
      const matchComment = f.comment?.toLowerCase().includes(q) || f.translatedCommentUz?.toLowerCase().includes(q);
      const matchBranch = f.branch?.name?.toLowerCase().includes(q);
      return matchRoom || matchStaff || matchComment || matchBranch;
    }
    return true;
  });

  const getRoleBadge = (role) => {
    switch (role) {
      case 'admin':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-600 border border-amber-500/20">Admin</span>;
      case 'cleaner':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">Tozalik</span>;
      case 'director':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/10 text-purple-600 border border-purple-500/20">Direktor</span>;
      case 'supervisor':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/10 text-blue-600 border border-blue-500/20">Supervayzer</span>;
      default:
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-500/10 text-slate-600 border border-slate-500/20">{role || 'Xodim'}</span>;
    }
  };

  const renderStars = (rating) => {
    return (
      <div className="flex items-center gap-0.5">
        {[1, 2, 3, 4, 5].map((star) => (
          <Star
            key={star}
            size={14}
            className={star <= rating ? 'text-amber-400 fill-amber-400' : 'text-slate-200 dark:text-slate-700'}
          />
        ))}
      </div>
    );
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      <Toaster />

      {/* TOP HEADER */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-amber-500 to-amber-300 text-white flex items-center justify-center shadow-md shadow-amber-500/20">
              <Award size={22} />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
                Mehmonlar Baholari va Sharhlari
                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                  Owner & Direktor
                </span>
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Xonadagi QR-kod orqali mehmonlar bergan mehmonxona va xodimlar baholari (Adminlarga ko'rinmaydi)
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Branch Filter (for Superadmin/Owner) */}
          {isSuperOrOwner && (
            <div className="flex items-center gap-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 shadow-xs">
              <Building2 size={15} className="text-slate-400" />
              <select
                value={selectedBranchId}
                onChange={(e) => {
                  setSelectedBranchId(e.target.value);
                  setSelectedStaffId(null);
                }}
                className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-200 focus:outline-none cursor-pointer"
              >
                <option value="all">Barcha filiallar</option>
                {branches.map(b => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </div>
          )}

          <button
            onClick={() => fetchFeedbacks(false)}
            disabled={refreshing}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-750 text-xs font-bold text-slate-700 dark:text-slate-300 shadow-xs active:scale-95 transition-all"
            title="Yangilash"
          >
            <RefreshCw size={14} className={refreshing ? 'animate-spin text-amber-500' : ''} />
            <span className="hidden sm:inline">Yangilash</span>
          </button>
        </div>
      </div>

      {/* TOP METRICS (4 CARDS) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Hotel Avg Rating */}
        <div className="bg-gradient-to-br from-amber-500/10 via-amber-50/40 to-white dark:from-amber-950/20 dark:via-slate-900 dark:to-slate-900 border border-amber-300/70 dark:border-amber-500/20 p-5 rounded-3xl shadow-xs relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
              Mehmonxona Reytingi
            </span>
            <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              🏨
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-black text-slate-900 dark:text-white">
              {stats.hotelAvgRating > 0 ? stats.hotelAvgRating.toFixed(1) : '—'}
            </span>
            <span className="text-xs font-bold text-slate-400">/ 5.0</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs">
            {renderStars(Math.round(stats.hotelAvgRating || 0))}
            <span className="font-semibold text-slate-500 dark:text-slate-400">
              {stats.hotelReviewCount} ta baho
            </span>
          </div>
        </div>

        {/* Card 2: Staff Avg Rating */}
        <div className="bg-gradient-to-br from-indigo-500/10 via-indigo-50/40 to-white dark:from-indigo-950/20 dark:via-slate-900 dark:to-slate-900 border border-indigo-200 dark:border-indigo-500/20 p-5 rounded-3xl shadow-xs relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-400">
              Xodimlar Reytingi
            </span>
            <div className="w-8 h-8 rounded-xl bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              👥
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-black text-slate-900 dark:text-white">
              {stats.staffAvgRating > 0 ? stats.staffAvgRating.toFixed(1) : '—'}
            </span>
            <span className="text-xs font-bold text-slate-400">/ 5.0</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs">
            {renderStars(Math.round(stats.staffAvgRating || 0))}
            <span className="font-semibold text-slate-500 dark:text-slate-400">
              {stats.staffReviewCount} ta baho
            </span>
          </div>
        </div>

        {/* Card 3: Total Reviews */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 rounded-3xl shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Jami Fikrlar
            </span>
            <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <MessageSquare size={16} />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-black text-slate-900 dark:text-white">
              {stats.totalReviews}
            </span>
            <span className="text-xs font-bold text-slate-400">ta baho</span>
          </div>
          <div className="mt-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            {feedbacks.filter(f => f.comment && f.comment.trim()).length} ta izohli sharh
          </div>
        </div>

        {/* Card 4: Star Breakdown */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-3xl shadow-xs flex flex-col justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
            Yulduzlar Taqsimoti
          </span>
          <div className="space-y-1">
            {[5, 4, 3, 2, 1].map((s) => {
              const count = stats.ratingDistribution?.[s] || 0;
              const percent = stats.totalReviews > 0 ? Math.round((count / stats.totalReviews) * 100) : 0;
              return (
                <div key={s} className="flex items-center gap-1.5 text-[11px]">
                  <span className="font-bold text-slate-600 dark:text-slate-400 w-3">{s}</span>
                  <Star size={10} className="text-amber-400 fill-amber-400 shrink-0" />
                  <div className="flex-1 h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-amber-400 rounded-full transition-all duration-500"
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                  <span className="text-[10px] text-slate-400 w-6 text-right font-medium">{count}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* TOP STAFF LEADERBOARD */}
      {stats.topStaff && stats.topStaff.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-indigo-500/10 text-indigo-600 flex items-center justify-center font-bold">
                🏆
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Xodimlar Reytingi (Leaderboard)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Mehmonlar tomonidan eng yuqori baholangan xodimlar ro'yxati
                </p>
              </div>
            </div>
            {selectedStaffId && (
              <button
                onClick={() => setSelectedStaffId(null)}
                className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                Filtrni tozalash
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {stats.topStaff.map((staff, idx) => {
              const isSelected = selectedStaffId === staff.id;
              return (
                <div
                  key={staff.id}
                  onClick={() => setSelectedStaffId(isSelected ? null : staff.id)}
                  className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                    isSelected
                      ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/30 shadow-sm'
                      : 'border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700 bg-slate-50/50 dark:bg-slate-850/50'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="relative shrink-0">
                      {staff.photoUrl && staff.photoUrl !== 'uploaded_via_base64' ? (
                        <img
                          src={staff.photoUrl}
                          alt={staff.name}
                          className="w-11 h-11 rounded-full object-cover border-2 border-indigo-200 dark:border-indigo-700 shadow-xs"
                          onError={(e) => { e.target.style.display = 'none'; }}
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-full bg-gradient-to-tr from-indigo-500 to-indigo-700 text-white font-black text-sm flex items-center justify-center shadow-xs">
                          {staff.name?.[0] || 'U'}
                        </div>
                      )}
                      <span className="absolute -top-1 -left-1 w-4 h-4 rounded-full bg-slate-900 text-white text-[9px] font-black flex items-center justify-center border border-white">
                        {idx + 1}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {staff.name}
                      </h4>
                      <div className="mt-0.5">
                        {getRoleBadge(staff.role)}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="flex items-center gap-1 text-amber-500 font-black text-xs justify-end">
                      <Star size={12} className="fill-amber-400" />
                      <span>{staff.avgRating}</span>
                    </div>
                    <span className="text-[10px] text-slate-400 font-medium block mt-0.5">
                      {staff.totalRatings} ta baho
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* FILTER BAR */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        {/* Type Tabs */}
        <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-2xl shrink-0">
          <button
            onClick={() => setTypeFilter('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
              typeFilter === 'all'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Barchasi ({stats.totalReviews})
          </button>
          <button
            onClick={() => setTypeFilter('hotel')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
              typeFilter === 'hotel'
                ? 'bg-white dark:bg-slate-700 text-amber-600 dark:text-amber-400 shadow-xs'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <span>🏨</span> Mehmonxona ({stats.hotelReviewCount})
          </button>
          <button
            onClick={() => setTypeFilter('staff')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
              typeFilter === 'staff'
                ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-xs'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <span>👥</span> Xodimlar ({stats.staffReviewCount})
          </button>
        </div>

        {/* Rating Pills & Search */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Rating filter pills */}
          <div className="flex items-center gap-1 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-2 py-1">
            <span className="text-[11px] font-bold text-slate-400 mr-1">Yulduz:</span>
            {['all', 5, 4, 3, 2, 1].map((r) => (
              <button
                key={r}
                onClick={() => setRatingFilter(r.toString())}
                className={`px-2 py-0.5 rounded-lg text-xs font-bold transition-colors ${
                  ratingFilter === r.toString()
                    ? 'bg-amber-500 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {r === 'all' ? 'Hammasi' : `${r}★`}
              </button>
            ))}
          </div>

          {/* Search box */}
          <div className="relative min-w-[200px]">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Xona, xodim yoki sharh qidirish..."
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
            />
            <Search size={14} className="absolute left-2.5 top-2.5 text-slate-400" />
          </div>
        </div>
      </div>

      {/* FEEDBACKS LIST */}
      {loading ? (
        <div className="flex flex-col items-center justify-center p-12 text-slate-400">
          <div className="w-10 h-10 border-4 border-amber-500/20 border-t-amber-500 rounded-full animate-spin mb-3" />
          <p className="text-xs font-semibold">Baholar yuklanmoqda...</p>
        </div>
      ) : filteredFeedbacks.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-12 text-center text-slate-400">
          <div className="w-16 h-16 rounded-3xl bg-amber-50 dark:bg-amber-950/30 text-amber-500 flex items-center justify-center mx-auto mb-3">
            <Star size={30} />
          </div>
          <h3 className="text-sm font-bold text-slate-800 dark:text-white mb-1">
            Hozircha baholar yo'q
          </h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            Mehmonlar xonadagi QR-kod orqali baho berishganda, bu yerda real vaqtda paydo bo'ladi.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredFeedbacks.map((item) => {
            const isHotel = item.type === 'hotel';
            const hasForeignLang = item.guestLanguage && item.guestLanguage !== 'uz';
            const hasComment = item.comment && item.comment.trim();

            return (
              <div
                key={item.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-xs hover:border-amber-300 dark:hover:border-slate-700 transition-all flex flex-col justify-between"
              >
                <div>
                  {/* Card Header: Type Badge, Room, Stars, Time */}
                  <div className="flex items-start justify-between gap-3 mb-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      {isHotel ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-black bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20">
                          🏨 Mehmonxona
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-black bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border border-indigo-500/20">
                          👥 Xodim
                        </span>
                      )}

                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                        <BedDouble size={13} className="text-slate-500" />
                        Xona {item.roomNumber}
                      </span>

                      {item.branch && (
                        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          • {item.branch.name}
                        </span>
                      )}
                    </div>

                    <div className="text-right shrink-0">
                      {renderStars(item.rating)}
                      <span className="text-[10px] text-slate-400 block mt-1">
                        {new Date(item.createdAt).toLocaleString('uz-UZ', {
                          day: '2-digit',
                          month: '2-digit',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: false,
                          timeZone: 'Asia/Tashkent'
                        })}
                      </span>
                    </div>
                  </div>

                  {/* Staff Info (if review was for staff member) */}
                  {!isHotel && item.targetUser && (
                    <div className="bg-indigo-50/60 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-900/40 rounded-2xl p-3 mb-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {item.targetUser.photoUrl && item.targetUser.photoUrl !== 'uploaded_via_base64' ? (
                          <img
                            src={item.targetUser.photoUrl}
                            alt={item.targetUser.name}
                            className="w-9 h-9 rounded-full object-cover border border-indigo-300 shadow-xs shrink-0"
                            onError={(e) => { e.target.style.display = 'none'; }}
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-indigo-500 to-indigo-700 text-white font-bold text-xs flex items-center justify-center shadow-xs shrink-0">
                            {item.targetUser.name?.[0] || 'U'}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-black text-slate-900 dark:text-white truncate">
                            {item.targetUser.name}
                          </p>
                          <p className="text-[10px] text-slate-500">Baholangan xodim</p>
                        </div>
                      </div>
                      <div className="shrink-0">
                        {getRoleBadge(item.targetUser.role)}
                      </div>
                    </div>
                  )}

                  {/* Guest Comment */}
                  <div className="text-xs leading-relaxed">
                    {hasComment ? (
                      <div className="space-y-1.5">
                        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 text-slate-800 dark:text-slate-200">
                          <p className="italic">"{item.comment}"</p>
                        </div>

                        {/* AI Translated Comment into Uzbek if foreign language */}
                        {hasForeignLang && item.translatedCommentUz && item.translatedCommentUz !== item.comment && (
                          <div className="p-3 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/40 text-amber-950 dark:text-amber-200 text-xs">
                            <div className="flex items-center gap-1.5 text-[10px] font-bold text-amber-700 dark:text-amber-400 mb-1">
                              <Sparkles size={11} />
                              <span>AI O'zbekcha Tarjima ({item.guestLanguage?.toUpperCase()}):</span>
                            </div>
                            <p className="font-medium">"{item.translatedCommentUz}"</p>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-slate-400 italic text-[11px] py-1">
                        (Mehmon tomonidan izoh qoldirilmagan, faqat yulduzli baho berilgan)
                      </p>
                    )}
                  </div>
                </div>

                {/* Footer Metadata */}
                <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
                  <span className="flex items-center gap-1">
                    <User size={12} /> Mehmon: {item.guestName || 'Mehmon'}
                  </span>
                  <span className="font-semibold text-amber-600 dark:text-amber-400">
                    {item.rating} / 5 yulduz
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
