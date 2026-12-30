import React, { useState, useEffect, useRef } from 'react';
import { 
  Kanban, 
  Plus, 
  Search, 
  Phone, 
  PhoneCall, 
  PhoneIncoming,
  Clock, 
  Calendar,
  MapPin, 
  Send, 
  MessageSquare, 
  Grid, 
  PhoneOff, 
  Headset, 
  RefreshCw,
  Sparkles,
  Filter,
  Check,
  Building2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Megaphone,
  Pencil,
  Bell,
  BellRing,
  X } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../lib/api';
import { io } from 'socket.io-client';
import { useSip } from '../../contexts/SipContext';
import CustomAudioPlayer from '../../components/common/CustomAudioPlayer';

// Helper to clean dummy strings and format names/phones cleanly
const cleanText = (str, fallback = '') => {
  if (!str) return fallback;
  if (typeof str !== 'string') return String(str);
  if (str.includes('<test lead:') || str.includes('dummy data for')) {
    if (str.includes('ism') || str.includes('name')) return 'Test Mijoz (Meta Test)';
    if (str.includes('phone') || str.includes('telefon') || str.includes('bog\'lanish')) return '+998 90 123 45 67';
    if (str.includes('filial') || str.includes('shaxar') || str.includes('city')) return 'Toshkent filiali';
    return str.replace(/<test lead: dummy data for |>/gi, '').trim();
  }
  return str.trim();
};

const getInitials = (name) => {
  const cleaned = cleanText(name, 'M');
  const parts = cleaned.split(' ').filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
};

const formatPhone = (phone) => {
  const cleaned = cleanText(phone, '');
  if (!cleaned || cleaned === '+998' || cleaned === '-') return "Raqam kiritilmagan";
  return cleaned;
};

const parseLeadDate = (dateVal) => {
  if (!dateVal) return null;
  if (dateVal instanceof Date) return isNaN(dateVal.getTime()) ? null : dateVal;
  if (typeof dateVal === 'string') {
    const directDate = new Date(dateVal);
    if (!isNaN(directDate.getTime())) return directDate;
    if (dateVal.includes('.')) {
      const parts = dateVal.split(/[,\s]+/);
      const dateParts = parts[0].split('.');
      if (dateParts.length === 3) {
        const day = parseInt(dateParts[0], 10);
        const month = parseInt(dateParts[1], 10) - 1;
        const year = parseInt(dateParts[2], 10);
        let hours = 0, minutes = 0, seconds = 0;
        if (parts[1]) {
          const timeParts = parts[1].split(':');
          hours = parseInt(timeParts[0] || '0', 10);
          minutes = parseInt(timeParts[1] || '0', 10);
          seconds = parseInt(timeParts[2] || '0', 10);
        }
        const parsed = new Date(year, month, day, hours, minutes, seconds);
        if (!isNaN(parsed.getTime())) return parsed;
      }
    }
  }
  return null;
};

const formatLeadDate = (dateVal) => {
  const d = parseLeadDate(dateVal);
  if (!d) return '';
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}.${month}.${year}`;
};

const formatLeadTime = (dateVal) => {
  const d = parseLeadDate(dateVal);
  if (!d) return '';
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
};

const toDateInputValue = (dateVal) => {
  const d = parseLeadDate(dateVal);
  if (!d) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const getNextCallReminderInfo = (dateVal) => {
  const d = parseLeadDate(dateVal);
  if (!d) return null;
  const now = new Date();
  const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetMid = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((targetMid - todayMid) / 86400000);
  const dateStr = formatLeadDate(d);
  if (diffDays < 0) {
    return { diffDays, status: 'overdue', isDue: true, label: `Muddati o'tgan (${Math.abs(diffDays)} kun)`, dateStr };
  }
  if (diffDays === 0) {
    return { diffDays, status: 'today', isDue: true, label: "Bugun qo'ng'iroq!", dateStr };
  }
  if (diffDays === 1) {
    return { diffDays, status: 'tomorrow', isDue: true, label: 'Ertaga (1 kun qoldi)', dateStr };
  }
  return { diffDays, status: 'upcoming', isDue: false, label: `${diffDays} kun qoldi`, dateStr };
};

