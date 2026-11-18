// ============================================================
// Yunusobod Family Hotel Oshxona — Mini App Controller
// ============================================================

const tg = window.Telegram?.WebApp;

// Telefon kamerasi rasmini (4000+ px, bir necha MB) yuklashdan oldin kichraytirish; xato bo'lsa asl fayl qaytadi
async function compressImage(file, maxSize = 1024, quality = 0.82) {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], (file.name || 'photo').replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch (e) {
    console.warn('Rasmni kichraytirib bo‘lmadi, asl fayl yuboriladi:', e);
    return file;
  }
}

// Foydalanuvchi kiritgan matnni (izoh, mahsulot nomi) HTML ga xavfsiz qo'yish
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[ch]));

// Backend'dagi src/paymentMethods.js bilan bir xil bo'lishi kerak
const PAYMENT_LABELS = {
  cash: '💵 Naqd',
  terminal: '🏧 Terminal',
  qrcode: '📱 QR kod',
  card_transfer: '💳 Kartadan kartaga',
  card: '💳 Karta (eski)',
};

// Kitchen API so'rovlariga token qo'shish; sessiya tugasa qayta PIN so'raladi
const nativeFetch = window.fetch.bind(window);
window.fetch = (url, options = {}) => {
  if (typeof url !== 'string' || !url.startsWith('/kitchen/api/') || url.startsWith('/kitchen/api/auth/')) {
    return nativeFetch(url, options);
  }
  const token = localStorage.getItem('oshxona_token');
  const headers = { ...(options.headers || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  return nativeFetch(url, { ...options, headers }).then(res => {
    if (res.status === 401) app.logout();
    return res;
  });
};

const app = {
  // State
  role: null, // 'owner' | 'seller'
  token: null,
  currentPin: '',
  categories: [],
  products: [],
  selectedCategory: 'all',
  searchQuery: '',
  cart: [], // Array of { productId, name, quantity, unitPrice, defaultPrice, allowPriceChange }
  paymentMethod: 'cash',
  supplyMode: 'new', // 'existing' | 'new' — index.html da sukut bo'yicha "Yangi tovar" tanlangan, shu bilan bir xil bo'lishi kerak

  // ============================================================
  // ORQAGA TUGMASI: telefon/Telegram "orqaga" ilovani yopmasdan ochiq oynani yopadi
  // ============================================================
  modalStack: [],
  ignoreNextPop: false,
  cartAddLog: [],      // "orqaga" bilan bekor qilish uchun savatga qo'shilgan mahsulotlar tartibi
  lastExitBackAt: 0,

  pushModal(id) {
    if (this.modalStack.includes(id)) return;
    this.modalStack.push(id);
    history.pushState({ kitchenModal: id }, '');
    this.updateBackButton();
  },

  // ✕ yoki backdrop bilan yopilganda tarixdagi yozuvni ham olib tashlaymiz
  popModal(id, fromHistory = false) {
    const idx = this.modalStack.indexOf(id);
    if (idx === -1) return;
    this.modalStack.splice(idx, 1);
    if (!fromHistory) {
      this.ignoreNextPop = true;
      history.back();
    }
    this.updateBackButton();
  },

  onHistoryBack() {
    if (this.ignoreNextPop) {
      this.ignoreNextPop = false;
      return;
    }
    const top = this.modalStack[this.modalStack.length - 1];
    const closers = {
      'modal-cart': () => this.closeCartModal(true),
      'modal-orders': () => this.closeOrdersModal(true),
      'modal-expense': () => this.closeExpenseModal(true),
      'modal-edit-prod': () => this.closeEditModal(true),
    };
    if (top && closers[top]) {
      closers[top]();
      return;
    }
    this.handleMainBack();
  },

  // Sahifa tarixiga "to'siq" yozuvi: orqaga bosilganda brauzer saytdan chiqib ketmasin
  ensureBackGuard() {
    if (!history.state?.kitchenGuard && !history.state?.kitchenModal) {
      history.pushState({ kitchenGuard: true }, '');
    }
  },

  handleMainBack() {
    if (this.undoLastCartAdd()) {
      this.ensureBackGuard();
      return;
    }
    if (Date.now() - this.lastExitBackAt < 2000) {
      if (tg) tg.close?.();
      else history.back();
      return;
    }
    this.lastExitBackAt = Date.now();
    this.showToast('Chiqish uchun yana bir marta orqaga bosing', 'warning');
    this.ensureBackGuard();
  },

  undoLastCartAdd() {
    while (this.cartAddLog.length > 0) {
      const productId = this.cartAddLog.pop();
      const index = this.cart.findIndex(item => item.productId === productId);
      if (index === -1) continue;
      const item = this.cart[index];
      item.quantity -= 1;
      if (item.quantity <= 0) this.cart.splice(index, 1);
      this.haptic('light');
      this.updateCartBar();
      this.showToast(`↩ "${item.name}" savatdan olindi`);
      return true;
    }
    return false;
  },

  updateBackButton() {
    if (!tg?.BackButton) return;
    if (this.modalStack.length > 0 || this.cart.length > 0) tg.BackButton.show();
    else tg.BackButton.hide();
  },

  // Initialize
  init() {
    window.addEventListener('popstate', () => this.onHistoryBack());
    this.ensureBackGuard();
    if (tg) {
      tg.ready();
      tg.expand();
      tg.BackButton?.onClick(() => history.back());
      try {
        tg.setHeaderColor('#ffffff');
        tg.setBackgroundColor('#f8fafc');
      } catch (e) {}
    }

    // Check saved session
    const savedRole = localStorage.getItem('oshxona_role');
    const savedToken = localStorage.getItem('oshxona_token');

    if (savedRole && savedToken) {
      this.role = savedRole;
      this.token = savedToken;
      this.showScreen(this.role === 'owner' ? 'screen-owner' : 'screen-seller');
      if (this.role === 'owner') {
        this.loadOwnerData();
      } else {
        this.loadSellerData();
      }
    } else {
      this.showScreen('screen-pin');
    }
  },

  // Haptic feedback helper
  haptic(type = 'light') {
    if (!tg?.HapticFeedback) {
      // Web: Android brauzerlari qisqa tebranishni qo'llaydi (iPhone Safari qo'llamaydi)
      const pattern = { success: [15, 40, 15], error: [40, 30, 40], warning: 30, heavy: 25, medium: 15 }[type] ?? 10;
      try { navigator.vibrate?.(pattern); } catch (e) {}
      return;
    }
    try {
      if (type === 'success' || type === 'error' || type === 'warning') {
        tg.HapticFeedback.notificationOccurred(type);
      } else {
        tg.HapticFeedback.impactOccurred(type);
      }
    } catch (e) {}
  },

  // Show Toast
  showToast(msg, type = 'success') {
    const toast = document.getElementById('toast');
    toast.className = `toast ${type}`;
    toast.innerText = msg;
    setTimeout(() => {
      toast.className = 'toast hidden';
    }, 3200);
  },

  // Navigation between main screens
  showScreen(screenId) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    const target = document.getElementById(screenId);
    if (target) target.classList.add('active');

    const nav = document.getElementById('main-bottom-nav');
    if (nav) {
      if (screenId === 'screen-pin') {
        nav.classList.add('hidden');
      } else {
        nav.classList.remove('hidden');
      }
    }

    const badge = document.getElementById('current-role-badge');
    if (badge) {
      badge.innerText = this.role === 'owner' ? '👑 Egasi' : '☕ Sotuvchi';
    }
  },

  // ============================================================
  // PIN CODE LOGIC
  // ============================================================
  enterDigit(digit) {
    if (this.currentPin.length >= 4) return;
    this.haptic('light');
    this.currentPin += digit;
    this.updatePinDots();

    if (this.currentPin.length === 4) {
      this.submitPin();
    }
  },

  deleteDigit() {
    if (this.currentPin.length === 0) return;
    this.haptic('light');
    this.currentPin = this.currentPin.slice(0, -1);
    this.updatePinDots();
    this.hidePinError();
  },

  clearPin() {
    this.haptic('light');
    this.currentPin = '';
    this.updatePinDots();
    this.hidePinError();
  },

  fillPin(code) {
    this.currentPin = code;
    this.updatePinDots();
    this.submitPin();
  },

  updatePinDots() {
    for (let i = 0; i < 4; i++) {
      const dot = document.getElementById(`dot-${i}`);
      if (i < this.currentPin.length) {
        dot.classList.add('filled');
      } else {
        dot.classList.remove('filled');
      }
    }
  },

  hidePinError() {
    const err = document.getElementById('pin-error');
    if (err) err.classList.add('hidden');
  },

  showPinError(msg = 'PIN kod noto‘g‘ri!') {
    const err = document.getElementById('pin-error');
    if (err) {
      err.innerText = msg;
      err.classList.remove('hidden');
    }
    this.haptic('error');
    setTimeout(() => {
      this.clearPin();
    }, 600);
  },

  async submitPin() {
    try {
      const res = await fetch('/kitchen/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: this.currentPin })
      });
      const data = await res.json();

      if (data.success) {
        this.haptic('success');
        this.role = data.role;
        this.token = data.token;
        localStorage.setItem('oshxona_role', this.role);
        localStorage.setItem('oshxona_token', this.token);
        this.currentPin = '';
        this.updatePinDots();

        if (this.role === 'owner') {
          this.showScreen('screen-owner');
          this.loadOwnerData();
        } else {
          this.showScreen('screen-seller');
          this.loadSellerData();
        }
      } else {
        this.showPinError(data.message || 'PIN kod noto‘g‘ri!');
      }
    } catch (e) {
      this.showPinError('Tarmoqqa ulanishda xatolik!');
    }
  },

  // Sotuvchi ekranidan Egasi PIN'i bilan owner sessiyasiga o'tish
  async loginAsOwner(pin) {
    try {
      const res = await fetch('/kitchen/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin })
      });
      const data = await res.json();
      if (!data.success || data.role !== 'owner') return false;
      this.role = 'owner';
      this.token = data.token;
      localStorage.setItem('oshxona_role', 'owner');
      localStorage.setItem('oshxona_token', data.token);
      return true;
    } catch (e) {
      return false;
    }
  },

  logout() {
    this.haptic('medium');
    localStorage.removeItem('oshxona_role');
    localStorage.removeItem('oshxona_token');
    this.role = null;
    this.token = null;
    this.cart = [];
    this.showScreen('screen-pin');
    this.clearPin();
  },

  // ============================================================
  // SELLER POS DATA & LOGIC
  // ============================================================
  async loadSellerData() {
    await this.fetchCategories();
    await this.fetchProducts();
    await this.fetchTodayStats();
  },

  async fetchCategories() {
    try {
      const res = await fetch('/kitchen/api/products/categories');
      const data = await res.json();
      if (data.success) {
        this.categories = data.data;
        this.renderCategoryTabs();
        this.populateSupplyCategories();
      }
    } catch (e) {
      console.error('Error fetching categories:', e);
    }
  },

  renderCategoryTabs() {
    const container = document.getElementById('seller-cat-tabs');
    if (!container) return;

    let html = `<button class="pos-cat-btn ${this.selectedCategory === 'all' ? 'active' : ''}" onclick="app.selectCategory('all')">✨ Barchasi</button>`;
    this.categories.forEach(c => {
      const isActive = String(this.selectedCategory) === String(c.id);
      html += `<button class="pos-cat-btn ${isActive ? 'active' : ''}" onclick="app.selectCategory(${c.id})">${c.icon || '🍽'} ${c.name}</button>`;
    });
    container.innerHTML = html;
  },

  selectCategory(catId) {
    this.haptic('light');
    this.selectedCategory = catId;
    this.renderCategoryTabs();
    this.renderProductsGrid();
  },

  async fetchProducts() {
    try {
      const res = await fetch('/kitchen/api/products');
      const data = await res.json();
      if (data.success) {
        this.products = data.data;
        this.renderProductsGrid();
        this.populateSupplyProductSelect();
        this.renderOwnerStockTable();
      }
    } catch (e) {
      console.error('Error fetching products:', e);
    }
  },

  filterProducts() {
    const input = document.getElementById('seller-search');
    this.searchQuery = input ? input.value.trim().toLowerCase() : '';
    this.renderProductsGrid();
  },

  renderProductsGrid() {
    const grid = document.getElementById('products-grid');
    if (!grid) return;

    let filtered = this.products;

    if (this.selectedCategory !== 'all') {
      filtered = filtered.filter(p => String(p.category_id) === String(this.selectedCategory));
    }

    if (this.searchQuery) {
      filtered = filtered.filter(p => p.name.toLowerCase().includes(this.searchQuery));
    }

    if (this.products.length === 0 || filtered.length === 0) {
      grid.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; padding: 40px 10px; color: var(--text-muted); font-size: 15px; font-weight: 500;">
          Mahsulot yo'q
        </div>
      `;
      return;
    }

    let html = '';
    filtered.forEach(p => {
      const tracked = p.track_stock !== false;
      // Qoldiq hisoblanmaydigan mahsulot (setlar): doim sotiladi, qoldiq yozuvi chiqmaydi
      const stock = tracked ? (parseFloat(p.stock_quantity) || 0) : Infinity;
      let stockClass = 'ok';
      let stockTagText = `📦 ${stock} ta`;
      let stockStatusBar = `<div class="pos-stock-status-bar ok">Qoldiq: <strong>${stock} dona</strong></div>`;

      if (!tracked) {
        stockTagText = '🍽 Set';
        stockStatusBar = '';
      } else if (stock <= 0) {
        stockClass = 'out';
        stockTagText = '❌ Tugagan';
        stockStatusBar = `<div class="pos-stock-status-bar out">Qoldiq: <strong>0 dona (Tugagan)</strong></div>`;
      } else if (stock <= 5) {
        stockClass = 'low';
        stockTagText = `⚠️ ${stock} ta qoldi`;
        stockStatusBar = `<div class="pos-stock-status-bar low">Qoldiq: <strong>${stock} dona qoldi!</strong></div>`;
      }

      // Check if item is already in cart
      const cartItem = this.cart.find(c => c.productId === p.id);
      const inCartQty = cartItem ? cartItem.quantity : 0;
      const cardClass = inCartQty > 0 ? 'pos-card in-cart' : 'pos-card';

      const imgHtml = p.image_url 
        ? `<img src="${p.image_url}" class="pos-card-img" alt="${p.name}" loading="lazy" onerror="this.onerror=null; this.src=''; this.parentNode.innerHTML='<span class=\\'pos-card-emoji\\'>${p.category_icon || '🍽'}</span>';">`
        : `<span class="pos-card-emoji">${p.category_icon || '🍽'}</span>`;

      html += `
        <div class="${cardClass} ${stock <= 0 ? 'is-out-of-stock' : ''}" onclick="app.addToCart(${p.id})">
          <div class="pos-card-top">
            <div class="pos-card-icon-box">
              ${imgHtml}
            </div>
            <span class="pos-stock-tag ${stockClass}">${stockTagText}</span>
          </div>

          <div class="pos-card-name">${p.name}</div>
          ${stockStatusBar}

          <div class="pos-card-bottom">
            <span class="pos-card-price">${this.formatMoney(p.selling_price)}</span>
            ${inCartQty > 0 
              ? `<span class="pos-qty-badge">${inCartQty} ta olindi</span>`
              : (stock <= 0 
                  ? `<span class="pos-out-tag">Tugagan</span>` 
                  : `<button class="pos-add-btn" type="button">+</button>`)}
          </div>
        </div>
      `;
    });

    grid.innerHTML = html;
  },

  async fetchTodayStats() {
    try {
      const res = await fetch('/kitchen/api/stats/balance');
      const data = await res.json();
      if (data.success) {
        const today = data.data.today;
        const salesEl = document.getElementById('seller-today-sales');
        if (salesEl) salesEl.innerText = this.formatMoney(today.sales);
        const cashEl = document.getElementById('seller-cash-register');
        if (cashEl) cashEl.innerText = this.formatMoney(data.data.financials.cash_in_register);
      }
    } catch (e) {
      console.error('Error fetching stats:', e);
    }
  },

  // ============================================================
  // CART & BOTTOM NAVIGATION
  // ============================================================
  addToCart(productId) {
    this.haptic('medium');
    const product = this.products.find(p => p.id === productId);
    if (!product) return;

    const tracked = product.track_stock !== false;
    const stock = tracked ? (parseFloat(product.stock_quantity) || 0) : Infinity;
    const existing = this.cart.find(item => item.productId === productId);
    const inCartQty = existing ? existing.quantity : 0;

    if (stock <= 0) {
      this.showToast(`❌ "${product.name}" omborda qolmagan!`, 'error');
      return;
    }

    if (inCartQty >= stock) {
      this.showToast(`⚠️ Omborda bor-yo'g'i ${stock} dona qolgan!`, 'warning');
      return;
    }

    if (existing) {
      existing.quantity += 1;
    } else {
      this.cart.push({
        productId: product.id,
        name: product.name,
        quantity: 1,
        unitPrice: parseFloat(product.selling_price) || 0,
        defaultPrice: parseFloat(product.selling_price) || 0,
        allowPriceChange: !!product.allow_price_change
      });
    }

    this.cartAddLog.push(product.id);
    this.updateCartBar();
    const remaining = stock - (inCartQty + 1);
    this.showToast(tracked ? `+1 "${product.name}" (Qoldiq: ${remaining} ta)` : `+1 "${product.name}"`);
  },

  updateCartBar() {
    const bar = document.getElementById('cart-bar');
    const countEl = document.getElementById('cart-count');
    const totalEl = document.getElementById('cart-bar-total');

    const totalQty = this.cart.reduce((sum, item) => sum + item.quantity, 0);
    const totalSum = this.cart.reduce((sum, item) => sum + (item.quantity * item.unitPrice), 0);

    if (bar) {
      if (totalQty > 0) {
        bar.classList.remove('hidden');
        if (countEl) countEl.innerText = totalQty;
        if (totalEl) totalEl.innerText = this.formatMoney(totalSum);
      } else {
        bar.classList.add('hidden');
      }
    }

    // Refresh grid to update in-cart badge
    this.renderProductsGrid();

    if (this.cart.length === 0) this.cartAddLog = [];
    this.updateBackButton();
  },

  async navTo(tab) {
    this.haptic('light');
    document.querySelectorAll('.nav-tab-btn').forEach(b => b.classList.remove('active'));

    const btn = document.getElementById(`tab-btn-${tab}`);
    if (btn) btn.classList.add('active');

    if (tab === 'home') {
      this.showScreen('screen-seller');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (tab === 'catalog') {
      this.showScreen('screen-seller');
      const search = document.getElementById('seller-search');
      if (search) search.focus();
      const catBar = document.getElementById('seller-cat-tabs');
      if (catBar) catBar.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else if (tab === 'cart') {
      this.openCartModal();
    } else if (tab === 'balance') {
      if (this.role === 'owner') {
        this.showScreen('screen-owner');
        this.switchOwnerTab('balans');
      } else {
        const pin = prompt("Balans va hisob-kitobni ko'rish uchun Biznes Egasi PIN kodini kiriting:");
        if (pin !== null && await this.loginAsOwner(pin)) {
          this.showScreen('screen-owner');
          this.loadOwnerData();
          this.switchOwnerTab('balans');
        } else if (pin !== null) {
          this.showToast('PIN noto\'g\'ri!', 'error');
        }
      }
    } else if (tab === 'admin') {
      if (this.role === 'owner') {
        this.showScreen('screen-owner');
        this.switchOwnerTab('kirim');
      } else {
        const pin = prompt("Biznes Egasi PIN kodini kiriting (Admin):");
        if (pin !== null && await this.loginAsOwner(pin)) {
          this.showScreen('screen-owner');
          this.loadOwnerData();
        } else if (pin !== null) {
          this.showToast('PIN noto\'g\'ri!', 'error');
        }
      }
    }
  },

  openCartModal() {
    this.haptic('light');
    this.renderCartModal();
    const modal = document.getElementById('modal-cart');
    if (modal) modal.classList.remove('hidden');
    this.pushModal('modal-cart');
  },

  closeCartModal(fromHistory = false) {
    const modal = document.getElementById('modal-cart');
    if (modal) modal.classList.add('hidden');
    this.popModal('modal-cart', fromHistory);
  },

  renderCartModal() {
    const list = document.getElementById('cart-items-list');
    const modalTotal = document.getElementById('cart-modal-total');
    if (!list) return;

    if (this.cart.length === 0) {
      list.innerHTML = `<p style="text-align: center; color: var(--text-muted); padding: 20px;">Savat bo‘sh</p>`;
      if (modalTotal) modalTotal.innerText = '0 so\'m';
      return;
    }

    let html = '';
    let grandTotal = 0;

    this.cart.forEach((item, index) => {
      const subtotal = item.quantity * item.unitPrice;
      grandTotal += subtotal;

      html += `
        <div class="cart-item">
          <div class="cart-item-header">
            <span class="cart-item-title">${item.name}</span>
            <button class="cart-item-del-btn" onclick="app.removeCartItem(${index})">🗑</button>
          </div>

          ${item.allowPriceChange ? `
          <!-- Narxni tushirish: faqat ruxsat berilgan kategoriyada (shirinliklar) -->
          <div class="cart-price-override-row">
            <span class="price-override-label">✏️ Narxni tushirish (so'm):</span>
            <input type="number" inputmode="numeric"
                   class="price-override-input"
                   value="${item.unitPrice}"
                   min="1" max="${item.defaultPrice}" step="500"
                   onchange="app.onCartPriceChange(${index}, this.value)">
          </div>
          ${item.unitPrice < item.defaultPrice ? `<div class="cart-discount-note">Asl narx ${this.formatMoney(item.defaultPrice)} · chegirma ${this.formatMoney((item.defaultPrice - item.unitPrice) * item.quantity)}</div>` : ''}
          ` : `<div class="cart-fixed-price">${this.formatMoney(item.unitPrice)} / dona</div>`}

          <div class="cart-item-controls">
            <div class="qty-counter">
              <button class="qty-btn" onclick="app.changeCartQty(${index}, -1)">−</button>
              <span class="qty-val">${item.quantity}</span>
              <button class="qty-btn" onclick="app.changeCartQty(${index}, 1)">+</button>
            </div>
            <span class="item-subtotal">${this.formatMoney(subtotal)}</span>
          </div>
        </div>
      `;
    });

    list.innerHTML = html;
    if (modalTotal) modalTotal.innerText = this.formatMoney(grandTotal);
  },

  changeCartQty(index, delta) {
    this.haptic('light');
    if (!this.cart[index]) return;
    this.cart[index].quantity += delta;
    if (this.cart[index].quantity <= 0) {
      this.cart.splice(index, 1);
    }
    this.updateCartBar();
    this.renderCartModal();
  },

  removeCartItem(index) {
    this.haptic('light');
    this.cart.splice(index, 1);
    this.updateCartBar();
    this.renderCartModal();
  },

  onCartPriceChange(index, newPriceVal) {
    const item = this.cart[index];
    if (!item || !item.allowPriceChange) return;
    const val = parseFloat(newPriceVal);
    if (isNaN(val) || val <= 0) {
      this.showToast('Narx 0 dan katta bo‘lishi kerak', 'error');
    } else if (val > item.defaultPrice) {
      this.showToast(`Narxni faqat tushirish mumkin (asl narx ${this.formatMoney(item.defaultPrice)})`, 'warning');
    } else {
      item.unitPrice = val;
      this.haptic('light');
      this.updateCartBar();
    }
    this.renderCartModal();
  },

  setPaymentMethod(method) {
    this.paymentMethod = method;
    this.haptic('light');
  },

  async submitOrder() {
    if (this.cart.length === 0) {
      this.showToast('Savat bo‘sh!', 'error');
      return;
    }

    const btn = document.getElementById('btn-checkout');
    if (btn) btn.disabled = true;

    try {
      const note = document.getElementById('order-note')?.value || '';
      const orderPayload = {
        items: this.cart.map(item => ({
          product_id: item.productId,
          name: item.name,
          quantity: item.quantity,
          unit_price: item.unitPrice
        })),
        payment_method: this.paymentMethod,
        seller_name: 'Universal Sotuvchi',
        note: note
      };

      const res = await fetch('/kitchen/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(orderPayload)
      });
      const data = await res.json();

      if (data.success) {
        this.haptic('success');
        this.showToast('✅ Savdo muvaffaqiyatli amalga oshirildi!');
        this.cart = [];
        this.updateCartBar();
        this.closeCartModal();
        if (document.getElementById('order-note')) document.getElementById('order-note').value = '';
        await this.fetchProducts();
        await this.fetchTodayStats();
      } else {
        this.haptic('error');
        this.showToast(data.message || 'Xatolik yuz berdi', 'error');
      }
    } catch (e) {
      this.showToast('Tarmoq xatosi!', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  },

  // ============================================================
  // TODAY ORDERS MODAL
  // ============================================================
  async openOrdersModal() {
    this.haptic('light');
    const modal = document.getElementById('modal-orders');
    if (modal) modal.classList.remove('hidden');
    this.pushModal('modal-orders');
    // Har ochilganda bugungi kun (qurilma vaqti)
    const now = new Date();
    const dateEl = document.getElementById('seller-orders-date');
    if (dateEl) dateEl.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    await this.loadSellerOrders();
  },

  async loadSellerOrders() {
    const list = document.getElementById('seller-orders-list');
    const date = document.getElementById('seller-orders-date')?.value;
    if (list) list.innerHTML = `<p style="text-align: center; padding: 20px;">Yuklanmoqda...</p>`;
    try {
      const res = await fetch(`/kitchen/api/orders?limit=500${date ? `&date=${date}` : ''}`);
      const data = await res.json();
      if (data.success) {
        this.renderOrdersList(data.data);
      }
    } catch (e) {
      if (list) list.innerHTML = `<p style="color: var(--danger); text-align: center;">Xatolik!</p>`;
    }
  },

  // ============================================================
  // KASSADAN XARAJAT (sotuvchi)
  // ============================================================
  todayISO() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  },

  openExpenseModal() {
    this.haptic('light');
    const select = document.getElementById('expense-product');
    if (select) {
      const options = [...this.products]
        .filter(p => p.is_active !== false)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(p => `<option value="${p.id}">${escapeHtml(p.name)}</option>`)
        .join('');
      select.innerHTML = `<option value="">— Yo'q, boshqa xarajat —</option>${options}`;
    }
    document.getElementById('expense-form')?.reset();
    this.onExpenseProductChange();
    document.getElementById('modal-expense')?.classList.remove('hidden');
    this.pushModal('modal-expense');
    this.loadSellerExpenses();
  },

  closeExpenseModal(fromHistory = false) {
    document.getElementById('modal-expense')?.classList.add('hidden');
    this.popModal('modal-expense', fromHistory);
  },

  onExpenseProductChange() {
    const hasProduct = !!document.getElementById('expense-product')?.value;
    document.getElementById('expense-qty-group')?.classList.toggle('hidden', !hasProduct);
    const qty = document.getElementById('expense-qty');
    if (qty) qty.required = hasProduct;
    document.getElementById('expense-note-req')?.classList.toggle('hidden', hasProduct);
  },

  async submitExpense(event) {
    event.preventDefault();
    const amount = parseFloat(document.getElementById('expense-amount')?.value);
    const productId = document.getElementById('expense-product')?.value || null;
    const quantity = parseFloat(document.getElementById('expense-qty')?.value);
    const note = document.getElementById('expense-note')?.value.trim() || '';

    if (!(amount > 0)) return this.showToast('Summani kiriting', 'error');
    if (productId && !(quantity > 0)) return this.showToast('Nechta olib kelganingizni kiriting', 'error');
    if (!productId && !note) return this.showToast('Nimaga sarflanganini yozing', 'error');

    const productName = productId ? this.products.find(p => String(p.id) === String(productId))?.name : null;
    const what = productName ? `${productName} × ${quantity}` : note;
    if (!confirm(`Kassadan ${this.formatMoney(amount)} xarajat yozilsinmi?\n${what}`)) return;

    const btn = document.getElementById('btn-submit-expense');
    if (btn) btn.disabled = true;
    try {
      const res = await fetch('/kitchen/api/cash/expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount, note, product_id: productId, quantity: productId ? quantity : null })
      });
      const data = await res.json();
      if (data.success) {
        this.haptic('success');
        this.showToast('✅ Xarajat yozildi');
        document.getElementById('expense-form')?.reset();
        this.onExpenseProductChange();
        this.loadSellerExpenses();
        this.fetchTodayStats();
        if (productId) this.fetchProducts();
      } else {
        this.showToast(data.message || 'Xatolik', 'error');
      }
    } catch (e) {
      this.showToast('Tarmoq xatosi!', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  },

  async loadSellerExpenses() {
    const list = document.getElementById('expense-today-list');
    try {
      const res = await fetch('/kitchen/api/cash/expenses');
      const data = await res.json();
      if (!data.success) return;
      const totalEl = document.getElementById('expense-today-total');
      if (totalEl) totalEl.innerText = data.data.expenses.length ? `— ${this.formatMoney(data.data.total)}` : '';
      this.renderExpenseList(list, data.data.expenses, false);
    } catch (e) {
      if (list) list.innerHTML = `<p style="color: var(--danger); text-align: center;">Xatolik!</p>`;
    }
  },

  renderExpenseList(container, expenses, canCancel) {
    if (!container) return;
    if (expenses.length === 0) {
      container.innerHTML = `<p style="text-align: center; color: var(--text-dim); padding: 10px;">Xarajat yo'q</p>`;
      return;
    }
    container.innerHTML = expenses.map(e => {
      const d = new Date(e.created_at);
      const dateStr = `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      const what = e.product_name ? `📦 ${escapeHtml(e.product_name)} × ${parseFloat(e.quantity)}` : '🧾 Boshqa xarajat';
      return `
        <div class="history-item">
          <div class="history-item-left">
            <span class="history-item-title">💸 ${this.formatMoney(e.amount)}</span>
            <span class="history-item-date">${dateStr} • ${what}${e.note ? ` • ${escapeHtml(e.note)}` : ''}</span>
          </div>
          <div class="history-item-right">
            ${canCancel ? `<button class="supply-cancel-btn" onclick="app.cancelExpense(${e.id})" title="Bekor qilish">🗑</button>` : `<span class="history-item-sub">${e.recorded_by === 'owner' ? '👑 Egasi' : '☕ Sotuvchi'}</span>`}
          </div>
        </div>`;
    }).join('');
  },

  closeOrdersModal(fromHistory = false) {
    const modal = document.getElementById('modal-orders');
    if (modal) modal.classList.add('hidden');
    this.popModal('modal-orders', fromHistory);
  },

  renderOrdersList(orders) {
    const list = document.getElementById('seller-orders-list');
    if (!list) return;

    const summary = document.getElementById('seller-orders-summary');
    if (summary) {
      const total = orders.reduce((sum, o) => sum + parseFloat(o.total_amount || 0), 0);
      summary.innerHTML = orders.length
        ? `<span>${orders.length} ta chek</span><b>${this.formatMoney(total)}</b>`
        : '';
    }

    if (orders.length === 0) {
      list.innerHTML = `<p style="text-align: center; color: var(--text-muted); padding: 30px;">Hali cheklar mavjud emas</p>`;
      return;
    }

    let html = '';
    orders.forEach(o => {
      const items = (Array.isArray(o.items) ? o.items : []).filter(i => i && i.product_name);
      const itemsHtml = items.map(i => `
        <div class="order-item-line">
          <span>${escapeHtml(i.product_name)} <small>${parseFloat(i.quantity)} × ${i.list_price && parseFloat(i.list_price) > parseFloat(i.unit_price) ? `<s>${this.formatMoneyNum(i.list_price)}</s> ` : ''}${this.formatMoneyNum(i.unit_price)}</small></span>
          <b>${this.formatMoneyNum(i.total_price)}</b>
        </div>`).join('');
      const timeStr = new Date(o.created_at).toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' });

      html += `
        <div class="order-card">
          <div class="order-card-head">
            <span class="order-number">🧾 #${o.order_number}</span>
            <span class="order-time">⏰ ${timeStr}</span>
          </div>
          <div class="order-items-snippet">${itemsHtml || 'Mahsulotlar'}</div>
          ${o.note ? `<div class="order-note-line">📝 ${escapeHtml(o.note)}</div>` : ''}
          <div class="order-card-footer">
            <span class="order-pay-tag">${PAYMENT_LABELS[o.payment_method] || o.payment_method}</span>
            <span class="order-total-val">${this.formatMoney(o.total_amount)}</span>
          </div>
        </div>
      `;
    });

    list.innerHTML = html;
  },

  // ============================================================
  // OWNER DASHBOARD LOGIC
  // ============================================================
  switchOwnerTab(tabName) {
    this.haptic('light');
    document.querySelectorAll('.owner-tab-link').forEach(btn => btn.classList.remove('active'));
    document.querySelectorAll('.owner-tab-pane').forEach(p => {
      p.classList.remove('active');
      p.classList.add('hidden');
    });

    const activeBtn = Array.from(document.querySelectorAll('.owner-tab-link')).find(b => b.getAttribute('onclick')?.includes(`'${tabName}'`));
    if (activeBtn) activeBtn.classList.add('active');

    const targetTab = document.getElementById(`tab-${tabName}`);
    if (targetTab) {
      targetTab.classList.remove('hidden');
      targetTab.classList.add('active');
    }

    if (tabName === 'balans') this.loadOwnerBalance();
    if (tabName === 'ombor') this.renderOwnerStockTable();
    if (tabName === 'tarix') this.loadOwnerSuppliesHistory();
  },

  openNewProductForm(existingProductId = null) {
    this.haptic('light');
    this.switchOwnerTab('kirim');
    if (existingProductId) {
      this.setSupplyMode('existing');
      const select = document.getElementById('supply-product-select');
      if (select) {
        select.value = existingProductId;
        this.onSupplyProductChange();
      }
    } else {
      this.setSupplyMode('new');
      setTimeout(() => {
        const input = document.getElementById('supply-new-name');
        if (input) {
          input.focus();
          input.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 150);
    }
  },

  async loadOwnerData() {
    await this.fetchCategories();
    await this.fetchProducts();
    await this.loadOwnerBalance();
    if (this.products.length === 0) {
      this.setSupplyMode('new');
    }
  },

  setSupplyMode(mode) {
    this.supplyMode = mode;
    this.haptic('light');
    const btnExisting = document.getElementById('btn-mode-existing');
    const btnNew = document.getElementById('btn-mode-new');
    const groupExisting = document.getElementById('group-existing-product');
    const groupNew = document.getElementById('group-new-product');

    if (mode === 'existing') {
      btnExisting?.classList.add('active');
      btnNew?.classList.remove('active');
      groupExisting?.classList.remove('hidden');
      groupNew?.classList.add('hidden');
    } else {
      btnNew?.classList.add('active');
      btnExisting?.classList.remove('active');
      groupNew?.classList.remove('hidden');
      groupExisting?.classList.add('hidden');
    }
  },

  populateSupplyProductSelect() {
    const select = document.getElementById('supply-product-select');
    if (!select) return;

    let html = `<option value="">-- Mavjud mahsulotni tanlang --</option>`;
    this.products.filter(p => p.track_stock !== false).forEach(p => {
      html += `<option value="${p.id}" data-cost="${p.cost_price}" data-sell="${p.selling_price}" data-purchase="${p.purchase_price ?? ''}">${p.name} (Qoldiq: ${p.stock_quantity})</option>`;
    });
    select.innerHTML = html;
  },

  populateSupplyCategories() {
    const select = document.getElementById('supply-new-category');
    if (!select) return;

    let html = '';
    this.categories.forEach(c => {
      html += `<option value="${c.id}">${c.icon || '🍽'} ${c.name}</option>`;
    });
    select.innerHTML = html;
  },

  onSupplyProductChange() {
    const select = document.getElementById('supply-product-select');
    if (!select) return;
    const opt = select.options[select.selectedIndex];
    if (opt && opt.value) {
      // Mavjud mahsulot: joriy sotuv va xarid narxlari oldindan to'ldiriladi (o'zgartirish mumkin)
      const sell = opt.getAttribute('data-sell') || opt.getAttribute('data-cost');
      const purchase = opt.getAttribute('data-purchase');
      const costInput = document.getElementById('supply-cost');
      const purchaseInput = document.getElementById('supply-purchase');
      if (costInput && sell) costInput.value = parseFloat(sell);
      if (purchaseInput) purchaseInput.value = purchase ? parseFloat(purchase) : '';
      this.calcSupplyTotal();
    }
  },

  previewSupplyImage(event) {
    const file = event.target.files[0];
    if (!file) return;

    const preview = document.getElementById('supply-img-preview');
    const placeholder = document.getElementById('supply-preview-placeholder');

    const reader = new FileReader();
    reader.onload = (e) => {
      if (preview && placeholder) {
        preview.src = e.target.result;
        preview.classList.remove('hidden');
        placeholder.classList.add('hidden');
      }
    };
    reader.readAsDataURL(file);
  },

  calcSupplyTotal() {
    const qty = parseFloat(document.getElementById('supply-qty')?.value) || 0;
    const cost = parseFloat(document.getElementById('supply-cost')?.value) || 0;
    const purchase = parseFloat(document.getElementById('supply-purchase')?.value) || 0;
    const set = (id, val) => { const el = document.getElementById(id); if (el) el.innerText = this.formatMoney(val); };
    set('supply-total-sum', qty * cost);
    set('supply-purchase-sum', qty * purchase);
    set('supply-profit-sum', qty * (cost - purchase));
  },

  async handleSupplySubmit(event) {
    event.preventDefault();
    const btn = document.getElementById('btn-submit-supply');
    if (btn) btn.disabled = true;

    try {
      const formData = new FormData();
      const qty = document.getElementById('supply-qty')?.value;
      const cost = document.getElementById('supply-cost')?.value;
      const purchase = document.getElementById('supply-purchase')?.value;
      const note = document.getElementById('supply-note')?.value;

      formData.append('quantity', qty);
      formData.append('cost_price', cost);
      formData.append('selling_price', cost);
      formData.append('purchase_price', purchase);
      formData.append('note', note || '');
      formData.append('supplied_by', 'owner');

      if (this.supplyMode === 'existing') {
        const prodId = document.getElementById('supply-product-select')?.value;
        if (!prodId) {
          this.showToast('Mahsulotni tanlang!', 'error');
          if (btn) btn.disabled = false;
          return;
        }
        formData.append('product_id', prodId);
      } else {
        const newName = document.getElementById('supply-new-name')?.value;
        const catId = document.getElementById('supply-new-category')?.value;
        const imgFile = document.getElementById('supply-image')?.files[0];

        if (!newName || !newName.trim()) {
          this.showToast('Yangi mahsulot nomini kiriting!', 'error');
          if (btn) btn.disabled = false;
          return;
        }

        formData.append('new_product_name', newName.trim());
        formData.append('category_id', catId);
        if (imgFile) {
          formData.append('image', await compressImage(imgFile));
        }
      }

      const res = await fetch('/kitchen/api/supplies', {
        method: 'POST',
        body: formData
      });
      const data = await res.json();

      if (data.success) {
        this.haptic('success');
        this.showToast('✅ Tovar muvaffaqiyatli kirim qilindi!');
        document.getElementById('supply-form').reset();
        document.getElementById('supply-img-preview')?.classList.add('hidden');
        document.getElementById('supply-preview-placeholder')?.classList.remove('hidden');
        this.calcSupplyTotal();
        await this.fetchProducts();
        await this.loadOwnerBalance();
      } else {
        this.showToast(data.message || 'Xatolik yuz berdi', 'error');
      }
    } catch (e) {
      this.showToast('Tarmoq xatosi!', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  },

  // Owner Financial Balance
  async loadOwnerBalance() {
    try {
      const res = await fetch('/kitchen/api/stats/balance');
      const data = await res.json();
      if (data.success) {
        const fin = data.data.financials;
        const setText = (id, value) => { const el = document.getElementById(id); if (el) el.innerText = this.formatMoney(value); };
        setText('owner-cash-register', fin.cash_in_register);
        setText('owner-cash-sales', fin.cash_sales);
        setText('owner-total-expenses', fin.total_expenses);
        setText('owner-total-payouts', fin.total_payouts);
        const inv = data.data.inventory;
        setText('owner-stock-value', inv.stock_value);
        const invSub = document.getElementById('owner-stock-value-sub');
        if (invSub) invSub.innerText = `Qoldiq × sotuv narxi • ${inv.total_products} ta mahsulot`;


        this.loadOwnerPayoutsList();
        this.loadOwnerPaymentsReport();
        this.loadOwnerExpenses();
      }
    } catch (e) {
      console.error('Error loading balance:', e);
    }
  },

  async loadOwnerProfit(from, to) {
    const box = document.getElementById('owner-profit-report');
    if (!box) return;
    try {
      const res = await fetch(`/kitchen/api/stats/profit?from=${from}&to=${to}`);
      const data = await res.json();
      if (!data.success) throw new Error(data.message);
      const p = data.data;
      box.innerHTML = `
        <div class="payments-report-row"><span>🛒 Savdo</span><span class="payments-report-amount">${this.formatMoney(p.sales)}</span></div>
        <div class="payments-report-row"><span>− 📦 Sotilganlarning xarid narxi</span><span class="payments-report-amount">${this.formatMoney(p.purchase_cost)}</span></div>
        <div class="payments-report-row total profit-row"><span>💰 Foyda</span><span class="payments-report-amount">${this.formatMoney(p.profit)}</span></div>
        ${p.items_without_cost > 0 ? `<div class="profit-note">⚠️ ${p.items_without_cost} ta eski sotuvda xarid narxi yo'q — foydaga kirmadi</div>` : ''}`;
    } catch (e) {
      box.innerHTML = '<div class="payments-report-row muted">Foydani hisoblab bo‘lmadi</div>';
    }
  },

  async loadOwnerPaymentsReport() {
    // Sana tanlanmagan bo'lsa bugungi kun (qurilma vaqti)
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const fromEl = document.getElementById('owner-payments-from');
    const toEl = document.getElementById('owner-payments-to');
    if (fromEl && !fromEl.value) fromEl.value = today;
    if (toEl && !toEl.value) toEl.value = today;
    let from = fromEl?.value || today;
    let to = toEl?.value || today;
    if (from > to) [from, to] = [to, from];

    const box = document.getElementById('owner-payments-report');
    if (!box) return;
    try {
      this.loadOwnerProfit(from, to);
      const res = await fetch(`/kitchen/api/stats/payments?from=${from}&to=${to}`);
      const data = await res.json();
      if (!data.success) throw new Error(data.message);
      const { methods, total, orders } = data.data;
      box.innerHTML = methods.map(m => `
        <div class="payments-report-row">
          <span>${m.label}</span>
          <span class="payments-report-amount">${this.formatMoney(m.amount)} <small>(${m.orders} ta)</small></span>
        </div>`).join('') + `
        <div class="payments-report-row total">
          <span>Jami</span>
          <span class="payments-report-amount">${this.formatMoney(total)} <small>(${orders} ta chek)</small></span>
        </div>`;
    } catch (e) {
      box.innerHTML = '<div class="payments-report-row muted">Hisobotni yuklab bo‘lmadi</div>';
    }
  },

  async handleOwnerPayoutSubmit(event) {
    event.preventDefault();
    const btn = document.getElementById('btn-submit-owner-payout');
    const amount = document.getElementById('owner-payout-amount')?.value;
    const note = document.getElementById('owner-payout-note')?.value;

    if (!amount || parseFloat(amount) <= 0) {
      this.showToast('Summani to‘g‘ri kiriting', 'error');
      return;
    }

    if (btn) btn.disabled = true;

    try {
      const res = await fetch('/kitchen/api/payouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: parseFloat(amount),
          payment_type: 'cash',
          note: note,
          recorded_by: 'owner'
        })
      });
      const data = await res.json();

      if (data.success) {
        this.haptic('success');
        this.showToast('✅ Kassadan olingan pul yozildi');
        document.getElementById('owner-payout-form').reset();
        await this.loadOwnerBalance();
      } else {
        this.showToast(data.message || 'Xatolik', 'error');
      }
    } catch (e) {
      this.showToast('Tarmoq xatosi!', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  },

  async loadOwnerExpenses() {
    const fromEl = document.getElementById('owner-expenses-from');
    const toEl = document.getElementById('owner-expenses-to');
    const today = this.todayISO();
    if (fromEl && !fromEl.value) fromEl.value = today;
    if (toEl && !toEl.value) toEl.value = today;
    let from = fromEl?.value || today;
    let to = toEl?.value || today;
    if (from > to) [from, to] = [to, from];

    const list = document.getElementById('owner-expenses-list');
    try {
      const res = await fetch(`/kitchen/api/cash/expenses?from=${from}&to=${to}`);
      const data = await res.json();
      if (!data.success) return;
      this.ownerExpenses = data.data.expenses;
      const summary = document.getElementById('owner-expenses-summary');
      if (summary) {
        summary.innerHTML = data.data.expenses.length
          ? `<span>${data.data.expenses.length} ta xarajat</span><b>${this.formatMoney(data.data.total)}</b>`
          : '';
      }
      this.renderExpenseList(list, data.data.expenses, true);
    } catch (e) {
      if (list) list.innerHTML = `<p style="color: var(--danger); text-align: center;">Xatolik!</p>`;
    }
  },

  async cancelExpense(id) {
    const e = (this.ownerExpenses || []).find(x => x.id === id);
    if (!e) return;
    const what = e.product_name ? `${e.product_name} × ${parseFloat(e.quantity)} (qoldiqdan ham ayriladi)` : (e.note || '');
    if (!confirm(`${this.formatMoney(e.amount)} xarajat bekor qilinsinmi?\n${what}\n\nSumma kassa hisobiga qaytadi.`)) return;
    try {
      const res = await fetch(`/kitchen/api/cash/expenses/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        this.haptic('success');
        this.showToast('✅ Xarajat bekor qilindi');
        await this.loadOwnerBalance();
      } else {
        this.showToast(data.message || 'Xatolik', 'error');
      }
    } catch (err) {
      this.showToast('Tarmoq xatosi!', 'error');
    }
  },

  async loadOwnerPayoutsList() {
    const container = document.getElementById('owner-payouts-list');
    if (!container) return;

    try {
      const res = await fetch('/kitchen/api/payouts?limit=15');
      const data = await res.json();
      if (data.success) {
        if (data.data.length === 0) {
          container.innerHTML = `<p style="text-align: center; color: var(--text-dim); padding: 10px;">Pul topshirishlar tarixi bo'sh</p>`;
          return;
        }

        let html = '';
        data.data.forEach(p => {
          const d = new Date(p.created_at);
          const dateStr = `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
          html += `
            <div class="history-item">
              <div class="history-item-left">
                <span class="history-item-title">💵 ${this.formatMoney(p.amount)}</span>
                <span class="history-item-date">${dateStr} • ${p.note || 'Izohsiz'}</span>
              </div>
              <div class="history-item-right">
                <span class="history-item-sub">${p.recorded_by === 'owner' ? '👑 Egasi oldi' : '☕ Sotuvchi berdi'}</span>
              </div>
            </div>
          `;
        });
        container.innerHTML = html;
      }
    } catch (e) {}
  },

  // Owner Stock Inventory Table
  filterOwnerStock() {
    const val = document.getElementById('owner-stock-search')?.value.toLowerCase() || '';
    this.renderOwnerStockTable(val);
  },

  renderOwnerStockTable(filter = '') {
    const tbody = document.getElementById('owner-stock-tbody');
    if (!tbody) return;

    let prods = this.products;
    if (filter) {
      prods = prods.filter(p => p.name.toLowerCase().includes(filter));
    }

    if (prods.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="5" style="text-align: center; padding: 30px 10px; color: var(--text-muted); font-size: 14px;">
            Mahsulot yo'q
          </td>
        </tr>
      `;
      return;
    }

    let html = '';
    prods.forEach(p => {
      const stock = parseFloat(p.stock_quantity) || 0;
      let stockBadgeClass = 'owner-stock-ok';
      let stockLabel = `✅ ${stock} dona`;

      if (p.track_stock === false) {
        stockLabel = 'Qoldiq hisoblanmaydi';
      } else if (stock <= 0) {
        stockBadgeClass = 'owner-stock-out';
        stockLabel = `❌ Qolmagan (0 dona)`;
      } else if (stock <= 5) {
        stockBadgeClass = 'owner-stock-low';
        stockLabel = `⚠️ Kam: ${stock} dona qoldi`;
      }

      html += `
        <tr>
          <td>
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="font-size: 20px;">${p.category_icon || '🍽'}</span>
              <div>
                <strong>${p.name}</strong>
                <div style="font-size: 11px; color: var(--text-muted);">${p.category_name || ''}</div>
              </div>
            </div>
          </td>
          <td>
            <span class="owner-stock-badge ${stockBadgeClass}">
              ${stockLabel}
            </span>
          </td>
          <td style="font-weight: 700; color: #059669;">${this.formatMoney(p.cost_price || p.selling_price)}</td>
          <td>
            <button type="button" class="action-btn-sm edit-btn" onclick="app.openEditModal(${p.id})">Tahrirlash</button>
          </td>
        </tr>
      `;
    });
    tbody.innerHTML = html;
  },

  openEditModal(productId) {
    const product = this.products.find(p => p.id === productId);
    if (!product) return;

    document.getElementById('edit-prod-id').value = product.id;
    document.getElementById('edit-prod-name').value = product.name;
    document.getElementById('edit-prod-stock').value = product.stock_quantity;
    document.getElementById('edit-prod-cost').value = product.selling_price || product.cost_price;
    document.getElementById('edit-prod-purchase').value = product.purchase_price ?? '';

    document.getElementById('modal-edit-prod')?.classList.remove('hidden');
    this.pushModal('modal-edit-prod');
  },

  closeEditModal(fromHistory = false) {
    document.getElementById('modal-edit-prod')?.classList.add('hidden');
    this.popModal('modal-edit-prod', fromHistory);
  },

  async submitProductEdit(event) {
    event.preventDefault();
    const id = document.getElementById('edit-prod-id').value;
    const name = document.getElementById('edit-prod-name').value;
    const stock = document.getElementById('edit-prod-stock').value;
    const cost = document.getElementById('edit-prod-cost').value;
    const purchase = document.getElementById('edit-prod-purchase').value;

    try {
      const res = await fetch(`/kitchen/api/products/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name,
          stock_quantity: parseFloat(stock),
          cost_price: parseFloat(cost),
          selling_price: parseFloat(cost),
          purchase_price: purchase === '' ? undefined : parseFloat(purchase)
        })
      });
      const data = await res.json();

      if (data.success) {
        this.haptic('success');
        this.showToast('✅ Mahsulot yangilandi!');
        this.closeEditModal();
        await this.fetchProducts();
      } else {
        this.showToast(data.message || 'Xatolik', 'error');
      }
    } catch (e) {
      this.showToast('Tarmoq xatosi!', 'error');
    }
  },

  async deleteProduct() {
    const id = document.getElementById('edit-prod-id').value;
    if (!confirm('Haqiqatan ham ushbu mahsulotni o‘chirmoqchimisiz?')) return;

    try {
      const res = await fetch(`/kitchen/api/products/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        this.haptic('warning');
        this.showToast('Mahsulot o‘chirildi');
        this.closeEditModal();
        await this.fetchProducts();
      }
    } catch (e) {
      this.showToast('Xatolik!', 'error');
    }
  },

  // Owner Supplies History
  async cancelSupply(id) {
    const s = (this.suppliesHistory || []).find(x => x.id === id);
    if (!s) return;
    const qty = parseFloat(s.quantity);
    const ok = confirm(`${s.product_name} — ${qty} ta × ${this.formatMoneyNum(s.cost_price)} = ${this.formatMoney(s.total_cost)}\n\nBu kirimni bekor qilasizmi?\nSotuvchi qarzi ${this.formatMoney(s.total_cost)} ga kamayadi.`);
    if (!ok) return;
    // Owner qoldiqni avval qo'lda tuzatgan bo'lishi mumkin — shunda qoldiqqa tegmaslik kerak
    const adjustStock = confirm(`Qoldiqni ham ${qty} taga kamaytiraymi?\n\nOK — kamaytirish\nBekor qilish — qoldiq o'zgarmasin (avval qo'lda tuzatilgan bo'lsa)`);
    try {
      const res = await fetch(`/kitchen/api/supplies/${id}?adjust_stock=${adjustStock}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        this.haptic('success');
        this.showToast('✅ Kirim bekor qilindi');
        await this.loadOwnerSuppliesHistory();
        await this.fetchProducts();
        await this.loadOwnerBalance();
      } else {
        this.showToast(data.message || 'Xatolik', 'error');
      }
    } catch (e) {
      this.showToast('Tarmoq xatosi!', 'error');
    }
  },

  async loadOwnerSuppliesHistory() {
    const container = document.getElementById('owner-supplies-list');
    if (!container) return;
    container.innerHTML = `<p style="text-align: center; padding: 20px;">Yuklanmoqda...</p>`;

    try {
      const res = await fetch('/kitchen/api/supplies?limit=30');
      const data = await res.json();
      if (data.success) {
        if (data.data.length === 0) {
          container.innerHTML = `<p style="text-align: center; color: var(--text-dim); padding: 20px;">Kirimlar tarixi hali bo'sh</p>`;
          return;
        }

        this.suppliesHistory = data.data;
        let html = '';
        data.data.forEach(s => {
          const d = new Date(s.created_at);
          const dateStr = `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
          html += `
            <div class="history-item">
              <div class="history-item-left">
                <span class="history-item-title">📦 ${escapeHtml(s.product_name)}</span>
                <span class="history-item-date">${dateStr} • ${parseFloat(s.quantity)} dona @ ${this.formatMoney(s.cost_price)}</span>
              </div>
              <div class="history-item-right">
                <span class="history-item-amount">+${this.formatMoney(s.total_cost)}</span>
                <span class="history-item-sub">${escapeHtml(s.note || 'Topshirildi')}</span>
              </div>
              <button type="button" class="supply-cancel-btn" title="Kirimni bekor qilish" onclick="app.cancelSupply(${s.id})">🗑</button>
            </div>
          `;
        });
        container.innerHTML = html;
      }
    } catch (e) {
      container.innerHTML = `<p style="color: var(--danger); text-align: center;">Xatolik!</p>`;
    }
  },

  // Helpers
  formatMoney(amount) {
    return new Intl.NumberFormat('uz-UZ').format(Math.round(amount || 0)) + " so'm";
  },
  formatMoneyNum(amount) {
    return new Intl.NumberFormat('uz-UZ').format(Math.round(amount || 0));
  }
};

// Start application when DOM loaded
document.addEventListener('DOMContentLoaded', () => {
  app.init();
});
