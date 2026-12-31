import { useState, useEffect, useMemo, useRef } from 'react';

import toast from 'react-hot-toast';
import api from '../../lib/api';
import { useAuth } from '../../contexts/AuthContext';
import { format } from 'date-fns';
import { 
  WalletCards, 
  Plus, 
  Inbox, 
  Calendar as CalendarIcon, 
  Building2, 
  Tag, 
  ArrowUp,
  ArrowDown,
  X,
  CalendarRange,
  Sun,
  Moon,
  Clock,
  PieChart as PieIcon,
  TrendingDown,
  Briefcase,
  Building,
  ShieldCheck,
  CreditCard,
  Receipt,
  Pencil,
  Landmark,
  Loader2,
  TrendingUp,
  Target,
  Users,
  DollarSign,
  Megaphone,
  BarChart3,
  Sparkles,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  Check,
  Trash2 } from 'lucide-react';

import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';
import { formatNumberInput, parseNumberInput } from '../../lib/formatters';

const CATEGORY_COLORS = [
  '#f43f5e', // rose-500
  '#8b5cf6', // purple-500
  '#3b82f6', // blue-500
  '#10b981', // emerald-500
  '#f59e0b', // amber-500
  '#06b6d4', // cyan-500
  '#ec4899', // pink-500
  '#6366f1', // indigo-500
  '#64748b'  // slate-500
];

const BRANCH_ONLY_KEYWORDS = ['oziq', 'tozalik', 'telekom', 'remont', 'pastel', 'kunlik', 'nonushta', 'gigenik', 'gigiyena', 'inkassatsiya'];
const COMPANY_ONLY_KEYWORDS = [
  'soliq', 'solig', 'inps', 'qqs', 'ндс',
  'marketing', 'reklama',
  'bosh ofis', 'it va server', 'server',
  'buxgalteriya', 'бухгалтерия',
  "qo'riqlash", 'охраны',
  'turistik', 'тур. сбор', 'turizm',
];

