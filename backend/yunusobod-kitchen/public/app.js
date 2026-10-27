// ============================================================
// Yunusobod Family Hotel Oshxona — Mini App Controller
// ============================================================

const tg = window.Telegram?.WebApp;

const app = {
  // State
  role: null, // 'owner' | 'seller'
  token: null,
  currentPin: '',
  categories: [],
  products: [],
  selectedCategory: 'all',
  searchQuery: '',
  cart: [], // Array of { productId, name, quantity, unitPrice, defaultPrice }
  paymentMethod: 'cash',
  supplyMode: 'existing', // 'existing' | 'new'

  // Initialize
  init() {
    if (tg) {
      tg.ready();
      tg.expand();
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
    if (!tg?.HapticFeedback) return;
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
      const stock = parseFloat(p.stock_quantity) || 0;
      let stockClass = 'ok';
      let stockTagText = `📦 ${stock} ta`;
      let stockStatusBar = `<div class="pos-stock-status-bar ok">Qoldiq: <strong>${stock} dona</strong></div>`;

      if (stock <= 0) {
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

    const stock = parseFloat(product.stock_quantity) || 0;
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
        defaultPrice: parseFloat(product.selling_price) || 0
      });
    }

    this.updateCartBar();
    const remaining = stock - (inCartQty + 1);
    this.showToast(`+1 "${product.name}" (Qoldiq: ${remaining} ta)`);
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
  },

  navTo(tab) {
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
        if (pin === '4545') {
          this.role = 'owner';
          localStorage.setItem('oshxona_role', 'owner');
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
        if (pin === '4545') {
          this.role = 'owner';
          localStorage.setItem('oshxona_role', 'owner');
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
  },

  closeCartModal() {
    const modal = document.getElementById('modal-cart');
    if (modal) modal.classList.add('hidden');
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

          <!-- Price override input -->
          <div class="cart-price-override-row">
            <span class="price-override-label">✏️ Sotuv narxi (so'm):</span>
            <input type="number" 
                   class="price-override-input" 
                   value="${item.unitPrice}" 
                   step="500" 
                   onchange="app.onCartPriceChange(${index}, this.value)">
          </div>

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
    const val = parseFloat(newPriceVal);
    if (!isNaN(val) && val >= 0 && this.cart[index]) {
      this.cart[index].unitPrice = val;
      this.haptic('light');
      this.updateCartBar();
      this.renderCartModal();
    }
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

    const list = document.getElementById('seller-orders-list');
    if (list) list.innerHTML = `<p style="text-align: center; padding: 20px;">Yuklanmoqda...</p>`;

    try {
      const res = await fetch('/kitchen/api/orders?limit=30');
      const data = await res.json();
      if (data.success) {
        this.renderOrdersList(data.data);
      }
    } catch (e) {
      if (list) list.innerHTML = `<p style="color: var(--danger); text-align: center;">Xatolik!</p>`;
    }
  },

  closeOrdersModal() {
    const modal = document.getElementById('modal-orders');
    if (modal) modal.classList.add('hidden');
  },

  renderOrdersList(orders) {
    const list = document.getElementById('seller-orders-list');
    if (!list) return;

    if (orders.length === 0) {
      list.innerHTML = `<p style="text-align: center; color: var(--text-muted); padding: 30px;">Hali cheklar mavjud emas</p>`;
      return;
    }

    let html = '';
    orders.forEach(o => {
      const items = Array.isArray(o.items) ? o.items : [];
      const itemsText = items.map(i => `${i.product_name} (${i.quantity}x)`).join(', ');
      const dateStr = new Date(o.created_at).toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' });

      html += `
        <div class="order-card">
          <div class="order-card-head">
            <span class="order-number">🧾 #${o.order_number}</span>
            <span class="order-time">⏰ ${dateStr}</span>
          </div>
          <div class="order-items-snippet">${itemsText || 'Mahsulotlar'}</div>
          <div class="order-card-footer">
            <span class="order-pay-tag">${o.payment_method === 'cash' ? '💵 Naqd' : '💳 Karta'}</span>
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
    this.products.forEach(p => {
      html += `<option value="${p.id}" data-cost="${p.cost_price}" data-sell="${p.selling_price}">${p.name} (Qoldiq: ${p.stock_quantity})</option>`;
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
      const cost = opt.getAttribute('data-cost');
      const costInput = document.getElementById('supply-cost');
      if (costInput && cost) {
        costInput.value = cost;
      }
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
    const totalEl = document.getElementById('supply-total-sum');
    if (totalEl) {
      totalEl.innerText = this.formatMoney(qty * cost);
    }
  },

  async handleSupplySubmit(event) {
    event.preventDefault();
    const btn = document.getElementById('btn-submit-supply');
    if (btn) btn.disabled = true;

    try {
      const formData = new FormData();
      const qty = document.getElementById('supply-qty')?.value;
      const cost = document.getElementById('supply-cost')?.value;
      const note = document.getElementById('supply-note')?.value;

      formData.append('quantity', qty);
      formData.append('cost_price', cost);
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
        const sellPrice = document.getElementById('supply-selling-price')?.value;
        const imgFile = document.getElementById('supply-image')?.files[0];

        if (!newName || !newName.trim()) {
          this.showToast('Yangi mahsulot nomini kiriting!', 'error');
          if (btn) btn.disabled = false;
          return;
        }

        formData.append('new_product_name', newName.trim());
        formData.append('category_id', catId);
        formData.append('selling_price', cost);
        if (imgFile) {
          formData.append('image', imgFile);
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
        const debtEl = document.getElementById('owner-seller-debt');
        const supEl = document.getElementById('owner-total-supplied');
        const payEl = document.getElementById('owner-total-payouts');
        const salesEl = document.getElementById('owner-total-sales');
        const ordCntEl = document.getElementById('owner-total-orders-cnt');

        if (debtEl) debtEl.innerText = this.formatMoney(fin.seller_debt);
        if (supEl) supEl.innerText = this.formatMoney(fin.total_supplied_cost);
        if (payEl) payEl.innerText = this.formatMoney(fin.total_payouts);
        if (salesEl) salesEl.innerText = this.formatMoney(fin.total_sales);
        if (ordCntEl) ordCntEl.innerText = `${fin.total_orders} ta kassa cheki bo'yicha`;

        this.loadOwnerPayoutsList();
      }
    } catch (e) {
      console.error('Error loading balance:', e);
    }
  },

  async handleOwnerPayoutSubmit(event) {
    event.preventDefault();
    const btn = document.getElementById('btn-submit-owner-payout');
    const amount = document.getElementById('owner-payout-amount')?.value;
    const type = document.getElementById('owner-payout-type')?.value;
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
          payment_type: type,
          note: note,
          recorded_by: 'owner'
        })
      });
      const data = await res.json();

      if (data.success) {
        this.haptic('success');
        this.showToast('✅ Pul qabul qilindi va sotuvchining qarzi kamaytirildi!');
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
          const dateStr = new Date(p.created_at).toLocaleString('uz-UZ', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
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

      if (stock <= 0) {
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
    document.getElementById('edit-prod-cost').value = product.cost_price || product.selling_price;

    document.getElementById('modal-edit-prod')?.classList.remove('hidden');
  },

  closeEditModal() {
    document.getElementById('modal-edit-prod')?.classList.add('hidden');
  },

  async submitProductEdit(event) {
    event.preventDefault();
    const id = document.getElementById('edit-prod-id').value;
    const name = document.getElementById('edit-prod-name').value;
    const stock = document.getElementById('edit-prod-stock').value;
    const cost = document.getElementById('edit-prod-cost').value;

    try {
      const res = await fetch(`/kitchen/api/products/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name,
          stock_quantity: parseFloat(stock),
          cost_price: parseFloat(cost),
          selling_price: parseFloat(cost)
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

        let html = '';
        data.data.forEach(s => {
          const dateStr = new Date(s.created_at).toLocaleString('uz-UZ', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
          html += `
            <div class="history-item">
              <div class="history-item-left">
                <span class="history-item-title">📦 ${s.product_name}</span>
                <span class="history-item-date">${dateStr} • ${s.quantity} dona @ ${this.formatMoney(s.cost_price)}</span>
              </div>
              <div class="history-item-right">
                <span class="history-item-amount">+${this.formatMoney(s.total_cost)}</span>
                <span class="history-item-sub">${s.note || 'Topshirildi'}</span>
              </div>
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