export default function OperatorPipelinePage() {
  const [leads, setLeads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  // Selected Lead for amoCRM 2-Column Detail Modal
  const [activeLeadModal, setActiveLeadModal] = useState(null);
  const [newNoteText, setNewNoteText] = useState('');
  const [modalRecordings, setModalRecordings] = useState([]);
  const [loadingRecordings, setLoadingRecordings] = useState(false);
  const [revenueInput, setRevenueInput] = useState('');
  const [isSavingRevenue, setIsSavingRevenue] = useState(false);
  const [editingCreatedAt, setEditingCreatedAt] = useState(false);
  const [createdAtInput, setCreatedAtInput] = useState('');
  const [isSavingCreatedAt, setIsSavingCreatedAt] = useState(false);
  const [nextCallDateInput, setNextCallDateInput] = useState('');
  const [nextCallNoteInput, setNextCallNoteInput] = useState('');
  const [isSavingNextCall, setIsSavingNextCall] = useState(false);
  const [showRemindersPopover, setShowRemindersPopover] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);

  useEffect(() => {
    setEditingCreatedAt(false);
    setNextCallDateInput(toDateInputValue(activeLeadModal?.nextCallDate));
    setNextCallNoteInput(activeLeadModal?.nextCallNote || '');
  }, [activeLeadModal?.id, activeLeadModal?.dbId]);

  // Branches state
  const [branches, setBranches] = useState([]);

  // Fast Lead Creation Modal State
  const [showAddLeadModal, setShowAddLeadModal] = useState(false);
  const [targetStageForNewLead, setTargetStageForNewLead] = useState('new');
  const [newLeadForm, setNewLeadForm] = useState({
    name: '',
    phone: '',
    roomType: 'Standard',
    region: 'Toshkent',
    branchId: '',
    checkIn: '',
    checkOut: '',
    notes: '',
    revenue: 400000
  });

  // Drag & Drop State
  const [draggedLeadId, setDraggedLeadId] = useState(null);
  const [dragOverStage, setDragOverStage] = useState(null);

  // Auto-scroll horizontal engine refs
  const scrollContainerRef = useRef(null);
  const autoScrollAnimRef = useRef(null);
  const scrollSpeedRef = useRef(0);

  const startAutoScroll = () => {
    if (autoScrollAnimRef.current) return;
    const step = () => {
      if (scrollContainerRef.current && scrollSpeedRef.current !== 0) {
        scrollContainerRef.current.scrollLeft += scrollSpeedRef.current;
        autoScrollAnimRef.current = requestAnimationFrame(step);
      } else {
        stopAutoScroll();
      }
    };
    autoScrollAnimRef.current = requestAnimationFrame(step);
  };

  const stopAutoScroll = () => {
    if (autoScrollAnimRef.current) {
      cancelAnimationFrame(autoScrollAnimRef.current);
      autoScrollAnimRef.current = null;
    }
    scrollSpeedRef.current = 0;
  };

  const scrollBoard = (offset) => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollBy({ left: offset, behavior: 'smooth' });
    }
  };

  // Horizontal Auto-scroll when dragging leads towards screen edges
  useEffect(() => {
    if (!draggedLeadId) {
      stopAutoScroll();
      return;
    }

    const handleGlobalDragOver = (e) => {
      if (!scrollContainerRef.current) return;
      const container = scrollContainerRef.current;
      const rect = container.getBoundingClientRect();
      const x = e.clientX;
      const edgeZone = 160; // 160px threshold from sides
      const maxSpeed = 28;  // fast & smooth pixels per frame

      if (x >= rect.right - edgeZone) {
        // Dragging near or past right edge -> scroll right
        const overflow = Math.max(0, x - rect.right);
        const inside = Math.min(edgeZone, Math.max(0, x - (rect.right - edgeZone)));
        const factor = Math.min(1.5, (inside + overflow) / edgeZone);
        scrollSpeedRef.current = Math.round(Math.max(8, factor * maxSpeed));
        startAutoScroll();
      } else if (x <= rect.left + edgeZone) {
        // Dragging near or past left edge -> scroll left
        const overflow = Math.max(0, rect.left - x);
        const inside = Math.min(edgeZone, Math.max(0, (rect.left + edgeZone) - x));
        const factor = Math.min(1.5, (inside + overflow) / edgeZone);
        scrollSpeedRef.current = -Math.round(Math.max(8, factor * maxSpeed));
        startAutoScroll();
      } else {
        stopAutoScroll();
      }
    };

    const handleGlobalDragEnd = () => {
      stopAutoScroll();
    };

    window.addEventListener('dragover', handleGlobalDragOver);
    window.addEventListener('dragend', handleGlobalDragEnd);
    window.addEventListener('drop', handleGlobalDragEnd);

    return () => {
      window.removeEventListener('dragover', handleGlobalDragOver);
      window.removeEventListener('dragend', handleGlobalDragEnd);
      window.removeEventListener('drop', handleGlobalDragEnd);
      stopAutoScroll();
    };
  }, [draggedLeadId]);

  // Use Global SIP Context
  const {
    sipRegistered,
    softphoneOpen,
    setSoftphoneOpen,
    dialNumber,
    setDialNumber,
    inCall,
    callTimer,
    incomingCall,
    makeCall,
    answerCall,
    rejectCall,
    endCall,
    toggleMute,
    isMuted,
    sendDTMF,
    formatTimer
  } = useSip();

  // 6 STAGES
  const stages = [
    { key: 'new', label: "Yangi lid", color: '#f59e0b', gradient: 'from-amber-500 to-amber-600', badgeBg: 'bg-amber-500 text-white' },
    { key: 'no_answer', label: "Ko'tarmadi", color: '#3b82f6', gradient: 'from-blue-500 to-blue-600', badgeBg: 'bg-blue-500 text-white' },
    { key: 'info_given', label: "Ma'lumot berildi", color: '#8b5cf6', gradient: 'from-purple-500 to-purple-600', badgeBg: 'bg-purple-500 text-white' },
    { key: 'booked', label: "Bron bo'ldi", color: '#06b6d4', gradient: 'from-cyan-500 to-cyan-600', badgeBg: 'bg-cyan-500 text-white' },
    { key: 'sold', label: "Sotuv bo'ldi", color: '#10b981', gradient: 'from-emerald-500 to-emerald-600', badgeBg: 'bg-emerald-500 text-white' },
    { key: 'rejected', label: "Rad etildi", color: '#f43f5e', gradient: 'from-rose-500 to-rose-600', badgeBg: 'bg-rose-500 text-white' }
  ];

  const fetchLeads = async () => {
    try {
      setLoading(true);
      const res = await api.get('/leads');
      if (res.data?.success) {
        setLeads(res.data.data);
      }
    } catch (err) {
      console.error('Error fetching leads:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLeads();
    api.get('/branches')
      .then(res => {
        if (res.data?.success) setBranches(res.data.data);
      })
      .catch(err => console.error('Error fetching branches:', err));
  }, []);

  // Real-time Socket.io listener
  useEffect(() => {
    const socket = io(window.location.origin, { transports: ['websocket', 'polling'] });
    socket.on('new_lead_received', (newLead) => {
      setLeads(prev => [newLead, ...prev]);
      const displayName = cleanText(newLead.name, 'Yangi Mijoz');
      toast.success(`Yangi Lid keldi: ${displayName} 🎉`, { duration: 5000 });
    });
    socket.on('lead_updated', (updatedData) => {
      const normalized = {
        ...updatedData,
        ...(updatedData.createdAt ? { rawCreatedAt: updatedData.rawCreatedAt || updatedData.createdAt } : {})
      };
      setLeads(prev => prev.map(l => (l.dbId === normalized.dbId || l.id === normalized.id) ? { ...l, ...normalized } : l));
      setActiveLeadModal(prev => (prev && (prev.dbId === normalized.dbId || prev.id === normalized.id)) ? { ...prev, ...normalized } : prev);
    });
    return () => socket.disconnect();
  }, []);

  const getStageTotal = (stageKey) => {
    const filtered = leads.filter(l => l.stage === stageKey);
    const count = filtered.length;
    const sum = filtered.reduce((acc, curr) => acc + (curr.revenue || 0), 0);
    return { count, sum };
  };

  const totalDealsSum = leads.reduce((acc, curr) => acc + (curr.revenue || 0), 0);

  // Drag and Drop Handlers
  const handleDragStart = (e, leadId) => {
    setDraggedLeadId(leadId);
    e.dataTransfer.setData('text/plain', String(leadId));
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e, stageKey) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverStage !== stageKey) {
      setDragOverStage(stageKey);
    }
  };

  const handleDragLeave = (e, stageKey) => {
    e.preventDefault();
    if (dragOverStage === stageKey) {
      setDragOverStage(null);
    }
  };

  const handleDrop = (e, stageKey) => {
    e.preventDefault();
    setDragOverStage(null);
    stopAutoScroll();
    const leadId = e.dataTransfer.getData('text/plain') || draggedLeadId;
    if (leadId) {
      moveLeadStage(leadId, stageKey);
      setDraggedLeadId(null);
    }
  };

  const moveLeadStage = async (leadId, newStageKey) => {
    const targetStageObj = stages.find(s => s.key === newStageKey);
    const stageName = targetStageObj ? targetStageObj.label : newStageKey;

    const leadToUpdate = leads.find(l => l.id === leadId || l.dbId === leadId);
    if (!leadToUpdate) return;

    setLeads(prev => prev.map(l => {
      if (l.id === leadId || l.dbId === leadId) {
        const newTimeline = [
          { id: Date.now(), type: 'status', text: `Bosqich o'zgartirildi: ${stageName}`, time: 'Hozir' },
          ...(l.timeline || [])
        ];
        const updated = { ...l, stage: newStageKey, timeline: newTimeline };
        if (activeLeadModal && (activeLeadModal.id === leadId || activeLeadModal.dbId === leadId)) {
          setActiveLeadModal(updated);
        }
        return updated;
      }
      return l;
    }));

    try {
      const dbId = leadToUpdate.dbId || leadId;
      await api.patch(`/leads/${dbId}`, { stage: newStageKey });
      toast.success(`Lid "${stageName}" bosqichiga o'tkazildi!`);
    } catch (err) {
      console.error('Error updating lead stage:', err);
      toast.error("Bosqichni saqlashda xatolik");
    }
  };

  // Fetch all audio recordings for active lead modal
  useEffect(() => {
    if (activeLeadModal && activeLeadModal.phone) {
      setLoadingRecordings(true);
      const cleanPhone = activeLeadModal.phone.replace(/\D/g, '');
      if (cleanPhone.length >= 7) {
        api.get(`/recordings/list?phone=${encodeURIComponent(cleanPhone)}`)
          .then(res => {
            if (res.data?.success && Array.isArray(res.data.data)) {
              setModalRecordings(res.data.data);
            } else {
              setModalRecordings([]);
            }
          })
          .catch(err => {
            console.log('Error fetching recordings:', err);
            setModalRecordings([]);
          })
          .finally(() => setLoadingRecordings(false));
      } else {
        setModalRecordings([]);
        setLoadingRecordings(false);
      }
    } else {
      setModalRecordings([]);
    }
  }, [activeLeadModal?.phone, activeLeadModal?.id]);

  useEffect(() => {
    if (activeLeadModal) {
      const rev = activeLeadModal.revenue;
      setRevenueInput(rev !== undefined && rev !== null && rev !== 0 ? String(rev) : '');
    } else {
      setRevenueInput('');
    }
  }, [activeLeadModal?.id, activeLeadModal?.dbId]);

  const handleRevenueChange = (val) => {
    const rawDigits = val.replace(/\D/g, '');
    setRevenueInput(rawDigits);
  };

  const handleSaveRevenue = async () => {
    if (!activeLeadModal || isSavingRevenue) return true;
    const numRevenue = parseFloat(revenueInput) || 0;
    if (Number(activeLeadModal.revenue || 0) === numRevenue) return true;

    setIsSavingRevenue(true);
    const newTimelineItem = {
      id: Date.now(),
      type: 'status',
      text: `Taxminiy summa belgilandi: ${numRevenue.toLocaleString()} so'm`,
      time: 'Hozir'
    };

    const targetId = activeLeadModal.id;
    const targetDbId = activeLeadModal.dbId;

    setActiveLeadModal(prev => (prev && (prev.id === targetId || prev.dbId === targetDbId))
      ? { ...prev, revenue: numRevenue, timeline: [newTimelineItem, ...(prev.timeline || [])] }
      : prev);
    setLeads(prev => prev.map(l => (l.id === targetId || l.dbId === targetDbId)
      ? { ...l, revenue: numRevenue, timeline: [newTimelineItem, ...(l.timeline || [])] }
      : l));

    try {
      const dbId = targetDbId || targetId;
      const cleanId = String(dbId).replace('Lead #', '');
      await api.patch(`/leads/${cleanId}`, { revenue: numRevenue });
      toast.success(`Taxminiy summa saqlandi: ${numRevenue.toLocaleString()} so'm`);
      return true;
    } catch (err) {
      console.error('Error saving revenue:', err);
      toast.error("Summani saqlashda xatolik yuz berdi");
      return false;
    } finally {
      setIsSavingRevenue(false);
    }
  };

  const toDatetimeLocalValue = (val) => {
    const d = parseLeadDate(val);
    if (!d) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const handleSaveCreatedAt = async () => {
    if (!activeLeadModal || !createdAtInput || isSavingCreatedAt) return null;
    const parsed = new Date(createdAtInput);
    if (isNaN(parsed.getTime())) {
      toast.error("Sana noto'g'ri kiritilgan");
      return null;
    }
    setIsSavingCreatedAt(true);
    const isoDate = parsed.toISOString();
    const targetId = activeLeadModal.id;
    const targetDbId = activeLeadModal.dbId;
    try {
      const dbId = targetDbId || targetId;
      const cleanId = String(dbId).replace('Lead #', '');
      await api.patch(`/leads/${cleanId}`, { createdAt: isoDate });
      setActiveLeadModal(prev => (prev && (prev.id === targetId || prev.dbId === targetDbId))
        ? { ...prev, rawCreatedAt: isoDate, createdAt: isoDate }
        : prev);
      setLeads(prev => prev.map(l => (l.id === targetId || l.dbId === targetDbId)
        ? { ...l, rawCreatedAt: isoDate, createdAt: isoDate }
        : l));
      setEditingCreatedAt(false);
      toast.success("Qo'shilgan sana yangilandi");
      return isoDate;
    } catch (err) {
      console.error('Error updating createdAt:', err);
      toast.error("Sanani saqlashda xatolik yuz berdi");
      return null;
    } finally {
      setIsSavingCreatedAt(false);
    }
  };

  const handleSaveNextCall = async ({ clear = false } = {}) => {
    if (!activeLeadModal || isSavingNextCall) return true;
    const dateVal = clear ? null : (nextCallDateInput ? new Date(`${nextCallDateInput}T09:00:00`).toISOString() : null);
    const noteVal = clear ? '' : nextCallNoteInput.trim();
    const targetId = activeLeadModal.id;
    const targetDbId = activeLeadModal.dbId;

    setIsSavingNextCall(true);
    try {
      const dbId = targetDbId || targetId;
      const cleanId = String(dbId).replace('Lead #', '');
      await api.patch(`/leads/${cleanId}`, {
        nextCallDate: dateVal,
        nextCallNote: dateVal ? noteVal : null
      });
      setActiveLeadModal(prev => (prev && (prev.id === targetId || prev.dbId === targetDbId))
        ? { ...prev, nextCallDate: dateVal, nextCallNote: dateVal ? noteVal : '' }
        : prev);
      setLeads(prev => prev.map(l => (l.id === targetId || l.dbId === targetDbId)
        ? { ...l, nextCallDate: dateVal, nextCallNote: dateVal ? noteVal : '' }
        : l));
      if (clear) {
        setNextCallDateInput('');
        setNextCallNoteInput('');
        toast.success("Eslatma bajarildi deb belgilandi");
      } else if (dateVal) {
        toast.success(`Keyingi qo'ng'iroq sanasi saqlandi: ${formatLeadDate(dateVal)}`);
      } else {
        toast.success("Keyingi qo'ng'iroq sanasi o'chirildi");
      }
      return true;
    } catch (err) {
      console.error('Error saving nextCallDate:', err);
      toast.error("Eslatma sanasini saqlashda xatolik yuz berdi");
      return false;
    } finally {
      setIsSavingNextCall(false);
    }
  };

  const handleCompleteReminder = async (lead, e) => {
    if (e) e.stopPropagation();
    const targetId = lead.id;
    const targetDbId = lead.dbId;
    try {
      const dbId = targetDbId || targetId;
      const cleanId = String(dbId).replace('Lead #', '');
      await api.patch(`/leads/${cleanId}`, { nextCallDate: null, nextCallNote: null });
      setLeads(prev => prev.map(l => (l.id === targetId || l.dbId === targetDbId)
        ? { ...l, nextCallDate: null, nextCallNote: '' }
        : l));
      setActiveLeadModal(prev => (prev && (prev.id === targetId || prev.dbId === targetDbId))
        ? { ...prev, nextCallDate: null, nextCallNote: '' }
        : prev);
      toast.success("Eslatma yopildi");
    } catch (err) {
      console.error('Error clearing reminder:', err);
      toast.error("Eslatmani yopishda xatolik");
    }
  };

  const handleBranchChange = async (newBranchId) => {
    if (!activeLeadModal) return;
    const bId = newBranchId ? parseInt(newBranchId) : null;
    const selectedBranch = branches.find(b => b.id === bId) || null;
    const branchName = selectedBranch ? selectedBranch.name : 'Tanlanmagan';

    const newTimelineItem = {
      id: Date.now(),
      type: 'status',
      text: `Filial biriktirildi: ${branchName}`,
      time: 'Hozir'
    };

    const updatedLead = {
      ...activeLeadModal,
      branchId: bId,
      branch: selectedBranch,
      timeline: [newTimelineItem, ...(activeLeadModal.timeline || [])]
    };

    setActiveLeadModal(updatedLead);
    setLeads(prev => prev.map(l => (l.id === activeLeadModal.id || l.dbId === activeLeadModal.dbId) ? updatedLead : l));

    try {
      const dbId = activeLeadModal.dbId || activeLeadModal.id;
      const cleanId = String(dbId).replace('Lead #', '');
      await api.patch(`/leads/${cleanId}`, { branchId: bId });
      toast.success(`Filial saqlandi: ${branchName}`);
    } catch (err) {
      console.error('Error saving branch:', err);
      toast.error("Filialni saqlashda xatolik yuz berdi");
    }
  };

  const cleanPhoneForDial = (phone) => {
    if (!phone) return '';
    const digits = String(phone).replace(/\D/g, '');
    if (digits.startsWith('998') && digits.length === 12) {
      return digits.slice(3); // e.g. 942669997
    }
    if (digits.length === 9) {
      return digits;
    }
    if (digits.length > 9 && digits.startsWith('8')) {
      return digits.slice(1);
    }
    return digits || String(phone).replace(/[\s+()-]/g, '');
  };

  const ringbackAudioContextRef = useRef(null);
  const ringbackTimerRef = useRef(null);

  const playSingleRingTone = () => {
    try {
      if (!ringbackAudioContextRef.current) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          ringbackAudioContextRef.current = new AudioCtx();
        }
      }
      const ctx = ringbackAudioContextRef.current;
      if (ctx && ctx.state === 'suspended') {
        ctx.resume();
      }
      if (ctx) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(425, ctx.currentTime);
        gain.gain.setValueAtTime(0.12, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.2);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 1.2);
      }
    } catch (e) {
      console.log('Ringback audio error:', e);
    }
  };

  const startRingback = () => {
    stopRingback();
    playSingleRingTone();
    ringbackTimerRef.current = setInterval(() => {
      playSingleRingTone();
    }, 4000);
  };

  const stopRingback = () => {
    if (ringbackTimerRef.current) {
      clearInterval(ringbackTimerRef.current);
      ringbackTimerRef.current = null;
    }
  };

  const handleStartCall = (targetPhone = null, leadName = null) => {
    const rawNumber = targetPhone || dialNumber || '';
    const cleanedDigits = cleanPhoneForDial(rawNumber);
    const numberToCall = cleanedDigits || rawNumber.replace(/[\s+()-]/g, '');
    if (numberToCall) {
      makeCall(numberToCall, leadName);
    } else {
      setSoftphoneOpen(true);
    }
  };

  const handleAddNote = async (e) => {
    e.preventDefault();
    if (!activeLeadModal) return;

    if (editingCreatedAt) {
      const savedDate = await handleSaveCreatedAt();
      if (!savedDate) return;
    }

    const numRevenue = parseFloat(revenueInput) || 0;
    if (Number(activeLeadModal.revenue || 0) !== numRevenue) {
      const savedRevenue = await handleSaveRevenue();
      if (!savedRevenue) return;
    }

    const currentNextCallStr = toDateInputValue(activeLeadModal.nextCallDate);
    const currentNextNoteStr = activeLeadModal.nextCallNote || '';
    if (nextCallDateInput !== currentNextCallStr || nextCallNoteInput.trim() !== currentNextNoteStr) {
      const savedNextCall = await handleSaveNextCall();
      if (!savedNextCall) return;
    }

    if (newNoteText.trim()) {
      const noteText = newNoteText;
      const newTimelineItem = {
        id: Date.now(),
        type: 'note',
        text: noteText,
        time: 'Hozir'
      };

      const updatedNotes = activeLeadModal.notes ? `${activeLeadModal.notes}\n${noteText}` : noteText;
      const targetId = activeLeadModal.id;
      const targetDbId = activeLeadModal.dbId;

      setActiveLeadModal(prev => (prev && (prev.id === targetId || prev.dbId === targetDbId))
        ? { ...prev, notes: updatedNotes, timeline: [newTimelineItem, ...(prev.timeline || [])] }
        : prev);
      setLeads(prev => prev.map(l => (l.id === targetId || l.dbId === targetDbId)
        ? { ...l, notes: updatedNotes, timeline: [newTimelineItem, ...(l.timeline || [])] }
        : l));
      setNewNoteText('');

      try {
        const dbId = targetDbId || targetId;
        const cleanId = String(dbId).replace('Lead #', '');
        await api.patch(`/leads/${cleanId}`, { notes: updatedNotes });
        toast.success("Izoh saqlandi!");
      } catch (err) {
        console.error('Error saving note:', err);
        toast.error("Izohni saqlashda xatolik yuz berdi");
        return;
      }
    }

    setActiveLeadModal(null);
  };

  const handleCreateLead = async (e) => {
    e.preventDefault();
    if (!newLeadForm.name) {
      toast.error("Mijoz ismi kiritilishi shart!");
      return;
    }

    try {
      const res = await api.post('/leads', {
        name: newLeadForm.name,
        phone: newLeadForm.phone,
        region: newLeadForm.region,
        roomType: newLeadForm.roomType,
        checkIn: newLeadForm.checkIn,
        checkOut: newLeadForm.checkOut,
        notes: newLeadForm.notes,
        revenue: newLeadForm.revenue,
        stage: targetStageForNewLead,
        branchId: newLeadForm.branchId ? parseInt(newLeadForm.branchId) : null
      });

      if (res.data?.success) {
        setLeads(prev => [res.data.data, ...prev]);
        setShowAddLeadModal(false);
        setNewLeadForm({ name: '', phone: '', roomType: 'Standard', region: 'Toshkent', branchId: '', checkIn: '', checkOut: '', notes: '', revenue: 400000 });
        toast.success('Yangi Lid kiritildi!');
      }
    } catch (err) {
      console.error('Error creating lead:', err);
      toast.error("Lidni yaratishda xatolik");
    }
  };

  const filteredLeads = leads.filter(l => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    const cleanName = cleanText(l.name).toLowerCase();
    const cleanPhone = cleanText(l.phone);
    const cleanNotes = cleanText(l.notes).toLowerCase();
    return cleanName.includes(q) || cleanPhone.includes(q) || cleanNotes.includes(q);
  });

  const dueReminders = leads
    .map(l => ({ lead: l, info: getNextCallReminderInfo(l.nextCallDate) }))
    .filter(item => item.info && item.info.isDue)
    .sort((a, b) => a.info.diffDays - b.info.diffDays);

  const upcomingReminders = leads
    .map(l => ({ lead: l, info: getNextCallReminderInfo(l.nextCallDate) }))
    .filter(item => item.info && !item.info.isDue)
    .sort((a, b) => a.info.diffDays - b.info.diffDays);

  return (
    <div className="h-[100dvh] bg-[#f1f5f9] text-slate-800 flex flex-col font-sans overflow-hidden pb-[120px] sm:pb-16">

      {/* TOP HEADER BAR */}
      <div className="bg-white/95 backdrop-blur-md border-b border-slate-200/80 px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0 shadow-xs z-30">
        
        {/* Left: Title & Summary */}
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-2xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center shadow-2xs">
            <Kanban className="w-4 h-4" />
          </div>
          <div>
            <h1 className="text-lg font-black text-slate-900 flex items-center gap-2">
              Sotuv Voronkasi (CRM Pipeline)
              <span className="text-[11px] bg-slate-100 text-slate-600 font-bold px-2 py-0.5 rounded-lg border border-slate-200">{stages.length} bosqich</span>
            </h1>
            <p className="text-[11px] text-slate-500">Lidlarni bosqichlar orasida surish (drag & drop) orqali boshqaring</p>
          </div>
        </div>

        {/* Center: Total Deals & Total Revenue & Quick Scroll Buttons */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 shadow-2xs">
            <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
            <span>Jami: <strong className="text-slate-900 font-extrabold">{leads.length}</strong> ta lid</span>
            <span className="text-slate-300">|</span>
            <span><strong className="text-emerald-600 font-extrabold">{totalDealsSum.toLocaleString()}</strong> so'm</span>
          </div>

          <div className="flex items-center gap-1 bg-white border border-slate-200 p-0.5 rounded-xl shadow-2xs">
            <button
              type="button"
              onClick={() => scrollBoard(-450)}
              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-all"
              title="Chapga surish"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollBoard(450)}
              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-all"
              title="O'ngga surish"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Right: Reminders Bell, Search & + New Lead */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center w-full sm:w-auto gap-2 sm:gap-3">
          {/* Eslatmalar (1 kun oldin notification) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowRemindersPopover(prev => !prev)}
              className={`relative px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-all shadow-2xs ${
                dueReminders.length > 0
                  ? 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
              title="Keyingi qo'ng'iroq eslatmalari"
            >
              {dueReminders.length > 0 ? (
                <BellRing className="w-4 h-4 text-amber-600 animate-bounce" />
              ) : (
                <Bell className="w-4 h-4 text-slate-500" />
              )}
              <span className="hidden md:inline">Eslatmalar</span>
              {dueReminders.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black leading-none">
                  {dueReminders.length}
                </span>
              )}
            </button>

            {showRemindersPopover && (
              <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl border border-slate-200 shadow-2xl z-50 overflow-hidden">
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <BellRing className="w-4 h-4 text-amber-600" />
                    <span className="text-xs font-extrabold text-slate-800">Qayta qo'ng'iroq eslatmalari</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowRemindersPopover(false)}
                    className="p-1 rounded-lg hover:bg-slate-200 text-slate-500"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
                  {dueReminders.length === 0 && upcomingReminders.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400">
                      Hozircha belgilangan eslatmalar yo'q
                    </div>
                  ) : (
                    <>
                      {dueReminders.map(({ lead, info }) => (
                        <div
                          key={lead.id || lead.dbId}
                          onClick={() => {
                            setActiveLeadModal(lead);
                            setShowRemindersPopover(false);
                          }}
                          className="p-3 hover:bg-amber-50/60 cursor-pointer flex items-start justify-between gap-2 transition-colors"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-extrabold text-xs text-slate-900 truncate">{cleanText(lead.name, 'Mijoz')}</span>
                              <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                                info.status === 'tomorrow'
                                  ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                  : 'bg-rose-100 text-rose-700 border border-rose-200'
                              }`}>
                                {info.label}
                              </span>
                            </div>
                            <p className="text-[11px] font-mono font-semibold text-emerald-700 mt-0.5">{formatPhone(lead.phone)}</p>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              Sana: <strong className="text-slate-700">{info.dateStr}</strong>
                              {lead.nextCallNote ? ` · ${lead.nextCallNote}` : ''}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => handleCompleteReminder(lead, e)}
                            className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white border border-emerald-200 shrink-0 transition-colors"
                            title="Bajarildi (eslatmani yopish)"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}

                      {upcomingReminders.length > 0 && (
                        <div className="bg-slate-50/70">
                          <div className="px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                            Rejalashtirilgan ({upcomingReminders.length})
                          </div>
                          {upcomingReminders.slice(0, 5).map(({ lead, info }) => (
                            <div
                              key={lead.id || lead.dbId}
                              onClick={() => {
                                setActiveLeadModal(lead);
                                setShowRemindersPopover(false);
                              }}
                              className="px-3 py-2 hover:bg-slate-100 cursor-pointer flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <span className="font-bold text-slate-700 truncate block">{cleanText(lead.name, 'Mijoz')}</span>
                                <span className="text-[10px] text-slate-500 font-mono">{formatPhone(lead.phone)}</span>
                              </div>
                              <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold shrink-0">
                                {info.dateStr} ({info.label})
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Qidirish (ism, telefon)..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-3.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-blue-500 focus:bg-white transition-all shadow-2xs font-medium"
            />
          </div>

          <button
            onClick={() => {
              setTargetStageForNewLead('new');
              setShowAddLeadModal(true);
            }}
            className="px-4 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold text-xs rounded-xl shadow-md hover:shadow-lg flex items-center gap-1.5 active:scale-95 transition-all shrink-0"
          >
            <Plus className="w-4 h-4 stroke-[3] shrink-0" /> <span className="truncate">Yangi Lid</span>
          </button>
        </div>
      </div>

      {/* DUE REMINDERS ALERT BANNER (1 kun oldin / bugun / muddati o'tgan) */}
      {dueReminders.length > 0 && !bannerDismissed && (
        <div className="bg-amber-50 border-b border-amber-200 px-6 py-2 flex items-center justify-between gap-3 shrink-0 z-20">
          <div className="flex items-center gap-2.5 min-w-0 overflow-x-auto">
            <span className="flex items-center gap-1.5 text-xs font-extrabold text-amber-900 shrink-0">
              <BellRing className="w-4 h-4 text-amber-600 shrink-0" />
              Eslatma ({dueReminders.length}):
            </span>
            <div className="flex items-center gap-1.5">
              {dueReminders.slice(0, 4).map(({ lead, info }) => (
                <button
                  key={lead.id || lead.dbId}
                  type="button"
                  onClick={() => setActiveLeadModal(lead)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1.5 border transition-all shrink-0 ${
                    info.status === 'tomorrow'
                      ? 'bg-white hover:bg-amber-100 text-amber-900 border-amber-300'
                      : 'bg-rose-50 hover:bg-rose-100 text-rose-800 border-rose-300'
                  }`}
                >
                  <span>{cleanText(lead.name, 'Mijoz')}</span>
                  <span className="opacity-75 font-mono">· {info.dateStr} ({info.status === 'tomorrow' ? 'Ertaga' : info.status === 'today' ? 'Bugun' : "O'tgan"})</span>
                </button>
              ))}
              {dueReminders.length > 4 && (
                <button
                  type="button"
                  onClick={() => setShowRemindersPopover(true)}
                  className="text-[11px] font-bold text-amber-800 underline shrink-0"
                >
                  +{dueReminders.length - 4} ta yana
                </button>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setBannerDismissed(true)}
            className="p-1 rounded-lg text-amber-700 hover:bg-amber-200/60 shrink-0"
            title="Yashirish"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* KANBAN BOARD SCROLL CONTAINER - FULL HEIGHT TO FOOTER */}
      {loading ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6">
          <div className="relative flex items-center justify-center">
            <div className="w-12 h-12 border-3 border-blue-500/20 border-t-blue-600 rounded-full animate-spin shadow-md" />
            <Kanban className="w-5 h-5 text-blue-600 absolute inset-0 m-auto animate-pulse" />
          </div>
          <div className="text-center space-y-0.5">
            <p className="text-sm font-black text-slate-800 dark:text-slate-100">Sotuv Voronkasi yuklanmoqda...</p>
            <p className="text-xs text-slate-400">Lidlar, bosqichlar va audio ma'lumotlar olinmoqda</p>
          </div>
        </div>
      ) : (
        <div 
          ref={scrollContainerRef}
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
          }}
          className="flex-1 p-3 overflow-x-auto custom-scrollbar flex items-stretch"
        >
          <div className="flex gap-3 items-stretch min-w-max h-full pb-1">
            {stages.map((stage) => {
              const { count, sum } = getStageTotal(stage.key);
              const stageLeads = filteredLeads.filter(l => l.stage === stage.key);
              const isTargetDropZone = dragOverStage === stage.key;

            return (
              <div 
                key={stage.key} 
                onDragOver={(e) => handleDragOver(e, stage.key)}
                onDragLeave={(e) => handleDragLeave(e, stage.key)}
                onDrop={(e) => handleDrop(e, stage.key)}
                className={`w-[265px] shrink-0 rounded-3xl border transition-all duration-200 flex flex-col h-full ${
                  isTargetDropZone
                    ? 'bg-blue-50/90 border-blue-500 ring-2 ring-blue-400 shadow-xl scale-[1.01]'
                    : 'bg-[#dfe6ed]/90 border-slate-300/80 shadow-xs'
                }`}
              >
                {/* Column Header - compact & non-shrinking */}
                <div className="p-3 border-b border-slate-200 space-y-1.5 rounded-t-3xl relative overflow-hidden bg-white shadow-2xs shrink-0">
                  <div className={`h-1.5 absolute top-0 left-0 right-0 bg-gradient-to-r ${stage.gradient}`} />
                  
                  <div className="flex items-center justify-between gap-1.5 pt-1">
                    <h3 className="font-black text-xs uppercase tracking-wider text-slate-800 truncate">
                      {stage.label}
                    </h3>
                    <span className={`px-2.5 py-0.5 text-white font-extrabold text-[11px] rounded-full shadow-xs shrink-0 ${stage.badgeBg}`}>
                      {count}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                    <span>{count} lid · <strong className="text-slate-800 font-bold">{sum.toLocaleString()}</strong> so'm</span>
                  </div>

                  <button
                    onClick={() => {
                      setTargetStageForNewLead(stage.key);
                      setShowAddLeadModal(true);
                    }}
                    className="w-full py-1.5 bg-slate-50 hover:bg-blue-50 text-slate-600 hover:text-blue-700 rounded-xl text-xs font-bold border border-slate-200 hover:border-blue-200 transition-all flex items-center justify-center gap-1.5 mt-0.5 shadow-2xs active:scale-98"
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[3]" /> Tezkor qo'shish
                  </button>
                </div>

                {/* Lead Cards Container - expands full height to footer with smooth scroll */}
                <div className="p-2.5 space-y-2.5 overflow-y-auto flex-1 custom-scrollbar min-h-0">
                  {stageLeads.length === 0 ? (
                    <div className="h-36 border border-dashed border-slate-300/80 rounded-2xl flex flex-col items-center justify-center text-slate-400 text-xs font-medium gap-1.5">
                      <span className="text-base">📭</span>
                      <span>Lidlar yo'q</span>
                    </div>
                  ) : (
                    stageLeads.map((lead) => {
                      const isBeingDragged = draggedLeadId === lead.id || draggedLeadId === lead.dbId;
                      const displayName = cleanText(lead.name, 'Yangi Mijoz');
                      const displayPhone = formatPhone(lead.phone);
                      const displayRegion = cleanText(lead.region, 'Toshkent');
                      const initials = getInitials(displayName);
                      const isInstagram = (lead.source || '').toLowerCase().includes('insta');

                      return (
                        <div
                          key={lead.id || lead.dbId}
                          draggable={true}
                          onDragStart={(e) => handleDragStart(e, lead.id || lead.dbId)}
                          onDragEnd={() => { setDraggedLeadId(null); setDragOverStage(null); stopAutoScroll(); }}
                          onClick={() => setActiveLeadModal(lead)}
                          className={`bg-white hover:bg-slate-50/90 border rounded-2xl p-3 shadow-xs hover:shadow-md cursor-grab active:cursor-grabbing transition-all space-y-2.5 group relative ${
                            isBeingDragged 
                              ? 'opacity-30 border-dashed border-blue-500 scale-95 shadow-none' 
                              : 'border-slate-200/90 hover:border-blue-300'
                          }`}
                        >
                          {/* Left Color Accent Strip */}
                          <div 
                            className="absolute left-0 top-3 bottom-3 w-1 rounded-r-full" 
                            style={{ backgroundColor: stage.color }} 
                          />

                          {/* Row 1: Avatar + Name + Lead ID */}
                          <div className="flex items-center justify-between gap-2 pl-1.5">
                            <div className="flex items-center gap-2 min-w-0">
                              <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-blue-600 to-indigo-500 text-white font-black text-[11px] flex items-center justify-center shrink-0 shadow-2xs">
                                {initials}
                              </div>
                              <h4 className="font-extrabold text-slate-900 text-xs group-hover:text-blue-600 transition-colors truncate">
                                {displayName}
                              </h4>
                            </div>
                            <span className="px-2 py-0.5 bg-blue-50 text-blue-700 font-mono font-bold text-[10px] rounded-md border border-blue-200/80 shrink-0">
                              {lead.id}
                            </span>
                          </div>

                          {/* Row 2: Dedicated Date & Time Bar (100% Visible) */}
                          <div className="ml-1.5 flex items-center justify-between text-[11px] text-slate-700 bg-slate-50 border border-slate-200/90 px-2.5 py-1.5 rounded-xl font-mono font-bold shadow-2xs">
                            <div className="flex items-center gap-1.5 text-slate-800">
                              <Calendar className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                              <span>{formatLeadDate(lead.rawCreatedAt || lead.createdAt) || 'Bugun'}</span>
                            </div>
                            {formatLeadTime(lead.rawCreatedAt || lead.createdAt) && (
                              <div className="flex items-center gap-1 text-slate-500 font-medium">
                                <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                                <span>{formatLeadTime(lead.rawCreatedAt || lead.createdAt)}</span>
                              </div>
                            )}
                          </div>

                          {/* Row 3: Phone + Call Action */}
                          <div className="pl-1.5 flex items-center justify-between gap-1.5">
                            <div className="flex items-center gap-1.5 text-xs text-slate-700 font-mono font-bold bg-slate-50 border border-slate-200 px-2 py-1 rounded-lg flex-1 min-w-0">
                              <Phone className="w-3 h-3 text-blue-500 shrink-0" />
                              <span className="truncate">{displayPhone}</span>
                            </div>

                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleStartCall(lead.phone);
                              }}
                              className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 hover:bg-emerald-600 hover:text-white border border-emerald-200 flex items-center justify-center transition-all shadow-2xs active:scale-90 shrink-0"
                              title="Qo'ng'iroq qilish"
                            >
                              <PhoneCall className="w-4 h-4" />
                            </button>
                          </div>

                          {/* Row 4: Tags & Branch */}
                          <div className="pl-1.5 flex flex-wrap items-center gap-1.5 pt-0.5">
                            {lead.branch?.name && (
                              <span className="px-2 py-0.5 bg-blue-50 text-blue-700 font-extrabold text-[10px] rounded-md border border-blue-200/80 flex items-center gap-1">
                                <Building2 className="w-2.5 h-2.5 text-blue-600" />
                                {lead.branch.name}
                              </span>
                            )}

                            {isInstagram ? (
                              <span className="px-2 py-0.5 bg-gradient-to-r from-pink-50 to-rose-50 text-rose-600 font-bold text-[10px] rounded-md border border-rose-200/80 flex items-center gap-1">
                                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                                Instagram Ads
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 bg-slate-100 text-slate-600 font-medium text-[10px] rounded-md border border-slate-200">
                                {lead.source || "Qo'lda kiritildi"}
                              </span>
                            )}

                            {lead.campaignName && (
                              <span className="px-2 py-0.5 bg-violet-50 text-violet-700 font-semibold text-[10px] rounded-md border border-violet-200 flex items-center gap-1 max-w-full" title={`Kampaniya: ${lead.campaignName}${lead.adName ? `\nReklama: ${lead.adName}` : ''}`}>
                                <Megaphone className="w-2.5 h-2.5 shrink-0" />
                                <span className="truncate">{lead.campaignName}</span>
                              </span>
                            )}

                            {displayRegion && (
                              <span className="px-2 py-0.5 bg-slate-50 text-slate-600 font-semibold text-[10px] rounded-md border border-slate-200 flex items-center gap-1">
                                <MapPin className="w-2.5 h-2.5 text-slate-400" />
                                {displayRegion}
                              </span>
                            )}

                            {(() => {
                              const rem = getNextCallReminderInfo(lead.nextCallDate);
                              if (!rem) return null;
                              const badgeClass = rem.status === 'tomorrow'
                                ? 'bg-amber-100 text-amber-800 border-amber-300'
                                : rem.isDue
                                  ? 'bg-rose-100 text-rose-700 border-rose-300'
                                  : 'bg-indigo-50 text-indigo-700 border-indigo-200';
                              return (
                                <span
                                  className={`px-2 py-0.5 font-extrabold text-[10px] rounded-md border flex items-center gap-1 ${badgeClass}`}
                                  title={lead.nextCallNote ? `Eslatma: ${lead.nextCallNote}` : `Keyingi qo'ng'iroq: ${rem.dateStr}`}
                                >
                                  <Bell className="w-2.5 h-2.5 shrink-0" />
                                  {rem.dateStr} ({rem.status === 'tomorrow' ? 'Ertaga' : rem.status === 'today' ? 'Bugun' : rem.status === 'overdue' ? "O'tgan" : rem.label})
                                </span>
                              );
                            })()}
                          </div>

                          {/* Revenue & Quick Stage Select */}
                          <div className="pl-1.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-1.5 text-xs">
                            <span className="font-extrabold text-emerald-600 text-xs truncate">
                              {lead.revenue > 0 ? `${Number(lead.revenue).toLocaleString()} so'm` : "0 so\'m"}
                            </span>

                            <select
                              value={lead.stage}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => moveLeadStage(lead.id || lead.dbId, e.target.value)}
                              className="bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg px-1.5 py-0.5 text-[11px] focus:outline-none focus:border-blue-500 font-bold transition-colors cursor-pointer shrink-0 max-w-[125px]"
                            >
                              {stages.map(s => (
                                <option key={s.key} value={s.key}>{s.label}</option>
                              ))}
                            </select>
                          </div>

                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      )}

      {/* amoCRM SIGNATURE 2-COLUMN LEAD DETAIL MODAL */}
      {activeLeadModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-5xl h-[88vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            
            {/* Modal Header Bar */}
            <div className="p-4 sm:p-5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-500 text-white font-black text-sm flex items-center justify-center shadow-xs">
                  {getInitials(activeLeadModal.name)}
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                    {cleanText(activeLeadModal.name, 'Yangi Mijoz')}
                    <span className="px-2 py-0.5 rounded-lg text-xs font-mono font-bold bg-blue-50 text-blue-700 border border-blue-200">
                      {activeLeadModal.id}
                    </span>
                  </h2>
                  <p className="text-xs text-slate-500 font-mono font-semibold">{formatPhone(activeLeadModal.phone)}</p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={activeLeadModal.stage}
                  onChange={(e) => moveLeadStage(activeLeadModal.id || activeLeadModal.dbId, e.target.value)}
                  className="bg-white text-blue-700 font-bold border border-blue-300 rounded-xl px-3 py-1.5 text-xs focus:outline-none shadow-2xs"
                >
                  {stages.map(s => (
                    <option key={s.key} value={s.key}>{s.label}</option>
                  ))}
                </select>

                <button
                  onClick={() => setActiveLeadModal(null)}
                  className="w-8 h-8 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-600 flex items-center justify-center font-bold"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* 2-COLUMN BODY */}
            <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 overflow-hidden">
              
              {/* LEFT COLUMN: LEAD ATTRIBUTES & CONTACT */}
              <div className="lg:col-span-5 p-6 border-r border-slate-200 space-y-5 overflow-y-auto bg-slate-50/60">
                
                <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
                  <div>
                    <p className="text-xs text-slate-400 font-bold uppercase tracking-wider">Telefon Raqami</p>
                    <p className="text-base font-extrabold text-emerald-600 font-mono mt-0.5">{formatPhone(activeLeadModal.phone)}</p>
                  </div>
                  <button
                    onClick={() => handleStartCall(activeLeadModal.phone)}
                    className="px-4 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold rounded-xl shadow-xs flex items-center gap-1.5 active:scale-95 transition-all"
                  >
                    <PhoneCall className="w-4 h-4" /> Chaqirish
                  </button>
                </div>

                <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3 text-xs">
                  <h4 className="font-extrabold text-slate-400 uppercase tracking-wider text-[11px]">Bitim Ma'lumotlari</h4>
                  
                  <div className={`py-2 border-b border-slate-100 font-semibold ${editingCreatedAt ? 'flex flex-col gap-2' : 'flex items-center justify-between gap-2'}`}>
                    <span className="text-slate-500 shrink-0">Qo'shilgan sana:</span>
                    {editingCreatedAt ? (
                      <div className="flex items-center gap-1.5 w-full">
                        <input
                          type="datetime-local"
                          value={createdAtInput}
                          onChange={(e) => setCreatedAtInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleSaveCreatedAt();
                            } else if (e.key === 'Escape') {
                              setEditingCreatedAt(false);
                            }
                          }}
                          className="flex-1 min-w-0 bg-slate-50 border border-blue-300 rounded-lg px-2 py-1.5 text-[11px] font-mono text-slate-800 focus:outline-none focus:border-blue-500"
                        />
                        <button
                          type="button"
                          onClick={handleSaveCreatedAt}
                          disabled={isSavingCreatedAt}
                          className="p-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white disabled:opacity-50 shrink-0"
                          title="Saqlash"
                        >
                          {isSavingCreatedAt ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingCreatedAt(false)}
                          disabled={isSavingCreatedAt}
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 shrink-0"
                          title="Bekor qilish"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <span className="font-bold text-slate-800 flex items-center gap-1.5 font-mono">
                        <Calendar className="w-3 h-3 text-blue-600" />
                        {formatLeadDate(activeLeadModal.rawCreatedAt || activeLeadModal.createdAt) || 'Bugun'} {formatLeadTime(activeLeadModal.rawCreatedAt || activeLeadModal.createdAt)}
                        <button
                          type="button"
                          onClick={() => {
                            setCreatedAtInput(toDatetimeLocalValue(activeLeadModal.rawCreatedAt || activeLeadModal.createdAt));
                            setEditingCreatedAt(true);
                          }}
                          className="p-1 rounded-md text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors"
                          title="Sanani tahrirlash"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                      </span>
                    )}
                  </div>

                  <div className="flex justify-between py-2 border-b border-slate-100 font-semibold">
                    <span className="text-slate-500">Bosqich (Stage):</span>
                    <span className="font-bold text-blue-600">
                      {stages.find(s => s.key === activeLeadModal.stage)?.label || activeLeadModal.stage}
                    </span>
                  </div>

                  <div className="flex justify-between py-2 border-b border-slate-100 font-semibold">
                    <span className="text-slate-500">Manba:</span>
                    <span className="font-bold text-slate-800">{activeLeadModal.source || 'Instagram Ads'}</span>
                  </div>

                  {activeLeadModal.campaignName && (
                    <div className="flex justify-between gap-3 py-2 border-b border-slate-100 font-semibold">
                      <span className="text-slate-500 shrink-0">Kampaniya:</span>
                      <span className="font-bold text-violet-700 text-right break-words min-w-0">
                        {activeLeadModal.campaignName}
                        {activeLeadModal.adName && <span className="block text-[11px] font-medium text-slate-500">{activeLeadModal.adName}</span>}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between py-2 border-b border-slate-100 font-semibold">
                    <span className="text-slate-500 flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-blue-600" /> Mijoz borgan filial:
                    </span>
                    <select
                      value={activeLeadModal.branchId || activeLeadModal.branch?.id || ''}
                      onChange={(e) => handleBranchChange(e.target.value)}
                      className="bg-slate-50 hover:bg-white border border-slate-200 focus:border-blue-500 text-slate-800 font-bold rounded-xl px-2.5 py-1 text-xs focus:outline-none transition-all shadow-2xs cursor-pointer max-w-[170px]"
                    >
                      <option value="">Filial tanlanmagan</option>
                      {branches.map(b => (
                        <option key={b.id} value={b.id}>{b.name}</option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center justify-between py-2 font-semibold">
                    <span className="text-slate-500">Taxminiy Summa:</span>
                    <div className="flex items-center gap-1.5">
                      <div className="relative flex items-center">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={revenueInput ? Number(revenueInput).toLocaleString() : ''}
                          onChange={(e) => handleRevenueChange(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleSaveRevenue();
                            }
                          }}
                          onBlur={handleSaveRevenue}
                          placeholder="0"
                          className="w-36 px-2.5 py-1 text-right font-extrabold text-emerald-600 bg-emerald-50/70 hover:bg-emerald-50 focus:bg-white border border-emerald-300 focus:border-emerald-500 rounded-xl text-xs focus:outline-none transition-all shadow-2xs"
                        />
                        <span className="ml-1 text-xs font-bold text-slate-500">so'm</span>
                      </div>
                      <button
                        type="button"
                        onClick={handleSaveRevenue}
                        disabled={isSavingRevenue || Number(revenueInput || 0) === Number(activeLeadModal.revenue || 0)}
                        className="p-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-30 text-white rounded-lg transition-all shadow-2xs cursor-pointer disabled:cursor-not-allowed"
                        title="Summani saqlash"
                      >
                        {isSavingRevenue ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Keyingi qo'ng'iroq sanasi (1 kun oldin eslatma) */}
                  <div className="pt-2.5 border-t border-slate-100 space-y-2 font-semibold">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 flex items-center gap-1.5">
                        <BellRing className="w-3.5 h-3.5 text-amber-500" /> Keyingi qo'ng'iroq sanasi:
                      </span>
                      {activeLeadModal.nextCallDate && (
                        <button
                          type="button"
                          onClick={() => handleSaveNextCall({ clear: true })}
                          disabled={isSavingNextCall}
                          className="text-[10px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded-md transition-colors"
                          title="Qo'ng'iroq qilindi, eslatmani yopish"
                        >
                          ✓ Bajarildi
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <input
                        type="date"
                        value={nextCallDateInput}
                        onChange={(e) => setNextCallDateInput(e.target.value)}
                        className="flex-1 min-w-0 bg-amber-50/50 border border-amber-300 focus:border-amber-500 focus:bg-white rounded-xl px-2.5 py-1.5 text-xs font-mono font-bold text-slate-800 focus:outline-none transition-all"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveNextCall()}
                        disabled={isSavingNextCall || (nextCallDateInput === toDateInputValue(activeLeadModal.nextCallDate) && nextCallNoteInput.trim() === (activeLeadModal.nextCallNote || ''))}
                        className="p-1.5 bg-amber-500 hover:bg-amber-600 disabled:opacity-30 text-white rounded-lg transition-all shadow-2xs shrink-0"
                        title="Eslatma sanasini saqlash"
                      >
                        {isSavingNextCall ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                      </button>
                    </div>

                    <input
                      type="text"
                      value={nextCallNoteInput}
                      onChange={(e) => setNextCallNoteInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveNextCall();
                        }
                      }}
                      placeholder="Eslatma izohi (masalan: 20-yanvar kelmoqchi)..."
                      className="w-full bg-slate-50 border border-slate-200 focus:border-amber-400 focus:bg-white rounded-xl px-2.5 py-1.5 text-[11px] text-slate-700 focus:outline-none"
                    />
                    <p className="text-[10px] text-slate-400 font-normal">
                      Belgilangan sanadan 1 kun oldin CRM'da eslatma chiqadi.
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <h4 className="font-extrabold text-xs text-slate-400 uppercase tracking-wider">Talab va Izohlar</h4>
                  <div className="p-3.5 bg-white rounded-2xl border border-slate-200 text-xs text-slate-700 font-medium whitespace-pre-line shadow-2xs">
                    {cleanText(activeLeadModal.notes, "Izoh mavjud emas")}
                  </div>
                </div>
              </div>

              {/* RIGHT COLUMN: TIMELINE & RECORDINGS */}
              <div className="lg:col-span-7 flex flex-col h-full bg-white">
                <div className="flex-1 p-6 overflow-y-auto space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <h4 className="font-extrabold text-xs text-slate-700 uppercase tracking-wider flex items-center gap-2">
                      <Headset className="w-4 h-4 text-blue-600" />
                      Mijoz Bilan Barcha Suhbatlar & Ovoz Yozuvlari
                    </h4>
                    <span className="text-[10px] bg-blue-50 text-blue-600 font-bold px-2 py-0.5 rounded-lg border border-blue-200">
                      {modalRecordings.length} ta suhbat
                    </span>
                  </div>

                  {/* ALL AUDIO RECORDINGS LIST */}
                  {loadingRecordings ? (
                    <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 text-center text-xs text-slate-500 font-bold flex items-center justify-center gap-2">
                      <RefreshCw className="w-4 h-4 text-blue-600 animate-spin" /> Audio yozuvlar yuklanmoqda...
                    </div>
                  ) : modalRecordings.length > 0 ? (
                    <div className="space-y-3">
                      {modalRecordings.map((rec, idx) => {
                        // Extract date & time from filename out-YYYYMMDD-HHMMSS-...
                        const match = rec.filename.match(/out-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/);
                        const formattedDate = match ? `${match[1]}-${match[2]}-${match[3]} ${match[4]}:${match[5]}:${match[6]}` : rec.filename;
                        
                        return (
                          <div key={idx} className="p-4 bg-gradient-to-r from-blue-50/50 to-indigo-50/30 rounded-2xl border border-blue-200/80 space-y-2.5 shadow-xs">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-extrabold text-slate-900 flex items-center gap-2">
                                <span className="w-6 h-6 rounded-lg bg-blue-600 text-white flex items-center justify-center text-[10px] font-black">
                                  #{modalRecordings.length - idx}
                                </span>
                                Suhbat yozuvi
                              </span>
                              <span className="text-[11px] font-mono font-bold text-slate-500 bg-white dark:bg-slate-800 px-2.5 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700">
                                📅 {formattedDate}
                              </span>
                            </div>

                            <CustomAudioPlayer src={rec.url} className="w-full" />
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 text-center text-slate-400 text-xs">
                      Hozircha ushbu mijoz bilan audio yozuv mavjud emas
                    </div>
                  )}

                  {/* TIMELINE & OPERATOR NOTES */}
                  <div className="pt-2 space-y-3">
                    <h5 className="font-extrabold text-xs text-slate-400 uppercase tracking-wider">Izohlar va O'zgarishlar Tarixi</h5>
                    {(activeLeadModal.timeline || []).length === 0 ? (
                      <p className="text-xs text-slate-400 text-center py-3">Hozircha qo'shimcha izohlar yo'q</p>
                    ) : (
                      activeLeadModal.timeline.map((item) => (
                        <div key={item.id} className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 flex justify-between items-center text-xs">
                          <span className="font-semibold text-slate-700 flex items-center gap-2">
                            <MessageSquare className="w-3.5 h-3.5 text-blue-500" />
                            {item.text}
                          </span>
                          <span className="text-[10px] text-slate-400 font-mono">{item.time}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <form onSubmit={handleAddNote} className="p-4 bg-slate-50 border-t border-slate-200 flex items-center gap-2.5">
                  <input
                    type="text"
                    placeholder="Mijoz haqida yangi izoh yozing..."
                    value={newNoteText}
                    onChange={(e) => setNewNoteText(e.target.value)}
                    className="flex-1 bg-white border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-900 focus:outline-none focus:border-blue-500 font-medium shadow-2xs"
                  />
                  <button
                    type="submit"
                    className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-xl shadow-xs flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-50"
                    disabled={loading || isSavingCreatedAt}
                  >
                    {(loading || isSavingCreatedAt) ? <Loader2 className="w-5 h-5 animate-spin mx-auto" /> : 'Saqlash'}
                  </button>
                </form>
              </div>

            </div>

          </div>
        </div>
      )}

      {/* CREATE NEW LEAD MODAL */}
      {showAddLeadModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 w-full max-w-md border border-slate-200 shadow-2xl space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex justify-between items-center pb-3 border-b border-slate-100">
              <h3 className="font-extrabold text-slate-900 text-base">Yangi Lid Kiritish</h3>
              <button onClick={() => setShowAddLeadModal(false)} className="text-slate-400 hover:text-slate-700 font-bold">✕</button>
            </div>

            <form onSubmit={handleCreateLead} className="space-y-3.5 text-xs">
              <div>
                <label className="text-slate-700 font-bold">Mijoz Ismi *</label>
                <input
                  type="text"
                  required
                  placeholder="Masalan: Sardor Rustamov"
                  value={newLeadForm.name}
                  onChange={(e) => setNewLeadForm({ ...newLeadForm, name: e.target.value })}
                  className="w-full mt-1 p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 font-semibold focus:outline-none focus:border-blue-500 focus:bg-white transition-colors"
                />
              </div>

              <div>
                <label className="text-slate-700 font-bold">Telefon Raqami <span className="text-slate-400 font-normal">(ixtiyoriy)</span></label>
                <input
                  type="text"
                  placeholder="+998 90 123 45 67"
                  value={newLeadForm.phone}
                  onChange={(e) => setNewLeadForm({ ...newLeadForm, phone: e.target.value })}
                  className="w-full mt-1 p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 font-mono font-bold focus:outline-none focus:border-blue-500 focus:bg-white transition-colors"
                />
              </div>

              <div>
                <label className="text-slate-700 font-bold">Qaysi Filialga? <span className="text-slate-400 font-normal">(ixtiyoriy)</span></label>
                <select
                  value={newLeadForm.branchId || ''}
                  onChange={(e) => setNewLeadForm({ ...newLeadForm, branchId: e.target.value })}
                  className="w-full mt-1 p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 font-bold focus:outline-none focus:border-blue-500 focus:bg-white transition-colors cursor-pointer"
                >
                  <option value="">Filial tanlanmagan</option>
                  {branches.map(b => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-slate-700 font-bold">Qaysi Bosqichga Tushsin?</label>
                <select
                  value={targetStageForNewLead}
                  onChange={(e) => setTargetStageForNewLead(e.target.value)}
                  className="w-full mt-1 p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 font-bold focus:outline-none focus:border-blue-500 focus:bg-white transition-colors cursor-pointer"
                >
                  {stages.map(s => (
                    <option key={s.key} value={s.key}>{s.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-slate-700 font-bold">Izoh</label>
                <textarea
                  rows="3"
                  placeholder="Mijoz qiziqishi haqida qo'shimcha ma'lumot..."
                  value={newLeadForm.notes}
                  onChange={(e) => setNewLeadForm({ ...newLeadForm, notes: e.target.value })}
                  className="w-full mt-1 p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-900 font-medium focus:outline-none focus:border-blue-500 focus:bg-white transition-colors"
                />
              </div>

              <div className="pt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddLeadModal(false)}
                  className="px-4 py-2 bg-slate-100 text-slate-700 font-bold rounded-xl hover:bg-slate-200 transition-colors"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-extrabold rounded-xl shadow-md active:scale-95 transition-all"
                >
                  Lidni Saqlash
                </button>
              </div>
            </form>
          </div>
        </div>
      )}



      {/* BOTTOM FLOATING DIALING BAR */}
      <div className="bg-white/95 backdrop-blur-md border-t border-slate-200 p-3 pb-5 sm:px-6 sm:py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 fixed bottom-0 left-0 lg:left-64 right-0 z-30 shadow-lg">
        <div className="flex items-center gap-2 flex-1 w-full sm:w-auto sm:max-w-xl">
          <input
            type="text"
            placeholder="Raqam terish..."
            value={dialNumber}
            onChange={(e) => setDialNumber(e.target.value)}
            className="flex-1 min-w-0 bg-slate-50 border border-slate-200 rounded-xl px-3 sm:px-4 py-2 sm:py-2 text-xs sm:text-sm text-slate-900 font-mono font-bold placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:bg-white transition-all"
          />
          <button
            onClick={() => setSoftphoneOpen(!softphoneOpen)}
            className={`p-2 border rounded-xl transition-all shrink-0 ${
              softphoneOpen ? 'bg-blue-600 text-white border-blue-600 shadow' : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
            }`}
            title="Keypad Grid"
          >
            <Grid className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </div>

        <div className="w-full sm:w-auto shrink-0">
          {inCall ? (
            <button
              onClick={endCall}
              className="w-full sm:w-auto justify-center px-4 sm:px-5 py-2.5 sm:py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs sm:text-sm rounded-xl shadow flex items-center gap-2 active:scale-95 transition-all"
            >
              <PhoneOff className="w-4 h-4 shrink-0" /> <span className="truncate">Tugatish ({formatTimer(callTimer)})</span>
            </button>
          ) : (
            <button
              onClick={() => makeCall(dialNumber)}
              className="w-full sm:w-auto justify-center px-4 sm:px-6 py-2.5 sm:py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs sm:text-sm rounded-xl shadow-md flex items-center gap-2 active:scale-95 transition-all"
            >
              <PhoneCall className="w-4 h-4 shrink-0" /> <span className="truncate">Qo'ng'iroq qilish</span>
            </button>
          )}
        </div>
      </div>

    </div>
  );
}