export default function ExpensesPage() {

  const { user } = useAuth();
  const [expenses, setExpenses] = useState([]);
  const [categories, setCategories] = useState([]);
  const [branches, setBranches] = useState([]);
  const [loading, setLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [showAddCategoryModal, setShowAddCategoryModal] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [addingCategory, setAddingCategory] = useState(false);
  const [activeShift, setActiveShift] = useState(null);
  
  const todayStr = new Date().toISOString().split('T')[0];
  const isOwner = user?.role === 'owner' || user?.role === 'superadmin';

  // Owner uchun 2 ta Tab: 'branch' (Filial xarajatlari) va 'company' (Kompaniya xarajatlari)
  const [activeTab, setActiveTab] = useState('branch');

  // Company Expenses State (UI Phase)
  const [companyExpenses, setCompanyExpenses] = useState([]);
  const [companyPreset, setCompanyPreset] = useState('all');
  const [companyStartDate, setCompanyStartDate] = useState('');
  const [companyEndDate, setCompanyEndDate] = useState('');
  const [companyBranchFilter, setCompanyBranchFilter] = useState('all');
  const [companyCategoryFilter, setCompanyCategoryFilter] = useState('all');

  // Marketing ROI State
  const [marketingRoiData, setMarketingRoiData] = useState(null);
  const [loadingRoi, setLoadingRoi] = useState(false);
  const [roiStartDate, setRoiStartDate] = useState(() => {
    const d = new Date();
    return format(new Date(d.getFullYear(), d.getMonth(), 1), 'yyyy-MM-dd');
  });
  const [roiEndDate, setRoiEndDate] = useState(todayStr);

  // Admin uchun default Bugungi sana; Owner uchun default bo'sh (2-bosqichli)
  const [startDate, setStartDate] = useState(isOwner ? '' : todayStr);
  const [endDate, setEndDate] = useState(isOwner ? '' : todayStr);
  const [selectedBranch, setSelectedBranch] = useState(''); // Default empty
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [categoryBreakdown, setCategoryBreakdown] = useState({});

  // Sorting
  const [sortOrder, setSortOrder] = useState('desc'); // 'desc' or 'asc'

  // Form State & Editing State
  const [editingExpense, setEditingExpense] = useState(null);
  const [form, setForm] = useState({ 
    categoryId: '', 
    branchId: '', 
    paymentSource: 'cash', // 'cash', 'bank', 'transfer'
    amount: '', 
    description: '',
    expenseDate: todayStr
  });
  const [submitting, setSubmitting] = useState(false);

  // Custom Category Tree Dropdown State
  const [categoryDropdownOpen, setCategoryDropdownOpen] = useState(false);
  const [taxTreeOpen, setTaxTreeOpen] = useState(false);
  const [kommunalTreeOpen, setKommunalTreeOpen] = useState(false);
  const categoryDropdownRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (categoryDropdownRef.current && !categoryDropdownRef.current.contains(e.target)) {
        setCategoryDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const isTaxCategory = (name) => {
    const lower = (name || '').toLowerCase();
    return lower.includes('soliq') || lower.includes('solig') || lower.includes('inps');
  };

  const isKommunalSubCategory = (name) => {
    const lower = (name || '').toLowerCase();
    return (
      lower.includes('elektr') ||
      lower.includes('gaz') ||
      lower.includes('issiqlik') ||
      lower.includes('suv') ||
      lower.includes('chiqindi') ||
      lower.includes('musor') ||
      lower.includes('musr')
    );
  };

  const isGenericKommunalCategory = (name) => {
    const lower = (name || '').toLowerCase().trim();
    return lower === "kommunal to'lovlar" || lower === 'kommunal';
  };

  // Modal oynada ko'rsatiladigan turkumlar: Ownerga hammasi, Admin/Direktorga faqat filialga tegishli turkumlar
  const modalCategories = useMemo(() => {
    if (isOwner) {
      return categories;
    }
    return categories.filter(c => {
      const lower = c.name.toLowerCase();
      return !COMPANY_ONLY_KEYWORDS.some(kw => lower.includes(kw));
    });
  }, [categories, isOwner]);

  // Soliq va Kommunal xarajatlarini alohida tree guruhlarga ajratish
  const { regularCategories, taxCategories, kommunalCategories } = useMemo(() => {
    const regular = [];
    const tax = [];
    const kommunal = [];
    modalCategories.forEach(c => {
      if (isTaxCategory(c.name)) {
        tax.push(c);
      } else if (isKommunalSubCategory(c.name)) {
        kommunal.push(c);
      } else if (isGenericKommunalCategory(c.name)) {
        // Admin/direktorlar adashib umumiy "Kommunal to'lovlar" ni tanlamasligi uchun yashiriladi
      } else {
        regular.push(c);
      }
    });
    return { regularCategories: regular, taxCategories: tax, kommunalCategories: kommunal };
  }, [modalCategories]);

  const selectedCategoryObj = useMemo(() => {
    return categories.find(c => String(c.id) === String(form.categoryId));
  }, [categories, form.categoryId]);

  const selectedCategoryDisplayName = useMemo(() => {
    if (!selectedCategoryObj) return null;
    if (isTaxCategory(selectedCategoryObj.name)) {
      return `Soliq xarajatlari → ${selectedCategoryObj.name}`;
    }
    if (isKommunalSubCategory(selectedCategoryObj.name)) {
      return `Kommunal to'lovlar → ${selectedCategoryObj.name}`;
    }
    return selectedCategoryObj.name;
  }, [selectedCategoryObj]);

  // Filial xarajatlari sahifasidagi kategoriya filtri: Ownerga hammasi, Admin/Direktorga ruxsat etilganlar
  const branchFilterCategories = useMemo(() => {
    if (isOwner) return categories;
    return categories.filter(c => {
      const lower = c.name.toLowerCase();
      return !COMPANY_ONLY_KEYWORDS.some(kw => lower.includes(kw));
    });
  }, [categories, isOwner]);

  const handleOpenAdd = () => {
    setEditingExpense(null);
    setCategoryDropdownOpen(false);
    setTaxTreeOpen(false);
    setKommunalTreeOpen(false);
    setForm({
      categoryId: '',
      branchId: selectedBranch && selectedBranch !== 'all' ? selectedBranch : '',
      paymentSource: 'cash',
      amount: '',
      description: '',
      expenseDate: todayStr
    });
    setShowForm(true);
  };

  const handleOpenAddMarketing = () => {
    setEditingExpense(null);
    setCategoryDropdownOpen(false);
    setTaxTreeOpen(false);
    const marketingCat = categories.find(c => 
      c.name.toLowerCase().includes('marketing') || c.name.toLowerCase().includes('reklama')
    );
    setForm({
      categoryId: marketingCat ? marketingCat.id : '',
      branchId: 'company',
      paymentSource: 'bank',
      amount: '',
      description: 'Meta Ads target xarajati',
      expenseDate: todayStr
    });
    setShowForm(true);
  };

  const handleOpenAddCompany = () => {
    setEditingExpense(null);
    setCategoryDropdownOpen(false);
    setTaxTreeOpen(false);
    setForm({
      categoryId: '',
      branchId: 'company',
      paymentSource: 'bank',
      amount: '',
      description: '',
      expenseDate: todayStr
    });
    setShowForm(true);
  };


  const handleSetRoiPreset = (preset) => {
    const now = new Date();
    if (preset === 'thisMonth') {
      setRoiStartDate(format(new Date(now.getFullYear(), now.getMonth(), 1), 'yyyy-MM-dd'));
      setRoiEndDate(todayStr);
    } else if (preset === 'lastMonth') {
      const firstDayPrevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const lastDayPrevMonth = new Date(now.getFullYear(), now.getMonth(), 0);
      setRoiStartDate(format(firstDayPrevMonth, 'yyyy-MM-dd'));
      setRoiEndDate(format(lastDayPrevMonth, 'yyyy-MM-dd'));
    } else if (preset === 'last30Days') {
      const d = new Date();
      d.setDate(d.getDate() - 30);
      setRoiStartDate(format(d, 'yyyy-MM-dd'));
      setRoiEndDate(todayStr);
    }
  };

  const handleOpenEdit = (expense) => {
    setEditingExpense(expense);
    setCategoryDropdownOpen(false);
    setTaxTreeOpen(Boolean(expense.category?.name && isTaxCategory(expense.category.name)));
    const expDate = expense.expenseDate ? new Date(expense.expenseDate).toISOString().split('T')[0] : todayStr;
    setForm({
      categoryId: expense.categoryId || '',
      branchId: expense.branchId ? String(expense.branchId) : (expense.isCompanyExpense ? 'company' : ''),
      paymentSource: expense.paymentSource || 'cash',
      amount: String(expense.amount || ''),
      description: expense.description || '',
      expenseDate: expDate
    });
    setShowForm(true);
  };

  useEffect(() => {
    fetchInitialData();
  }, []);

  const handleSetCompanyPreset = (preset) => {
    setCompanyPreset(preset);
    const now = new Date();
    if (preset === 'today') {
      setCompanyStartDate(todayStr);
      setCompanyEndDate(todayStr);
    } else if (preset === 'thisMonth') {
      setCompanyStartDate(format(new Date(now.getFullYear(), now.getMonth(), 1), 'yyyy-MM-dd'));
      setCompanyEndDate(todayStr);
    } else if (preset === 'lastMonth') {
      const firstDayPrevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const lastDayPrevMonth = new Date(now.getFullYear(), now.getMonth(), 0);
      setCompanyStartDate(format(firstDayPrevMonth, 'yyyy-MM-dd'));
      setCompanyEndDate(format(lastDayPrevMonth, 'yyyy-MM-dd'));
    } else if (preset === 'all') {
      setCompanyStartDate('');
      setCompanyEndDate('');
    }
  };

  const handleDeleteCompanyExpense = async (id) => {
    if (!window.confirm('Haqiqatan ham bu kompaniya xarajatini o\'chirmoqchimisiz?')) return;
    try {
      await api.delete(`/expenses/${id}`);
      toast.success('Xarajat o\'chirildi');
      fetchCompanyExpenses();
    } catch (err) {
      toast.error('O\'chirishda xatolik yuz berdi');
    }
  };

  useEffect(() => {
    if (isOwner && activeTab === 'company') {
      fetchCompanyExpenses();
    }
  }, [activeTab, companyStartDate, companyEndDate, companyBranchFilter, companyCategoryFilter]);

  useEffect(() => {
    if (isOwner && activeTab === 'marketing_roi') {
      fetchMarketingRoi();
    }
  }, [activeTab, roiStartDate, roiEndDate]);

  const fetchMarketingRoi = async () => {
    try {
      setLoadingRoi(true);
      const res = await api.get('/expenses/marketing-roi', {
        params: {
          startDate: roiStartDate,
          endDate: roiEndDate
        }
      });
      if (res.data?.success) {
        setMarketingRoiData(res.data.data);
      }
    } catch (err) {
      console.error('Error fetching marketing ROI:', err);
      toast.error('Marketing ROI ma\'lumotlarini yuklashda xatolik');
    } finally {
      setLoadingRoi(false);
    }
  };

  const fetchCompanyExpenses = async () => {
    try {
      setLoading(true);
      const params = {
        isCompanyExpense: 'true'
      };
      if (companyStartDate) params.startDate = companyStartDate;
      if (companyEndDate) params.endDate = companyEndDate;
      if (companyBranchFilter && companyBranchFilter !== 'all') {
        params.branchId = companyBranchFilter;
      }
      if (companyCategoryFilter && companyCategoryFilter !== 'all') {
        params.categoryId = companyCategoryFilter;
      }
      const res = await api.get('/expenses', { params });
      if (res.data?.success) {
        setCompanyExpenses(res.data.data || []);
      }
    } catch (err) {
      console.error('Error fetching company expenses:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isOwner && user) {
      setStartDate(todayStr);
      setEndDate(todayStr);
    }
  }, [user]);

  const isDateSelected = Boolean(startDate && endDate);
  const isBranchSelected = isOwner ? Boolean(selectedBranch) : true;
  const canFetch = isDateSelected && isBranchSelected;

  useEffect(() => {
    if (!canFetch) {
      setExpenses([]);
      setCategoryBreakdown({});
      setLoading(false);
      return;
    }
    fetchExpenses();
  }, [startDate, endDate, selectedBranch, selectedCategory]);

  const fetchInitialData = async () => {
    try {
      const promises = [
        api.get('/expense-categories'),
        isOwner ? Promise.resolve({ data: { data: null } }) : api.get('/shifts/my/active').catch(() => ({ data: { data: null } }))
      ];
      if (isOwner) {
        promises.push(api.get('/branches'));
      }

      const results = await Promise.all(promises);
      const catRes = results[0];
      const shiftRes = results[1];

      setCategories(catRes.data?.data || []);
      if (catRes.data?.data?.length > 0) {
        setForm(prev => ({ ...prev, categoryId: catRes.data.data[0].id }));
      }
      setActiveShift(shiftRes.data?.data);

      if (isOwner && results[2]) {
        setBranches(results[2].data?.data || []);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const fetchExpenses = async () => {
    if (!canFetch) return;

    try {
      setLoading(true);
      const params = {
        startDate: startDate,
        endDate: endDate,
        branchId: selectedBranch !== 'all' ? selectedBranch : undefined,
        categoryId: selectedCategory !== 'all' ? selectedCategory : undefined,
        isCompanyExpense: 'false'
      };


      const res = await api.get('/expenses', { params });
      if (res.data?.success) {
        setExpenses(res.data.data || []);
        setCategoryBreakdown(res.data.categoryBreakdown || {});
      }
    } catch (err) {
      console.error('Error fetching expenses:', err);
      toast.error('Xarajatlarni yuklashda xatolik');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;

    if (user?.role === 'admin' && !activeShift) {
      toast.error('Avval smena boshlang!');
      return;
    }

    const parsedAmount = parseFloat(parseNumberInput(form.amount));
    if (!parsedAmount || parsedAmount <= 0) {
      toast.error('Summa kiriting!');
      return;
    }
    if (!form.categoryId) {
      toast.error('Kategoriyani tanlang!');
      return;
    }
    setSubmitting(true);
    try {
      const isComp = isOwner && (form.branchId === 'company' || activeTab === 'company' || activeTab === 'marketing_roi');
      const targetBranchId = (form.branchId && form.branchId !== 'company')
        ? parseInt(form.branchId)
        : (user?.branchId || null);

      const payload = {
        categoryId: form.categoryId,
        amount: parsedAmount,
        description: form.description,
        expenseDate: form.expenseDate,
        branchId: targetBranchId,
        shiftId: isComp ? null : activeShift?.id,
        isCompanyExpense: isComp,
        paymentSource: form.paymentSource || 'cash'
      };

      if (editingExpense) {
        await api.put(`/expenses/${editingExpense.id}`, payload);
        toast.success('Xarajat muvaffaqiyatli tahrirlandi!');
      } else {
        await api.post('/expenses', payload);
        toast.success('Xarajat muvaffaqiyatli qo\'shildi!');
      }

      setForm(prev => ({ 
        ...prev, 
        amount: '', 
        description: '',
        expenseDate: todayStr 
      }));
      setEditingExpense(null);
      setShowForm(false);
      if (canFetch) {
        fetchExpenses();
      }
      if (isOwner && activeTab === 'company') {
        fetchCompanyExpenses();
      }
      if (isOwner && activeTab === 'marketing_roi') {
        fetchMarketingRoi();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Xato yuz berdi');
    } finally {
      setSubmitting(false);
    }

  };

  const handleAddCategory = async (e) => {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    try {
      setAddingCategory(true);
      const res = await api.post('/expense-categories', { name: newCategoryName.trim() });
      if (res.data?.success) {
        toast.success(res.data.message || "Yangi turkum qo'shildi");
        setNewCategoryName('');
        setShowAddCategoryModal(false);
        const catRes = await api.get('/expense-categories');
        const updatedCat = catRes.data?.data || [];
        setCategories(updatedCat);
        if (res.data.data?.id) {
          setForm(prev => ({ ...prev, categoryId: res.data.data.id }));
        }
      }
    } catch (err) {
      toast.error(err.response?.data?.message || "Xatolik yuz berdi");
    } finally {
      setAddingCategory(false);
    }
  };

  // Sort expenses by shift effective date
  const sortedExpenses = [...expenses].sort((a, b) => {
    const dateA = new Date(a.effectiveDate || a.expenseDate || a.createdAt).getTime();
    const dateB = new Date(b.effectiveDate || b.expenseDate || b.createdAt).getTime();
    return sortOrder === 'desc' ? dateB - dateA : dateA - dateB;
  });

  const operationalExpenses = sortedExpenses.filter(e => !e.category?.name?.toLowerCase().includes('inkassatsiya'));
  const inkassatsiyaExpensesList = sortedExpenses.filter(e => e.category?.name?.toLowerCase().includes('inkassatsiya'));
  const totalAmount = operationalExpenses.reduce((sum, e) => sum + (e.amount || 0), 0);
  const totalInkassatsiya = inkassatsiyaExpensesList.reduce((sum, e) => sum + (e.amount || 0), 0);

  // Sorted categories by amount descending
  const sortedCategories = Object.entries(categoryBreakdown)
    .filter(([name]) => !name.toLowerCase().includes('inkassatsiya'))
    .map(([name, amount], idx) => ({
      name,
      amount,
      percentage: totalAmount > 0 ? ((amount / totalAmount) * 100).toFixed(1) : '0.0',
      color: CATEGORY_COLORS[idx % CATEGORY_COLORS.length]
    }))
    .sort((a, b) => b.amount - a.amount);

  const chartData = sortedCategories.map(c => ({
    name: c.name,
    value: c.amount,
    color: c.color
  }));

  const CustomTooltip = ({ active, payload }) => {
    if (active && payload && payload.length) {
      const data = payload[0];
      const pct = totalAmount > 0 ? ((data.value / totalAmount) * 100).toFixed(1) : 0;
      return (
        <div className="bg-slate-900 text-white p-2.5 rounded-xl shadow-xl border border-slate-800 text-xs">
          <p className="font-bold flex items-center gap-1.5 mb-1">
            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: data.payload.color }}></span>
            {data.name}
          </p>
          <p className="text-rose-400 font-bold">{data.value.toLocaleString()} so'm</p>
          <p className="text-slate-400 mt-0.5">{pct}% jami xarajatdan</p>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="space-y-6">
      
      {/* 1. Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 bg-rose-500/10 rounded-xl flex items-center justify-center text-rose-500 shadow-xs">
            <WalletCards size={22} />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Xarajatlar</h1>
            <p className="text-slate-500 text-xs">Sana oralig'i va filiallar bo'yicha tahlil</p>
          </div>
        </div>

        <button 
          onClick={() => {
            if (activeTab === 'marketing_roi') {
              handleOpenAddMarketing();
            } else if (activeTab === 'company') {
              handleOpenAddCompany();
            } else {
              handleOpenAdd();
            }
          }} 
          className="btn-primary flex items-center gap-2 text-sm shadow-xs"
        >
          <Plus size={16} /> 
          {activeTab === 'marketing_roi' 
            ? "Marketing xarajati qo'shish" 
            : activeTab === 'company' 
            ? "Kompaniya xarajati qo'shish" 
            : "Xarajat qo'shish"}
        </button>
      </div>

      {/* Single Parent Div - Minimalist Text-Only Tabs */}
      {isOwner && (
        <div className="flex items-center gap-6 border-b border-slate-200/80 pb-1 text-sm font-semibold overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('branch')}
            className={`flex items-center gap-2 pb-2.5 transition-colors relative whitespace-nowrap ${
              activeTab === 'branch'
                ? 'text-rose-600 font-bold border-b-2 border-rose-600 -mb-[5px]'
                : 'text-slate-400 hover:text-slate-700 font-medium'
            }`}
          >
            <Building2 size={17} />
            <span>Filiallar xarajatlari</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('company')}
            className={`flex items-center gap-2 pb-2.5 transition-colors relative whitespace-nowrap ${
              activeTab === 'company'
                ? 'text-indigo-600 font-bold border-b-2 border-indigo-600 -mb-[5px]'
                : 'text-slate-400 hover:text-slate-700 font-medium'
            }`}
          >
            <Briefcase size={17} />
            <span>Boshqaruv kompaniyasi xarajatlari</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('marketing_roi')}
            className={`flex items-center gap-2 pb-2.5 transition-colors relative whitespace-nowrap ${
              activeTab === 'marketing_roi'
                ? 'text-emerald-600 font-bold border-b-2 border-emerald-600 -mb-[5px]'
                : 'text-slate-400 hover:text-slate-700 font-medium'
            }`}
          >
            <TrendingUp size={17} />
            <span>Marketing samaradorligi (ROI)</span>
            <span className="text-[10px] bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded-full font-bold">
              Yangi
            </span>
          </button>
        </div>
      )}

      {/* 2. Branch Expenses View (Default for Admin & Owner Tab 1) */}
      <div className={!isOwner || activeTab === 'branch' ? 'space-y-6 transition-all duration-200' : 'hidden'}>

      {/* 2. Filter Card */}
      <div className="card p-4">
        <div className={`grid grid-cols-1 ${isOwner ? 'md:grid-cols-4' : 'md:grid-cols-3'} gap-4`}>
          
          {/* Step 1: Boshlanish sanasi */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium text-slate-600 flex items-center gap-2">
                {isOwner && <span className="w-5 h-5 rounded-full bg-blue-100 text-blue-700 text-xs font-bold flex items-center justify-center">1</span>}
                <CalendarIcon size={16} /> Boshlanish sanasi
              </label>
              {startDate && (
                <button 
                  onClick={() => setStartDate('')} 
                  className="text-xs text-slate-400 hover:text-rose-500 flex items-center gap-0.5"
                  title="Tozalash"
                >
                  <X size={12} /> tozalash
                </button>
              )}
            </div>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="input-field font-semibold text-slate-800"
            />
          </div>

          {/* Step 1: Tugash sanasi */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium text-slate-600 flex items-center gap-2">
                {isOwner && <span className="w-5 h-5 rounded-full bg-blue-100 text-blue-700 text-xs font-bold flex items-center justify-center">1</span>}
                <CalendarIcon size={16} /> Tugash sanasi
              </label>
              {endDate && (
                <button 
                  onClick={() => setEndDate('')} 
                  className="text-xs text-slate-400 hover:text-rose-500 flex items-center gap-0.5"
                  title="Tozalash"
                >
                  <X size={12} /> tozalash
                </button>
              )}
            </div>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="input-field font-semibold text-slate-800"
            />
          </div>

          {/* Step 2: Filialni tanlang (Owner uchun) */}
          {isOwner && (
            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-600 flex items-center gap-2">
                <span className={`w-5 h-5 rounded-full ${isDateSelected ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-400'} text-xs font-bold flex items-center justify-center`}>2</span>
                <Building2 size={16} /> Filialni tanlang
              </label>
              <select
                className={`input-field font-semibold text-slate-800 ${!isDateSelected ? 'bg-slate-50 border-dashed' : ''}`}
                value={selectedBranch}
                onChange={(e) => setSelectedBranch(e.target.value)}
              >
                <option value="">Filialni tanlang...</option>
                <option value="all">Barcha filiallar</option>
                {branches.map(b => (
                  <option key={b.id} value={b.id.toString()}>{b.name}</option>
                ))}
              </select>
            </div>
          )}

          {/* Kategoriya */}
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-600 flex items-center gap-2">
              <Tag size={16} /> Kategoriya
            </label>
            <select
              className="input-field font-semibold text-slate-800"
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
            >
              <option value="all">Barchasi</option>
              {branchFilterCategories.map(c => {
                const isInk = c.name.toLowerCase().includes('inkassatsiya');
                return (
                  <option key={c.id} value={c.id.toString()}>
                    {isInk ? `${c.name} (Bankka topshirish)` : c.name}
                  </option>
                );
              })}

            </select>
          </div>

        </div>
      </div>

      {/* 3. Guidance Prompt / Content Area */}
      {!isDateSelected ? (
        <div className="card p-12 text-center text-slate-500 flex flex-col items-center border border-dashed border-slate-300">
          <CalendarRange size={48} className="mb-4 text-blue-300 animate-pulse" />
          <h3 className="text-lg font-bold text-slate-700 mb-1">
            {isOwner ? "1-Qadam: Sana oralig'ini tanlang" : "Sana oralig'ini tanlang"}
          </h3>
          <p className="text-sm text-slate-500 max-w-md">
            Xarajatlar hisobotini ko'rish uchun yuqoridan <b>Boshlanish</b> va <b>Tugash</b> sanalarini tanlang.
          </p>
        </div>
      ) : isOwner && !selectedBranch ? (
        <div className="card p-12 text-center text-slate-500 flex flex-col items-center border border-dashed border-slate-300">
          <Building2 size={48} className="mb-4 text-purple-300" />
          <h3 className="text-lg font-bold text-slate-700 mb-1">2-Qadam: Filialni tanlang</h3>
          <p className="text-sm text-slate-500 max-w-md">
            Sana oralig'i tanlandi ({startDate} — {endDate}). Endi xarajatlarni ko'rish uchun filialni yoki <b>"Barcha filiallar"</b>ni tanlang.
          </p>
        </div>
      ) : loading ? (
        <div className="card p-12 text-center text-slate-500"><Loader2 className="w-6 h-6 animate-spin mx-auto text-slate-500" /></div>
      ) : (
        <div className="space-y-6">
          {/* IXCHAM UMUMIY STATISTIKA QATORI */}
          <div className={`grid grid-cols-1 sm:grid-cols-2 ${totalInkassatsiya > 0 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-3`}>
            <div className="card p-3.5 bg-gradient-to-br from-rose-500/10 to-rose-500/5 border border-rose-200/60 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Operatsion Xarajat</p>
                <p className="text-xl font-bold text-rose-600 mt-0.5">
                  -{totalAmount.toLocaleString()} <span className="text-xs font-normal text-slate-500">so'm</span>
                </p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 text-rose-600 flex items-center justify-center">
                <TrendingDown size={20} />
              </div>
            </div>

            {totalInkassatsiya > 0 && (
              <div className="card p-3.5 bg-gradient-to-br from-emerald-500/15 via-emerald-500/10 to-teal-500/5 border border-emerald-300/80 flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">Bankka Inkassatsiya</p>
                  <p className="text-xl font-bold text-emerald-700 mt-0.5">
                    +{totalInkassatsiya.toLocaleString()} <span className="text-xs font-normal text-emerald-600">so'm</span>
                  </p>
                  <p className="text-[10px] text-emerald-600 font-medium">({inkassatsiyaExpensesList.length} ta operatsiya)</p>
                </div>
                <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-700 flex items-center justify-center font-bold">
                  <Landmark size={20} />
                </div>
              </div>
            )}

            <div className="card p-3.5 bg-white border border-slate-200 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Chiqimlar Soni</p>
                <p className="text-xl font-bold text-slate-900 mt-0.5">
                  {sortedExpenses.length} <span className="text-xs font-normal text-slate-500">ta tranzaksiya</span>
                </p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
                #
              </div>
            </div>

            <div className="card p-3.5 bg-white border border-slate-200 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Hisobot Doirasi</p>
                <p className="text-xs font-bold text-slate-800 mt-1 truncate">
                  {isOwner 
                    ? `${selectedBranch === 'all' ? 'Barcha filiallar' : branches.find(b => b.id.toString() === selectedBranch)?.name || 'Filial'}`
                    : 'Filialingiz'
                  }
                </p>
                <p className="text-[11px] text-slate-500">{startDate} — {endDate}</p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center">
                <Building2 size={18} />
              </div>
            </div>
          </div>

          {/* KATEGORIYALAR BO'YICHA DIAGRAMMA VA KAMAYISH TARTIBIDAGI TAQSIMOT */}
          {sortedCategories.length > 0 && (
            <div className="card p-5 bg-white border border-slate-200">
              <div className="flex items-center justify-between mb-4 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <PieIcon size={18} className="text-purple-600" />
                  <h3 className="text-base font-bold text-slate-900">Kategoriyalar bo'yicha tahlil va taqsimot</h3>
                </div>
                <span className="text-xs font-semibold text-slate-500">
                  {sortedCategories.length} ta kategoriya (kamayish tartibida)
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                
                {/* 1. Donut Diagramma */}
                <div className="lg:col-span-5 flex flex-col items-center justify-center relative min-h-[220px]">
                  <ResponsiveContainer width="100%" height={220}>
                    <PieChart>
                      <Tooltip content={<CustomTooltip />} />
                      <Pie
                        data={chartData}
                        cx="50%"
                        cy="50%"
                        innerRadius={58}
                        outerRadius={88}
                        paddingAngle={3}
                        dataKey="value"
                      >
                        {chartData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.color} />
                        ))}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                  {/* Markazdagi jami ko'rsatkich */}
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center">
                    <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Jami</span>
                    <span className="text-sm font-bold text-slate-900">
                      {totalAmount >= 1000000 
                        ? `${(totalAmount / 1000000).toFixed(2)} mln` 
                        : `${totalAmount.toLocaleString()}`}
                    </span>
                  </div>
                </div>

                {/* 2. Kamayish tartibidagi kategoriyalar ro'yxati va progress barlar */}
                <div className="lg:col-span-7 space-y-3">
                  {sortedCategories.map((cat, idx) => (
                    <div 
                      key={cat.name} 
                      className="p-2.5 rounded-xl bg-slate-50/80 hover:bg-slate-100/80 transition-colors border border-slate-100 group"
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <div className="flex items-center gap-2">
                          <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                            idx === 0 ? 'bg-amber-100 text-amber-700' : 'bg-slate-200 text-slate-600'
                          }`}>
                            {idx + 1}
                          </span>
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: cat.color }}></span>
                          <span className="text-xs font-bold text-slate-800 group-hover:text-primary-600 transition-colors">
                            {cat.name}
                          </span>
                        </div>
                        <div className="text-right flex items-center gap-2">
                          <span className="text-xs font-bold text-rose-600">
                            -{cat.amount.toLocaleString()} so'm
                          </span>
                          <span className="text-[11px] font-bold text-slate-500 bg-white px-2 py-0.5 rounded-md border border-slate-200">
                            {cat.percentage}%
                          </span>
                        </div>
                      </div>

                      {/* Proportsional Progress Bar */}
                      <div className="w-full h-1.5 bg-slate-200/70 rounded-full overflow-hidden">
                        <div 
                          className="h-full rounded-full transition-all duration-500" 
                          style={{ 
                            width: `${cat.percentage}%`,
                            backgroundColor: cat.color
                          }}
                        />
                      </div>
                    </div>
                  ))}

                  {totalInkassatsiya > 0 && (
                    <div className="p-2.5 rounded-xl bg-emerald-50/90 hover:bg-emerald-100/90 transition-colors border border-emerald-300 group">
                      <div className="flex items-center justify-between mb-1">
                        <div className="flex items-center gap-2">
                          <span className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold bg-emerald-200 text-emerald-800">
                            🏛️
                          </span>
                          <span className="text-xs font-bold text-emerald-950">
                            Ichki transfer (Bank inkassatsiyasi)
                          </span>
                          <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded border border-emerald-200">
                            Bank hisobiga
                          </span>
                        </div>
                        <div className="text-right flex items-center gap-2">
                          <span className="text-xs font-extrabold text-emerald-700">
                            +{totalInkassatsiya.toLocaleString()} so'm
                          </span>
                        </div>
                      </div>
                      <p className="text-[11px] text-emerald-700 pl-7">
                        Filial naqd kassasidan bankka topshirilgan ({inkassatsiyaExpensesList.length} ta operatsiya, operatsion xarajat hisoblanmaydi)
                      </p>
                    </div>
                  )}
                </div>

              </div>
            </div>
          )}

          {/* Xarajatlar Jadvali */}
          <div className="card p-0 overflow-hidden">
            {sortedExpenses.length === 0 ? (
              <div className="p-12 text-center text-slate-500 flex flex-col items-center">
                <Inbox size={48} className="mb-4 text-slate-300" />
                <p>Ushbu oraliq va filial bo'yicha hech qanday xarajat mavjud emas</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr>
                      <th 
                        onClick={() => setSortOrder(prev => prev === 'desc' ? 'asc' : 'desc')}
                        className="table-th cursor-pointer select-none hover:bg-slate-100 transition-colors group whitespace-nowrap"
                        title="Smena sanasini o'sish/kamayish bo'yicha saralash"
                      >
                        <div className="flex items-center gap-1.5 text-slate-700 font-bold">
                          <span>Smena & Sana</span>
                          {sortOrder === 'desc' ? (
                            <ArrowDown className="w-3.5 h-3.5 text-blue-600" />
                          ) : (
                            <ArrowUp className="w-3.5 h-3.5 text-blue-600" />
                          )}
                        </div>
                      </th>
                      {isOwner && (
                        <th className="table-th">Filial</th>
                      )}
                      <th className="table-th">Admin</th>
                      <th className="table-th">Kategoriya</th>
                      <th className="table-th">Tavsif (Izoh)</th>
                      <th className="table-th text-right">Summa</th>
                    </tr>
                  </thead>

                  <tbody>
                    {sortedExpenses.map((expense) => {
                      const isInkassatsiya = expense.category?.name?.toLowerCase().includes('inkassatsiya') || expense.category?.name?.toLowerCase().includes('transfer');

                      return (
                        <tr 
                          key={expense.id} 
                          className={`table-row transition-colors ${
                            isInkassatsiya 
                              ? 'bg-emerald-100/80 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 border-l-4 border-l-emerald-600' 
                              : ''
                          }`}
                        >
                          {/* Smena Sanasi va Turi */}
                          <td className="table-td font-medium text-slate-900 whitespace-nowrap">
                            <div className="space-y-1">
                              <div className={`font-bold flex items-center gap-1.5 ${isInkassatsiya ? 'text-emerald-950 dark:text-emerald-200' : 'text-slate-900'}`}>
                                <span>{expense.formattedShiftDate || (expense.effectiveDate ? format(new Date(expense.effectiveDate), 'dd.MM.yyyy') : '—')}</span>
                                {expense.createdAt && (
                                  <span className="text-[11px] font-medium text-slate-400">
                                    {new Date(expense.createdAt).toLocaleTimeString('ru-RU', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit' })}
                                  </span>
                                )}
                              </div>
                              {expense.shiftType === 'night' ? (
                                <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 font-bold text-[11px] border border-indigo-200 flex items-center gap-1 w-fit">
                                  <Moon size={11} className="text-indigo-600" /> Tungi smena
                                </span>
                              ) : expense.shiftType === 'morning' ? (
                                <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 font-bold text-[11px] border border-amber-200 flex items-center gap-1 w-fit">
                                  <Sun size={11} className="text-amber-600" /> Kunduzgi smena
                                </span>
                              ) : expense.shiftType === 'daily' ? (
                                <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 font-bold text-[11px] border border-emerald-200 flex items-center gap-1 w-fit">
                                  <Clock size={11} className="text-emerald-600" /> Sutkalik smena
                                </span>
                              ) : (
                                <span className={`px-2 py-0.5 rounded-md font-medium text-[11px] ${
                                  isInkassatsiya ? 'bg-emerald-200/80 text-emerald-800' : 'bg-slate-100 text-slate-600'
                                }`}>
                                  {isInkassatsiya ? 'Bank inkassatsiyasi' : "To'g'ridan-to'g'ri"}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Filial */}
                          {isOwner && (
                            <td className="table-td whitespace-nowrap">
                              <span className={`px-2.5 py-1 rounded-md font-bold text-xs border ${
                                expense.isCompanyExpense || !expense.branchId
                                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                  : 'bg-blue-50 text-blue-700 border-blue-200'
                              }`}>
                                {expense.isCompanyExpense || !expense.branchId 
                                  ? '🏢 Boshqaruv Kompaniyasi' 
                                  : (expense.branch?.name || 'Asosiy')}
                              </span>
                            </td>
                          )}

                          {/* Admin / Direktor */}
                          <td className={`table-td font-bold whitespace-nowrap ${
                            isInkassatsiya ? 'text-emerald-900 dark:text-emerald-200' : 'text-slate-700'
                          }`}>
                            {expense.admin?.name || '—'}
                          </td>

                          {/* Kategoriya */}
                          <td className="table-td whitespace-nowrap">
                            {isInkassatsiya ? (
                              <span className="px-2.5 py-1 rounded-md bg-emerald-200/90 text-emerald-900 dark:bg-emerald-900/70 dark:text-emerald-200 font-bold text-xs border border-emerald-400 flex items-center gap-1.5 w-fit">
                                <Landmark size={13} className="text-emerald-700 dark:text-emerald-400 shrink-0" />
                                {expense.category?.name}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 font-semibold text-xs border border-purple-200">
                                {expense.category?.name || 'Boshqa'}
                              </span>
                            )}
                          </td>

                          {/* Tavsif */}
                          <td className={`table-td ${isInkassatsiya ? 'text-emerald-950 dark:text-emerald-100 font-medium' : 'text-slate-800'}`}>
                            {expense.description || (isInkassatsiya ? 'Bank hisob raqamiga topshirildi (Inkassatsiya)' : '—')}
                          </td>

                          {/* Summa */}
                          <td className="table-td text-right font-bold whitespace-nowrap">
                            {isInkassatsiya ? (
                              <span className="text-emerald-700 dark:text-emerald-400 font-extrabold text-base flex items-center justify-end gap-1">
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-200 text-emerald-800">Bankka</span>
                                +{expense.amount.toLocaleString()} <span className="text-xs text-emerald-700 dark:text-emerald-400 font-normal">so'm</span>
                              </span>
                            ) : (
                              <span className="text-rose-600 font-bold">
                                -{expense.amount.toLocaleString()} <span className="text-xs text-slate-500 font-normal">so'm</span>
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-200 bg-slate-50/50 font-bold">
                      <td colSpan={isOwner ? 5 : 4} className="table-td text-slate-700 text-right uppercase text-xs">
                        {totalInkassatsiya > 0 ? (
                          <div className="flex flex-col items-end gap-1">
                            <span>Xarajatlar jami:</span>
                            <span className="text-emerald-700 font-bold">Bankka topshirildi (Inkassatsiya):</span>
                          </div>
                        ) : (
                          'Jami xarajat:'
                        )}
                      </td>
                      <td className="table-td text-right font-bold text-lg whitespace-nowrap">
                        {totalInkassatsiya > 0 ? (
                          <div className="flex flex-col items-end gap-1">
                            <span className="text-rose-600">-{totalAmount.toLocaleString()} <span className="text-xs text-slate-500 font-normal">so'm</span></span>
                            <span className="text-emerald-700 font-bold">+{totalInkassatsiya.toLocaleString()} <span className="text-xs text-emerald-600 font-normal">so'm</span></span>
                          </div>
                        ) : (
                          <span className="text-rose-600">-{totalAmount.toLocaleString()} <span className="text-xs text-slate-500 font-normal">so'm</span></span>
                        )}
                      </td>
                    </tr>
                  </tfoot>


                </table>
              </div>
            )}
          </div>
        </div>
      )}
      </div>


      {/* 3. Company Expenses Tab View (Owner Only - Tab 2) */}
      {isOwner && (
        <div className={activeTab === 'company' ? 'space-y-6 transition-all duration-200' : 'hidden'}>
          {/* Banner Info */}
          <div className="card p-4 bg-gradient-to-r from-indigo-50/90 via-blue-50/80 to-slate-50 border border-indigo-100/80 shadow-sm text-slate-800">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-indigo-500/15 text-indigo-600 rounded-xl flex items-center justify-center font-bold">
                  <Briefcase size={24} />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                    Boshqaruv Kompaniyasi Xarajatlari
                  </h2>
                  <p className="text-slate-500 text-xs mt-0.5">
                    Filiallar operatsion xarajatlariga aralashmaydigan tarmoq va boshqaruv xarajatlari tahlili
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Company Filter Card */}
          <div className="card p-4 space-y-4">
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Tag size={18} className="text-indigo-600" />
                <span className="text-sm font-bold text-slate-800">Filtrlar va Sana oralig'i</span>
              </div>
              
              {/* Presets */}
              <div className="flex flex-wrap gap-1.5 bg-slate-100 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => handleSetCompanyPreset('all')}
                  className={`px-3 py-1 text-xs font-bold rounded-lg transition-all ${
                    companyPreset === 'all'
                      ? 'bg-white text-indigo-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Barchasi
                </button>
                <button
                  type="button"
                  onClick={() => handleSetCompanyPreset('thisMonth')}
                  className={`px-3 py-1 text-xs font-bold rounded-lg transition-all ${
                    companyPreset === 'thisMonth'
                      ? 'bg-white text-indigo-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Shu oy
                </button>
                <button
                  type="button"
                  onClick={() => handleSetCompanyPreset('lastMonth')}
                  className={`px-3 py-1 text-xs font-bold rounded-lg transition-all ${
                    companyPreset === 'lastMonth'
                      ? 'bg-white text-indigo-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  O'tgan oy (Sentabr)
                </button>
                <button
                  type="button"
                  onClick={() => handleSetCompanyPreset('today')}
                  className={`px-3 py-1 text-xs font-bold rounded-lg transition-all ${
                    companyPreset === 'today'
                      ? 'bg-white text-indigo-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Bugun
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
              <div>
                <label className="text-xs font-semibold text-slate-500 mb-1 block">Boshlanish sanasi</label>
                <input
                  type="date"
                  value={companyStartDate}
                  onChange={(e) => {
                    setCompanyPreset('custom');
                    setCompanyStartDate(e.target.value);
                  }}
                  className="input-field py-1.5 text-xs font-semibold"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-500 mb-1 block">Tugash sanasi</label>
                <input
                  type="date"
                  value={companyEndDate}
                  onChange={(e) => {
                    setCompanyPreset('custom');
                    setCompanyEndDate(e.target.value);
                  }}
                  className="input-field py-1.5 text-xs font-semibold"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-500 mb-1 block">Byudjet / Manba</label>
                <select
                  value={companyBranchFilter}
                  onChange={(e) => setCompanyBranchFilter(e.target.value)}
                  className="input-field py-1.5 text-xs font-semibold"
                >
                  <option value="all">Barcha manbalar</option>
                  <option value="company">🏢 Boshqaruv Kompaniyasi (Markaziy)</option>
                  {branches.map(b => (
                    <option key={b.id} value={b.id}>🏛️ {b.name} hisobidan</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-500 mb-1 block">Turkum</label>
                <select
                  value={companyCategoryFilter}
                  onChange={(e) => setCompanyCategoryFilter(e.target.value)}
                  className="input-field py-1.5 text-xs font-semibold"
                >
                  <option value="all">Barcha turkumlar</option>
                  {modalCategories.map(c => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Company Expenses KPI & List */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="card p-4 border-l-4 border-indigo-500 bg-gradient-to-br from-indigo-50/50 to-white">
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wider">Jami Kompaniya Xarajati</p>
              <h3 className="text-2xl font-bold text-indigo-700 mt-1">
                {companyExpenses.reduce((sum, e) => sum + e.amount, 0).toLocaleString()} so'm
              </h3>
              <p className="text-xs text-slate-400 mt-1">Tanlangan davr bo'yicha</p>
            </div>

            <div className="card p-4 border-l-4 border-blue-500 bg-gradient-to-br from-blue-50/50 to-white">
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wider">Xarajatlar Soni</p>
              <h3 className="text-2xl font-bold text-blue-700 mt-1">{companyExpenses.length} ta</h3>
              <p className="text-xs text-slate-400 mt-1">Kompaniya chiqimlari</p>
            </div>

            <div className="card p-4 border-l-4 border-purple-500 bg-gradient-to-br from-purple-50/50 to-white">
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wider">Qamrov Sohasi</p>
              <h3 className="text-base font-bold text-purple-700 mt-1">Boshqaruv Kompaniyasi</h3>
              <p className="text-xs text-slate-400 mt-1">Tanlangan filial hisobidan ayiriladi</p>
            </div>
          </div>

          {/* Company Expense Table */}
          <div className="card overflow-hidden">
            <div className="p-4 border-b border-slate-200 bg-slate-50/50 flex justify-between items-center">
              <h3 className="font-bold text-slate-800 flex items-center gap-2">
                <Briefcase size={18} className="text-indigo-600" /> Boshqaruv Kompaniyasi Xarajatlari Ro'yxati
              </h3>
              <span className="text-xs font-semibold px-2.5 py-1 bg-indigo-100 text-indigo-700 rounded-full">
                {companyExpenses.length} ta xarajat
              </span>
            </div>

            {companyExpenses.length === 0 ? (
              <div className="p-12 text-center text-slate-500 space-y-3">
                <div className="w-12 h-12 bg-indigo-50 text-indigo-500 rounded-2xl flex items-center justify-center mx-auto">
                  <Inbox size={24} />
                </div>
                <p className="font-medium">Ushbu davrda kompaniya xarajatlari mavjud emas</p>
                <button
                  onClick={handleOpenAddCompany}
                  className="btn-primary inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs py-2"
                >
                  <Plus size={16} /> Kompaniya Xarajati Qo'shish
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-100/70 text-slate-600 text-xs uppercase font-semibold">
                    <tr>
                      <th className="py-3 px-4">Sana</th>
                      <th className="py-3 px-4">Manba Filiali & Hisob</th>
                      <th className="py-3 px-4">Turkum</th>
                      <th className="py-3 px-4">Tavsif</th>
                      <th className="py-3 px-4 text-right">Summa</th>
                      <th className="py-3 px-4 text-center">Kiritdi</th>
                      <th className="py-3 px-4 text-center">Amallar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {companyExpenses.map(e => {
                      const isInkassatsiya = e.category?.name?.toLowerCase().includes('inkassatsiya') || e.category?.name?.toLowerCase().includes('transfer');
                      const isSoliq = e.category?.name?.toLowerCase().includes('soliq') || e.category?.name?.toLowerCase().includes('solig') || e.category?.name?.toLowerCase().includes('inps');
                      return (
                        <tr key={e.id} className={`transition-colors ${isInkassatsiya ? 'bg-emerald-100/80 hover:bg-emerald-100 border-l-4 border-l-emerald-600' : 'hover:bg-slate-50/80'}`}>
                          <td className="py-3.5 px-4 font-medium text-slate-800">
                            {format(new Date(e.expenseDate || e.createdAt), 'dd.MM.yyyy')}
                          </td>
                          <td className="py-3.5 px-4">
                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${
                              e.paymentSource === 'bank'
                                ? 'bg-blue-100 text-blue-800 border border-blue-200'
                                : e.paymentSource === 'transfer'
                                ? 'bg-purple-100 text-purple-800 border border-purple-200'
                                : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                            }`}>
                              {e.paymentSource === 'bank' && '🏛️ '}
                              {e.paymentSource === 'transfer' && '💳 '}
                              {(!e.paymentSource || e.paymentSource === 'cash') && '💵 '}
                              {e.branch?.name || 'Markaziy'} — {
                                e.paymentSource === 'bank' ? 'Hisob raqam' :
                                e.paymentSource === 'transfer' ? 'Kartadan kartaga' : 'Naqd kassa'
                              }
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-slate-600 font-medium">
                            {isInkassatsiya ? (
                              <span className="px-2.5 py-1 rounded-md bg-emerald-200/90 text-emerald-900 font-bold text-xs border border-emerald-400 flex items-center gap-1 w-fit">
                                <Landmark size={13} className="text-emerald-700 shrink-0" />
                                {e.category?.name}
                              </span>
                            ) : isSoliq ? (
                              <span className="px-2.5 py-1 rounded-md bg-amber-50 text-amber-900 font-bold text-xs border border-amber-300 w-fit">
                                {e.category?.name}
                              </span>
                            ) : (
                              e.category?.name || 'Boshqa'
                            )}
                          </td>
                          <td className={`py-3.5 px-4 max-w-xs truncate ${isInkassatsiya ? 'text-emerald-950 font-medium' : 'text-slate-500'}`}>
                            {e.description || '—'}
                          </td>
                          <td className={`py-3.5 px-4 text-right font-bold ${isInkassatsiya ? 'text-emerald-700 font-extrabold' : 'text-slate-900'}`}>
                            {isInkassatsiya ? `+${e.amount.toLocaleString()}` : `${e.amount.toLocaleString()}`} so'm
                          </td>
                          <td className="py-3.5 px-4 text-center text-xs text-slate-500 font-medium">
                            {e.admin?.name || 'Owner'}
                          </td>
                          <td className="py-3.5 px-4 text-center whitespace-nowrap">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(e)}
                                className="p-1.5 hover:bg-indigo-50 text-slate-400 hover:text-indigo-600 rounded-lg transition-colors"
                                title="Tahrirlash"
                              >
                                <Pencil size={15} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteCompanyExpense(e.id)}
                                className="p-1.5 hover:bg-rose-50 text-slate-400 hover:text-rose-600 rounded-lg transition-colors"
                                title="O'chirish"
                              >
                                <Trash2 size={15} />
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
        </div>
      )}

      {/* 4. Marketing ROI Tab View (Owner Only - Tab 3) */}
      {isOwner && (
        <div className={activeTab === 'marketing_roi' ? 'space-y-6 transition-all duration-200' : 'hidden'}>
          {/* Header Card with Gradient & Controls */}
          <div className="card p-5 bg-gradient-to-r from-emerald-500/10 via-teal-500/5 to-slate-50 border border-emerald-200/80 shadow-xs text-slate-800">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 bg-emerald-500/15 text-emerald-600 rounded-2xl flex items-center justify-center font-bold shadow-xs">
                  <TrendingUp size={24} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-bold text-slate-900">
                      Marketing Samaradorligi va ROI Tahlili
                    </h2>
                    <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 font-semibold rounded text-xs border border-emerald-200">
                      ROMI & CRM
                    </span>
                  </div>
                  <p className="text-slate-500 text-xs mt-0.5">
                    Boshqaruv kompaniyasi reklama xarajatlari va Call-center CRM orqali jalb qilingan mehmonlar tushumi
                  </p>
                </div>
              </div>

              {/* Action & Date Controls */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg px-2.5 py-1 shadow-2xs text-xs">
                  <CalendarRange size={14} className="text-slate-400" />
                  <input
                    type="date"
                    value={roiStartDate}
                    onChange={(e) => setRoiStartDate(e.target.value)}
                    className="border-0 p-0 text-xs font-medium text-slate-700 focus:ring-0 bg-transparent"
                  />
                  <span className="text-slate-300">—</span>
                  <input
                    type="date"
                    value={roiEndDate}
                    onChange={(e) => setRoiEndDate(e.target.value)}
                    className="border-0 p-0 text-xs font-medium text-slate-700 focus:ring-0 bg-transparent"
                  />
                </div>

                <button
                  type="button"
                  onClick={fetchMarketingRoi}
                  disabled={loadingRoi}
                  className="p-2 bg-white border border-slate-200 rounded-lg text-slate-600 hover:text-slate-900 transition-colors shadow-2xs"
                  title="Yangilash"
                >
                  <RefreshCw size={15} className={loadingRoi ? 'animate-spin text-emerald-600' : ''} />
                </button>

                <button
                  type="button"
                  onClick={handleOpenAddMarketing}
                  className="btn-primary text-xs flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 shadow-xs"
                >
                  <Plus size={15} /> Xarajat kiritish
                </button>
              </div>
            </div>
          </div>

          {/* Zero Marketing Expense Alert (if totalMarketingCost is 0) */}
          {marketingRoiData?.summary?.totalMarketingCost === 0 && (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200/80 text-amber-900 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 shadow-xs">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center shrink-0 mt-0.5">
                  <Sparkles size={20} />
                </div>
                <div>
                  <h4 className="font-bold text-sm text-amber-950">Tanlangan davrda Marketing xarajati hali kiritilmagan</h4>
                  <p className="text-xs text-amber-800/90 mt-0.5">
                    Ushbu davrda Call-center orqali <b>{marketingRoiData?.summary?.soldLeadsCount || 0} ta yopilgan buyurtma</b> va <b>{(marketingRoiData?.summary?.totalLeadRevenue || 0).toLocaleString()} so'm</b> tushum mavjud. Meta Ads / reklama xarajatlarini kiritsangiz, ROMI samaradorligi va har bir mijoz tannarxi (CAC) avtomatik hisoblab beriladi.
                  </p>
                </div>
              </div>
              <button 
                type="button"
                onClick={handleOpenAddMarketing}
                className="shrink-0 px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5"
              >
                <Plus size={15} /> Reklama xarajati kiritish
              </button>
            </div>
          )}

          {/* 5 Key Performance Indicators (KPI Cards) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
            {/* 1. Marketing Cost */}
            <div className="card p-4 border-l-4 border-rose-500 bg-gradient-to-br from-rose-50/40 to-white shadow-2xs">
              <div className="flex items-center justify-between text-slate-500 mb-1">
                <span className="text-[11px] font-bold uppercase tracking-wider">Reklama Xarajati</span>
                <Megaphone size={16} className="text-rose-500" />
              </div>
              <div className="text-lg font-extrabold text-slate-900 truncate">
                {(marketingRoiData?.summary?.totalMarketingCost || 0).toLocaleString()} <span className="text-xs font-normal text-slate-500">so'm</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                {marketingRoiData?.marketingExpenses?.length || 0} ta to'lov
              </div>
            </div>

            {/* 2. Lead Revenue */}
            <div className="card p-4 border-l-4 border-emerald-500 bg-gradient-to-br from-emerald-50/40 to-white shadow-2xs">
              <div className="flex items-center justify-between text-slate-500 mb-1">
                <span className="text-[11px] font-bold uppercase tracking-wider">CRM Tushumi</span>
                <DollarSign size={16} className="text-emerald-500" />
              </div>
              <div className="text-lg font-extrabold text-emerald-700 truncate">
                {(marketingRoiData?.summary?.totalLeadRevenue || 0).toLocaleString()} <span className="text-xs font-normal text-slate-500">so'm</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                {marketingRoiData?.summary?.soldLeadsCount || 0} ta buyurtma
              </div>
            </div>

            {/* 3. Net Margin */}
            <div className="card p-4 border-l-4 border-blue-500 bg-gradient-to-br from-blue-50/40 to-white shadow-2xs">
              <div className="flex items-center justify-between text-slate-500 mb-1">
                <span className="text-[11px] font-bold uppercase tracking-wider">Sof Tushum</span>
                <TrendingUp size={16} className="text-blue-500" />
              </div>
              <div className={`text-lg font-extrabold truncate ${
                (marketingRoiData?.summary?.netProfit || 0) >= 0 ? 'text-blue-700' : 'text-rose-600'
              }`}>
                {(marketingRoiData?.summary?.netProfit || 0) >= 0 ? '+' : ''}
                {(marketingRoiData?.summary?.netProfit || 0).toLocaleString()} <span className="text-xs font-normal text-slate-500">so'm</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                Tushum - Xarajat
              </div>
            </div>

            {/* 4. CAC (Cost per Customer) */}
            <div className="card p-4 border-l-4 border-indigo-500 bg-gradient-to-br from-indigo-50/40 to-white shadow-2xs">
              <div className="flex items-center justify-between text-slate-500 mb-1">
                <span className="text-[11px] font-bold uppercase tracking-wider">Mijoz Narxi (CAC)</span>
                <Target size={16} className="text-indigo-500" />
              </div>
              <div className="text-lg font-extrabold text-indigo-700 truncate">
                {(marketingRoiData?.summary?.cac || 0).toLocaleString()} <span className="text-xs font-normal text-slate-500">so'm</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                1 ta mijoz tannarxi
              </div>
            </div>

            {/* 5. Total CRM Leads */}
            <div className="card p-4 border-l-4 border-teal-500 bg-gradient-to-br from-teal-50/40 to-white shadow-2xs">
              <div className="flex items-center justify-between text-slate-500 mb-1">
                <span className="text-[11px] font-bold uppercase tracking-wider">CRM Lidlari</span>
                <Users size={16} className="text-teal-500" />
              </div>
              <div className="text-lg font-extrabold text-teal-700 truncate">
                {(marketingRoiData?.summary?.totalLeadsCount || 0).toLocaleString()} <span className="text-xs font-normal text-slate-500">ta</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-1 truncate">
                Lid narxi: {(marketingRoiData?.summary?.costPerLead || 0).toLocaleString()} so'm
              </div>
            </div>
          </div>

          {/* Oylar kesimida CRM ga tushgan lidlar */}
          {marketingRoiData?.monthlyLeads && (
            <div className="card p-0 overflow-hidden shadow-xs">
              <div className="p-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
                <h4 className="font-bold text-slate-900 text-xs flex items-center gap-2">
                  <Users size={16} className="text-teal-600" />
                  Oylar Kesimida CRM ga Tushgan Lidlar ({marketingRoiData?.year || new Date().getFullYear()}-yil)
                </h4>
                <span className="text-[11px] text-slate-500 font-semibold">
                  Jami: {marketingRoiData.monthlyLeads.reduce((s, m) => s + (m.totalLeads || 0), 0).toLocaleString()} ta lid
                </span>
              </div>
              <div className="p-3.5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
                {marketingRoiData.monthlyLeads.map((m) => (
                  <div
                    key={m.monthIndex}
                    className={`p-3 rounded-xl border transition-colors ${
                      m.totalLeads > 0
                        ? 'bg-teal-50/40 border-teal-200/70'
                        : 'bg-slate-50/60 border-slate-100 opacity-65'
                    }`}
                  >
                    <div className="text-[11px] font-bold text-slate-500 uppercase">{m.monthName}</div>
                    <div className="text-lg font-extrabold text-slate-900 mt-0.5">
                      {m.totalLeads.toLocaleString()} <span className="text-xs font-normal text-slate-500">ta</span>
                    </div>
                    <div className="text-[11px] text-emerald-700 font-semibold mt-0.5">
                      Buyurtma: {m.soldCount} ta
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Two-Column Grid: Branch Performance & Marketing Expenses */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Branch Performance from CRM */}
            <div className="card p-0 overflow-hidden shadow-xs">
              <div className="p-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
                <h4 className="font-bold text-slate-900 text-xs flex items-center gap-2">
                  <Building2 size={16} className="text-blue-600" />
                  Filiallar Kesimida CRM Buyurtmalari
                </h4>
                <span className="text-[11px] text-slate-400">Tushum taqsimoti</span>
              </div>
              {(!marketingRoiData?.byBranch || marketingRoiData.byBranch.length === 0) ? (
                <div className="p-8 text-center text-slate-400 text-xs">
                  Ushbu davrda filiallarga biriktirilgan sotuvlar yo'q
                </div>
              ) : (
                <div className="p-3.5 space-y-2.5">
                  {marketingRoiData.byBranch.map((b, idx) => {
                    const totalRev = marketingRoiData.summary?.totalLeadRevenue || 1;
                    const pct = ((b.revenue / totalRev) * 100).toFixed(1);
                    return (
                      <div key={idx} className="p-3 rounded-xl bg-slate-50/80 border border-slate-100 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 font-bold text-xs flex items-center justify-center">
                            {idx + 1}
                          </div>
                          <div>
                            <div className="font-bold text-slate-900 text-xs">{b.branchName}</div>
                            <div className="text-[11px] text-slate-400">{b.soldCount} ta buyurtma</div>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-extrabold text-xs text-emerald-700">
                            {b.revenue.toLocaleString()} so'm
                          </div>
                          <div className="text-[10px] font-semibold text-slate-400">
                            {pct}% jami tushumdan
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Marketing Expenses List */}
            <div className="card p-0 overflow-hidden shadow-xs">
              <div className="p-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
                <h4 className="font-bold text-slate-900 text-xs flex items-center gap-2">
                  <Receipt size={16} className="text-rose-600" />
                  Davrdagi Marketing Xarajatlari
                </h4>
                <button
                  type="button"
                  onClick={handleOpenAddMarketing}
                  className="text-xs text-rose-600 hover:text-rose-700 font-bold flex items-center gap-1"
                >
                  <Plus size={14} /> Xarajat qo'shish
                </button>
              </div>
              {(!marketingRoiData?.marketingExpenses || marketingRoiData.marketingExpenses.length === 0) ? (
                <div className="p-8 text-center text-slate-400 text-xs space-y-2">
                  <p>Hali marketing xarajati kiritilmagan</p>
                  <button
                    type="button"
                    onClick={handleOpenAddMarketing}
                    className="btn-primary text-xs bg-rose-600 hover:bg-rose-700 inline-flex items-center gap-1.5"
                  >
                    <Plus size={14} /> Reklama xarajati kiritish
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                  {marketingRoiData.marketingExpenses.map((exp) => (
                    <div key={exp.id} className="p-3 hover:bg-slate-50/80 transition-colors flex items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                          <span>{exp.description || exp.categoryName}</span>
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 font-normal">
                            {exp.paymentSource === 'bank' ? '🏛️ Bank' : exp.paymentSource === 'transfer' ? '💳 Karta' : '💵 Naqd'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {format(new Date(exp.expenseDate), 'dd.MM.yyyy')} • {exp.adminName}
                        </div>
                      </div>
                      <div className="font-extrabold text-rose-600 text-right whitespace-nowrap">
                        -{exp.amount.toLocaleString()} so'm
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-md card !overflow-visible">
            <h3 className="text-lg font-bold text-slate-900 mb-4 flex items-center gap-2">
              {editingExpense ? (
                <>
                  <Pencil size={20} className="text-blue-600" /> Xarajatni Tahrirlash
                </>
              ) : activeTab === 'company' ? (
                <>💼 Kompaniya Xarajati Qo'shish</>
              ) : activeTab === 'marketing_roi' ? (
                <>📈 Marketing & Reklama Xarajati Qo'shish</>
              ) : (
                <>💸 Filial Xarajati Qo'shish</>
              )}
            </h3>
            <form onSubmit={handleSubmit} className="space-y-4">

              
              {(activeTab === 'company' || activeTab === 'marketing_roi') ? (
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1">
                    Qaysi byudjet / filial hisobidan <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={form.branchId}
                    onChange={(e) => setForm({ ...form, branchId: e.target.value })}
                    className="input-field font-semibold text-slate-800"
                    required
                  >
                    <option value="company">🏢 Boshqaruv Kompaniyasi (Markaziy byudjet)</option>
                    <optgroup label="Filial hisobidan qilingan soliq / to'lov:">
                      {branches.map(b => (
                        <option key={b.id} value={b.id}>🏛️ {b.name} hisobidan</option>
                      ))}
                    </optgroup>
                  </select>
                  <p className="text-[11px] text-indigo-600 mt-1">
                    {form.branchId === 'company' 
                      ? "Boshqaruv Kompaniyasi markaziy hisobiga yoziladi." 
                      : `${branches.find(b => String(b.id) === String(form.branchId))?.name || 'Filial'} hisobidan to'langan soliq/xarajat sifatida Boshqaruv Kompaniyasida ko'rinadi (filial adminlariga mutlaqo ko'rinmaydi).`}
                  </p>
                </div>
              ) : isOwner ? (
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1">
                    Filial <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={form.branchId}
                    onChange={(e) => setForm({ ...form, branchId: e.target.value })}
                    className="input-field font-medium"
                    required
                  >
                    <option value="">Filialni tanlang...</option>
                    {branches.map(b => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                </div>
              ) : null}

              {(activeTab === 'company' || activeTab === 'marketing_roi' || form.branchId === 'company' || isOwner) && (
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1">
                    Mablag' yechiladigan hisob manbasi <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={form.paymentSource}
                    onChange={(e) => setForm({ ...form, paymentSource: e.target.value })}
                    className="input-field font-semibold"
                    required
                  >
                    <option value="bank">🏛️ Hisob raqam (Bank hisobidan)</option>
                    <option value="transfer">💳 Kartadan kartaga (O'tkazma)</option>
                    <option value="cash">💵 Naqd kassa</option>
                  </select>
                  <p className="text-xs text-slate-400 mt-1">
                    {form.branchId === 'company' 
                      ? "Boshqaruv Kompaniyasining aynan shu hisobidan ayiriladi." 
                      : "Tanlangan filialning aynan shu hisob qoldig'idan ayiriladi."}
                  </p>
                </div>
              )}

              <div className="relative" ref={categoryDropdownRef}>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-sm font-semibold text-slate-700">
                    Xarajat turkumi <span className="text-red-500">*</span>
                  </label>
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => setShowAddCategoryModal(true)}
                      className="text-xs text-indigo-600 hover:text-indigo-800 font-semibold flex items-center gap-1"
                    >
                      <Plus size={14} /> Turkum qo'shish
                    </button>
                  )}
                </div>

                {/* Dropdown Trigger */}
                <button
                  type="button"
                  onClick={() => {
                    setCategoryDropdownOpen(prev => !prev);
                    if (selectedCategoryObj && isTaxCategory(selectedCategoryObj.name)) {
                      setTaxTreeOpen(true);
                    }
                  }}
                  className={`w-full flex items-center justify-between input-field text-left font-medium transition-colors bg-white ${
                    !form.categoryId ? 'text-slate-400' : 'text-slate-800 font-semibold'
                  } ${categoryDropdownOpen ? 'ring-2 ring-indigo-500 border-indigo-500' : ''}`}
                >
                  <span className="truncate">
                    {selectedCategoryDisplayName || 'Turkumni tanlang...'}
                  </span>
                  <ChevronDown
                    size={18}
                    className={`text-slate-400 shrink-0 ml-2 transition-transform duration-200 ${
                      categoryDropdownOpen ? 'rotate-180 text-indigo-600' : ''
                    }`}
                  />
                </button>

                {/* Dropdown Menu */}
                {categoryDropdownOpen && (
                  <div className="absolute left-0 right-0 top-full mt-1.5 bg-white rounded-xl shadow-2xl border border-slate-200 z-50 py-1.5 max-h-72 overflow-y-auto">
                    {/* Regular Categories (No icons) */}
                    {regularCategories.map(c => {
                      const isSelected = String(form.categoryId) === String(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setForm({ ...form, categoryId: String(c.id) });
                            setCategoryDropdownOpen(false);
                          }}
                          className={`w-full text-left px-3.5 py-2 text-sm transition-colors flex items-center justify-between font-medium ${
                            isSelected
                              ? 'bg-indigo-50 text-indigo-700 font-bold'
                              : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                          }`}
                        >
                          <span>{c.name}</span>
                          {isSelected && <Check size={16} className="text-indigo-600 shrink-0" />}
                        </button>
                      );
                    })}

                    {/* Kommunal Categories Tree (Gaz, Elektr, Suv, Chiqindi) */}
                    {kommunalCategories.length > 0 && (
                      <div className="border-t border-slate-100 mt-1 pt-1">
                        <button
                          type="button"
                          onClick={() => setKommunalTreeOpen(prev => !prev)}
                          className={`w-full px-3.5 py-2 text-sm transition-colors flex items-center justify-between font-semibold cursor-pointer select-none text-left rounded-lg active:bg-slate-200 ${
                            selectedCategoryObj && isKommunalSubCategory(selectedCategoryObj.name)
                              ? 'bg-teal-50 text-teal-900 font-bold'
                              : 'text-slate-800 hover:bg-slate-100'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span>Kommunal to'lovlar</span>
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500">
                              {kommunalCategories.length} ta tur
                            </span>
                          </div>
                          <ChevronRight
                            size={16}
                            className={`text-slate-400 transition-transform duration-200 ${
                              kommunalTreeOpen ? 'rotate-90 text-teal-600' : ''
                            }`}
                          />
                        </button>

                        {kommunalTreeOpen && (
                          <div className="ml-5 pl-3 py-1 space-y-0.5 border-l-2 border-teal-200 bg-slate-50/70 rounded-r-lg my-1 mr-2">
                            {kommunalCategories.map(sub => {
                              const isSubSelected = String(form.categoryId) === String(sub.id);
                              return (
                                <button
                                  key={sub.id}
                                  type="button"
                                  onClick={() => {
                                    setForm({ ...form, categoryId: String(sub.id) });
                                    setCategoryDropdownOpen(false);
                                  }}
                                  className={`w-full text-left px-3 py-1.5 text-xs rounded-md transition-colors flex items-center justify-between ${
                                    isSubSelected
                                      ? 'bg-teal-600 text-white font-bold shadow-sm'
                                      : 'text-slate-700 hover:bg-teal-50 hover:text-teal-900 font-medium'
                                  }`}
                                >
                                  <span>{sub.name}</span>
                                  {isSubSelected && <Check size={14} className="text-white shrink-0" />}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Tax Categories Tree (Root 'Soliq xarajatlari' that expands only on click/press) */}
                    {taxCategories.length > 0 && (
                      <div className="border-t border-slate-100 mt-1 pt-1">
                        {/* Parent item (press/click to expand) */}
                        <button
                          type="button"
                          onClick={() => setTaxTreeOpen(prev => !prev)}
                          className={`w-full px-3.5 py-2 text-sm transition-colors flex items-center justify-between font-semibold cursor-pointer select-none text-left rounded-lg active:bg-slate-200 ${
                            selectedCategoryObj && isTaxCategory(selectedCategoryObj.name)
                              ? 'bg-amber-50 text-amber-900 font-bold'
                              : 'text-slate-800 hover:bg-slate-100'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span>Soliq xarajatlari</span>
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500">
                              {taxCategories.length} ta tur
                            </span>
                          </div>
                          <ChevronRight
                            size={16}
                            className={`text-slate-400 transition-transform duration-200 ${
                              taxTreeOpen ? 'rotate-90 text-indigo-600' : ''
                            }`}
                          />
                        </button>

                        {/* Nested Tree List */}
                        {taxTreeOpen && (
                          <div className="ml-5 pl-3 py-1 space-y-0.5 border-l-2 border-indigo-200 bg-slate-50/70 rounded-r-lg my-1 mr-2">
                            {taxCategories.map(sub => {
                              const isSubSelected = String(form.categoryId) === String(sub.id);
                              return (
                                <button
                                  key={sub.id}
                                  type="button"
                                  onClick={() => {
                                    setForm({ ...form, categoryId: String(sub.id) });
                                    setCategoryDropdownOpen(false);
                                  }}
                                  className={`w-full text-left px-3 py-1.5 text-xs rounded-md transition-colors flex items-center justify-between ${
                                    isSubSelected
                                      ? 'bg-indigo-600 text-white font-bold shadow-sm'
                                      : 'text-slate-700 hover:bg-indigo-50 hover:text-indigo-900 font-medium'
                                  }`}
                                >
                                  <span>{sub.name}</span>
                                  {isSubSelected && <Check size={14} className="text-white shrink-0" />}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {categories.find(c => String(c.id) === String(form.categoryId))?.name?.toLowerCase().includes('inkassatsiya') && (
                  <div className="mt-2 p-2.5 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs flex items-center gap-2">
                    <Landmark size={18} className="text-emerald-700 shrink-0" />
                    <span>Bu summa filial naqd kassasidan yechilib, bank hisob raqamiga qo'shiladi va sof foydani kamaytirmaydi.</span>
                  </div>
                )}
              </div>


              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">
                  Summa (so'm) <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={formatNumberInput(form.amount)}
                  onChange={(e) => setForm({ ...form, amount: parseNumberInput(e.target.value) })}
                  className="input-field font-bold text-slate-900 text-lg"
                  placeholder="Masalan: 500 000"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">
                  Sana <span className="text-red-500">*</span>
                </label>
                <input
                  type="date"
                  value={form.expenseDate}
                  onChange={(e) => setForm({ ...form, expenseDate: e.target.value })}
                  className="input-field"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">Tavsif (ixtiyoriy)</label>
                <input
                  type="text"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="input-field"
                  placeholder="Nima uchun xarajat qilindi?"
                />
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-300">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="btn-secondary"
                  disabled={submitting}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  className="btn-primary min-w-[130px] justify-center disabled:opacity-60 disabled:cursor-not-allowed disabled:pointer-events-none"
                  disabled={submitting}
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span>Saqlanmoqda...</span>
                    </>
                  ) : (
                    'Saqlash'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal for Adding New Category */}
      {showAddCategoryModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-sm card">
            <h3 className="text-base font-bold text-slate-900 mb-3 flex items-center gap-2">
              <Tag size={18} className="text-indigo-600" /> Yangi Xarajat Turkumi Qo'shish
            </h3>
            <form onSubmit={handleAddCategory} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Turkum nomi <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  className="input-field"
                  placeholder="Masalan: Pastel xarajatlari"
                  required
                  autoFocus
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowAddCategoryModal(false)}
                  className="btn-secondary text-xs py-1.5 px-3"
                  disabled={addingCategory}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  className="btn-primary text-xs py-1.5 px-3 bg-indigo-600 hover:bg-indigo-700 text-white"
                  disabled={addingCategory}
                >
                  {addingCategory ? 'Qo\'shilmoqda...' : "Qo\'shish"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

