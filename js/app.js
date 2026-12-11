/**
 * Main Application Controller (SPA + Role-based Access + PHP/MySQL & LocalStorage Fallback)
 */
window.NOCApp = {
  STORAGE_KEY: 'noc_monitor_state_v1',
  chartInstance: null,

  state: {
    currentRole: 'admin',
    currentUserId: 1,
    activePage: 'dashboard',
    searchQuery: '',
    statusFilter: 'all',
    users: [],
    locations: [],
    devices: [],
    tickets: [],
    ping_logs: [],
    alerts: [],
    settings: {}
  },

  async init() {
    this.bindStaticEvents();

    const serverData = window.NOCApi ? await window.NOCApi.loadState() : null;
    if (serverData) {
      this.applyServerState(serverData, true);
      this.updateLiveBadge(true);
    } else {
      this.loadState();
      this.updateLiveBadge(false);
    }

    // รองรับลิงก์ตรง (#live, #map ...) และปุ่ม Back บนมือถือ
    const fromHash = location.hash.replace('#', '');
    if (fromHash && this.getAllowedPages().includes(fromHash)) {
      this.state.activePage = fromHash;
      this.persistUiState(false, true);
    } else if (this.state.activePage && this.getAllowedPages().includes(this.state.activePage)) {
      history.replaceState(null, '', `#${this.state.activePage}`);
    } else {
      this.state.activePage = this.getAllowedPages()[0];
    }

    window.addEventListener('hashchange', () => {
      const page = location.hash.replace('#', '') || 'dashboard';
      if (page !== this.state.activePage) this.navigate(page);
    });

    if (window.NOCApi && window.NOCApi.isBackend) {
      this.render();
      if (!this.state.ping_logs.length) {
        await window.NOCMonitor.runCycle(this, false, false);
      }
    } else {
      await window.NOCMonitor.runCycle(this, false, false);
      this.render();
    }

    window.NOCMonitor.start(this);
  },

  updateLiveBadge(isMysql) {
    const el = document.getElementById('liveModeText');
    if (el) el.textContent = isMysql ? 'MYSQL LIVE' : 'DEMO LIVE';
  },

  applyServerState(data, restoreUi = false) {
    this.state.users = data.users || [];
    this.state.locations = data.locations || [];
    this.state.devices = data.devices || [];
    this.state.tickets = data.tickets || [];
    this.state.ping_logs = data.ping_logs || [];
    this.state.alerts = data.alerts || [];
    this.state.settings = data.settings || {};

    if (restoreUi) {
      if (data.currentRole) this.state.currentRole = data.currentRole;
      if (data.currentUserId) {
        this.state.currentUserId = Number(data.currentUserId);
        window.NOCApi.setActor(this.state.currentUserId);
      }
      const ui = data.ui_state || {};
      if (ui.active_page && this.getAllowedPages().includes(ui.active_page)) {
        this.state.activePage = ui.active_page;
      }
      if (ui.selected_building) window.NOCMap25D.selectedBuilding = ui.selected_building;
      if (ui.selected_location_id) window.NOCMap25D.selectedLocationId = Number(ui.selected_location_id);
      this.state.searchQuery = ui.live_search_query || '';
      this.state.statusFilter = ui.live_status_filter || 'all';
    }
  },

  async syncFromServer(background = false, restoreUi = false, userId = null) {
    if (!window.NOCApi || !window.NOCApi.isBackend) return;
    const data = await window.NOCApi.loadState(userId || this.state.currentUserId);
    if (!data) return;
    this.applyServerState(data, restoreUi);
    if (background) {
      this.refreshLive();
    } else {
      this.render();
    }
  },

  persistUiState(rememberUser = false, immediate = false) {
    if (window.NOCApi && window.NOCApi.isBackend) {
      window.NOCApi.syncUiState({
        user_id: this.state.currentUserId,
        active_page: this.state.activePage,
        selected_building: window.NOCMap25D.selectedBuilding || '',
        selected_location_id: window.NOCMap25D.selectedLocationId || null,
        live_search_query: this.state.searchQuery || '',
        live_status_filter: this.state.statusFilter || 'all',
        remember_user: rememberUser
      }, immediate);
      return;
    }
    this.saveState();
  },

  loadState() {
    const saved = localStorage.getItem(this.STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        Object.assign(this.state, parsed);
        if (parsed.selectedBuilding) window.NOCMap25D.selectedBuilding = parsed.selectedBuilding;
        if (parsed.selectedLocationId) window.NOCMap25D.selectedLocationId = parsed.selectedLocationId;
        return;
      } catch (e) {
        // ignore corrupted storage
      }
    }
    const def = JSON.parse(JSON.stringify(window.NOC_DEFAULT_DATA));
    this.state.users = def.users;
    this.state.locations = def.locations;
    this.state.devices = def.devices;
    this.state.tickets = def.tickets;
    this.state.ping_logs = def.ping_logs;
    this.state.alerts = def.alerts;
    this.state.settings = def.settings;
    this.saveState();
  },

  saveState() {
    if (window.NOCApi && window.NOCApi.isBackend) return;
    localStorage.setItem(this.STORAGE_KEY, JSON.stringify({
      currentRole: this.state.currentRole,
      currentUserId: this.state.currentUserId,
      activePage: this.state.activePage,
      searchQuery: this.state.searchQuery,
      statusFilter: this.state.statusFilter,
      selectedBuilding: window.NOCMap25D.selectedBuilding,
      selectedLocationId: window.NOCMap25D.selectedLocationId,
      users: this.state.users,
      locations: this.state.locations,
      devices: this.state.devices,
      tickets: this.state.tickets,
      ping_logs: this.state.ping_logs,
      alerts: this.state.alerts,
      settings: this.state.settings
    }));
  },

  async resetDemo() {
    if (window.NOCApi && window.NOCApi.isBackend) {
      try {
        await window.NOCApi.monitorAction('reset_demo');
        await this.syncFromServer(false, true, 1);
        history.replaceState(null, '', `#${this.state.activePage}`);
        this.showToast('online', 'รีเซ็ตข้อมูลใน MySQL เรียบร้อย', 'กลับสู่ข้อมูลเริ่มต้นทั้งหมดแล้ว');
      } catch (err) {
        this.showToast('offline', 'รีเซ็ตข้อมูลไม่สำเร็จ', err.message);
      }
      return;
    }
    localStorage.removeItem(this.STORAGE_KEY);
    this.loadState();
    await window.NOCMonitor.runCycle(this, false);
    this.showToast('online', 'รีเซ็ตข้อมูลเดโมเรียบร้อย', 'กลับสู่ค่าเริ่มต้นทั้งหมดแล้ว');
  },

  canManage() {
    return this.state.currentRole === 'admin';
  },

  canAssign() {
    return ['admin', 'supervisor'].includes(this.state.currentRole);
  },

  canRepair() {
    return ['admin', 'supervisor', 'technician'].includes(this.state.currentRole);
  },

  TICKET_STATUS_LABELS: {
    open: '🆕 รอรับงาน',
    assigned: '📌 มอบหมายแล้ว',
    in_progress: '🔧 กำลังซ่อม',
    pending_verify: '🔍 รอตรวจสอบ',
    closed: '✅ ปิดงาน'
  },

  isServerTicket(ticket) {
    const dev = this.state.devices.find(d => d.id === ticket.device_id);
    return dev?.type === 'server';
  },

  /**
   * สิทธิ์จัดการใบงาน: งานของ Server ให้เฉพาะ Admin + หัวหน้าช่าง (Supervisor)
   * งานอุปกรณ์อื่น (Switch / Wi-Fi) ให้ Admin, Supervisor และ Technician ตามเดิม
   */
  canHandleTicket(ticket) {
    return this.isServerTicket(ticket) ? this.canAssign() : this.canRepair();
  },

  denyTicket() {
    this.showToast('offline', 'ไม่มีสิทธิ์ดำเนินการ', 'ใบงานของ Server ให้เฉพาะ Admin และหัวหน้าช่างเท่านั้น');
  },

  bindStaticEvents() {
    document.getElementById('roleSwitcher').addEventListener('change', async (e) => {
      const role = e.target.value;
      this.state.currentRole = role;
      const matched = this.state.users.find(u => u.role === role);
      if (matched) {
        this.state.currentUserId = matched.id;
        if (window.NOCApi) window.NOCApi.setActor(matched.id);
      }
      const allowed = this.getAllowedPages();
      if (!allowed.includes(this.state.activePage)) {
        this.state.activePage = allowed[0];
        history.replaceState(null, '', `#${this.state.activePage}`);
      }
      this.persistUiState(true, true);
      this.render();
      this.showToast('online', 'สลับสิทธิ์ผู้ใช้งาน', `กำลังใช้งานในบทบาท: ${role.toUpperCase()}`);
    });

    document.getElementById('btnPingNow').addEventListener('click', () => {
      window.NOCMonitor.runCycle(this, true);
    });

    document.getElementById('modalBackdrop').addEventListener('click', (e) => {
      if (e.target.id === 'modalBackdrop') this.closeModal();
    });

    // เมนู Drawer สำหรับมือถือ / แท็บเล็ต
    document.getElementById('btnMenu').addEventListener('click', () => this.toggleMenu());
    document.getElementById('btnCloseMenu').addEventListener('click', () => this.toggleMenu(false));
    document.getElementById('sidebarOverlay').addEventListener('click', () => this.toggleMenu(false));

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.toggleMenu(false);
        this.closeModal();
      }
    });

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      if (window.innerWidth >= 1024) this.toggleMenu(false);
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (this.chartInstance) this.chartInstance.resize();
      }, 150);
    });
  },

  toggleMenu(force) {
    const open = typeof force === 'boolean' ? force : !document.body.classList.contains('sidebar-open');
    document.body.classList.toggle('sidebar-open', open);
  },

  /**
   * ใส่ data-label ให้ทุกช่องในตาราง เพื่อให้ CSS แปลงตารางเป็นการ์ดบนมือถือได้
   */
  enhanceTables(root) {
    root.querySelectorAll('.table-wrap table').forEach(tbl => {
      tbl.classList.add('rt');
      const heads = [...tbl.querySelectorAll('thead th')].map(th => th.textContent.trim());
      tbl.querySelectorAll('tbody tr').forEach(tr => {
        [...tr.children].forEach((td, i) => td.setAttribute('data-label', heads[i] || ''));
      });
    });
  },

  /**
   * รีเฟรชจาก Auto-Ping เบื้องหลัง: ไม่วาดหน้าฟอร์มใหม่ และไม่ขัดจังหวะตอนผู้ใช้กำลังพิมพ์/เลือก
   */
  refreshLive() {
    this.renderSidebar();
    const livePages = ['dashboard', 'map', 'live', 'tickets', 'reports'];
    if (!livePages.includes(this.state.activePage)) return;

    const main = document.getElementById('mainContent');
    const active = document.activeElement;
    if (active && main.contains(active) && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName)) return;

    this.render();
  },

  onLiveSearch(value) {
    this.state.searchQuery = value;
    this.persistUiState(false, false);
    this.render();
    const inp = document.getElementById('liveSearch');
    if (inp) {
      inp.focus();
      inp.setSelectionRange(value.length, value.length);
    }
  },

  onStatusFilterChange(value) {
    this.state.statusFilter = value;
    this.persistUiState(false, true);
    this.render();
  },

  getAllowedPages() {
    const r = this.state.currentRole;
    if (r === 'admin') return ['dashboard', 'map', 'live', 'tickets', 'devices', 'locations', 'users', 'reports', 'settings'];
    if (r === 'supervisor') return ['dashboard', 'map', 'live', 'tickets', 'reports'];
    if (r === 'technician') return ['dashboard', 'map', 'live', 'tickets'];
    return ['dashboard', 'map', 'tickets'];
  },

  navigate(page) {
    if (!this.getAllowedPages().includes(page)) return;
    this.state.activePage = page;
    if (location.hash.replace('#', '') !== page) history.pushState(null, '', `#${page}`);
    this.persistUiState(false, true);
    this.toggleMenu(false);
    this.render();
    window.scrollTo(0, 0);
  },

  pushAlert(type, title, detail) {
    this.state.alerts.unshift({
      id: Date.now(),
      type,
      title,
      detail,
      time: window.NOCMonitor.timeOnly()
    });
    if (this.state.alerts.length > 30) this.state.alerts = this.state.alerts.slice(0, 30);
    this.showToast(type, title, detail);
  },

  showToast(type, title, detail) {
    const box = document.getElementById('toastContainer');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.innerHTML = `
      <button type="button" class="notif-close" title="ปิดการแจ้งเตือน" aria-label="ปิดการแจ้งเตือน">✕</button>
      <div style="font-weight:700;margin-bottom:3px;">${title}</div>
      <div style="color:var(--text-muted);font-size:12px;">${detail}</div>
    `;
    const timer = setTimeout(() => el.remove(), 4800);
    el.querySelector('.notif-close').addEventListener('click', () => {
      clearTimeout(timer);
      el.remove();
    });
    box.appendChild(el);
  },

  // ลบการแจ้งเตือนทีละรายการ (ปุ่มกากบาทมุมขวาบน)
  async dismissAlert(alertId) {
    if (window.NOCApi && window.NOCApi.isBackend) {
      try {
        await window.NOCApi.dismissAlert(alertId);
        await this.syncFromServer(false);
      } catch (err) {
        this.showToast('offline', 'ลบแจ้งเตือนไม่สำเร็จ', err.message);
      }
      return;
    }
    this.state.alerts = this.state.alerts.filter(a => a.id !== alertId);
    this.saveState();
    this.render();
  },

  // ล้างการแจ้งเตือนทั้งหมด
  async clearAlerts() {
    if (!this.state.alerts.length) return;
    if (window.NOCApi && window.NOCApi.isBackend) {
      try {
        await window.NOCApi.clearAlerts();
        await this.syncFromServer(false);
      } catch (err) {
        this.showToast('offline', 'ล้างแจ้งเตือนไม่สำเร็จ', err.message);
      }
      return;
    }
    this.state.alerts = [];
    this.saveState();
    this.render();
  },

  openModal(title, bodyHtml) {
    document.getElementById('modalTitle').textContent = title;
    document.getElementById('modalBody').innerHTML = bodyHtml;
    document.getElementById('modalBackdrop').classList.add('open');
  },

  closeModal() {
    document.getElementById('modalBackdrop').classList.remove('open');
  },

  selectMapBuilding(name) {
    window.NOCMap25D.selectedBuilding = name;
    const firstLoc = this.state.locations.find(l => l.building_name === name);
    window.NOCMap25D.selectedLocationId = firstLoc ? firstLoc.id : null;
    this.persistUiState(false, true);
    this.render();
  },

  selectMapLocation(locId) {
    window.NOCMap25D.selectedLocationId = locId;
    this.persistUiState(false, true);
    this.render();
  },

  async uploadFloorMap(event, locId) {
    const file = event.target.files?.[0];
    if (!file) return;

    if (window.NOCApi && window.NOCApi.isBackend) {
      try {
        await window.NOCApi.uploadFloorMap(locId, file);
        await this.syncFromServer(false);
        const loc = this.state.locations.find(l => l.id === locId);
        this.showToast('online', 'อัปโหลดรูปผังชั้นสำเร็จ (MySQL)', loc ? `${loc.building_name} ${loc.floor}` : '');
      } catch (err) {
        this.showToast('offline', 'อัปโหลดรูปผังชั้นไม่สำเร็จ', err.message);
      }
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const loc = this.state.locations.find(l => l.id === locId);
      if (loc) {
        loc.map_file = reader.result;
        this.saveState();
        this.render();
        this.showToast('online', 'อัปโหลดรูปผังชั้นสำเร็จ', `${loc.building_name} ${loc.floor}`);
      }
    };
    reader.readAsDataURL(file);
  },

  openDeviceDetail(deviceId) {
    const dev = this.state.devices.find(d => d.id === deviceId);
    if (!dev) return;
    const loc = this.state.locations.find(l => l.id === dev.location_id) || {};
    const devTickets = this.state.tickets.filter(t => t.device_id === dev.id);
    const logs = this.state.ping_logs.filter(l => l.device_id === dev.id).slice(0, 6);

    this.openModal(`📡 รายละเอียดอุปกรณ์: ${dev.device_name}`, `
      <div class="detail-grid">
        <div><strong>IP Address:</strong> ${dev.ip_address}</div>
        <div><strong>MAC:</strong> ${dev.mac_address || '-'}</div>
        <div><strong>รุ่น/โมเดล:</strong> ${dev.model_name || '-'}</div>
        <div><strong>ประเภท:</strong> ${dev.type.toUpperCase()}</div>
        <div><strong>สถานที่:</strong> ${loc.building_name || ''} ${loc.floor || ''}</div>
        <div><strong>สถานะ:</strong> <span class="badge badge-${dev.status}">${dev.status.toUpperCase()}</span></div>
      </div>

      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
        ${dev.status !== 'offline' ? `
          <button class="btn btn-danger btn-sm" onclick="window.NOCMonitor.simulateOutage(window.NOCApp, ${dev.id}, false); window.NOCApp.closeModal();">💥 จำลองอุปกรณ์นี้ดับ (3x)</button>
          ${dev.type === 'switch' ? `<button class="btn btn-warning btn-sm" onclick="window.NOCMonitor.simulateOutage(window.NOCApp, ${dev.id}, true); window.NOCApp.closeModal();">⚡ จำลองไฟดับทั้งชั้น (Switch+AP)</button>` : ''}
        ` : `
          <button class="btn btn-success btn-sm" onclick="window.NOCMonitor.simulateRecover(window.NOCApp, ${dev.id}); window.NOCApp.closeModal();">✅ กู้คืนอุปกรณ์ (Online)</button>
        `}
      </div>

      <div style="font-weight:700;font-size:13px;margin-bottom:6px;">ประวัติ Ping ล่าสุด</div>
      <div style="font-size:12px;color:var(--text-muted);margin-bottom:12px;">
        ${logs.length ? logs.map(l => `<div>• ${l.checked_at} — ${l.status.toUpperCase()} (${l.latency_ms ?? 'Timeout'} ms)</div>`).join('') : 'ยังไม่มีประวัติ'}
      </div>

      <div style="font-weight:700;font-size:13px;margin-bottom:6px;">ประวัติใบงานซ่อม (${devTickets.length})</div>
      <div style="font-size:12px;color:var(--text-muted);">
        ${devTickets.length ? devTickets.map(t => `<div style="margin-bottom:4px;">• #${t.id} [${t.status}] — ${t.ai_analysis || t.repair_note || '-'}</div>`).join('') : 'ไม่เคยมีประวัติเสีย'}
      </div>
    `);
  },

  render() {
    document.getElementById('roleSwitcher').value = this.state.currentRole;
    this.renderSidebar();
    this.renderTopbar();

    const main = document.getElementById('mainContent');
    const page = this.state.activePage;

    if (page === 'dashboard') this.renderDashboard(main);
    else if (page === 'map') window.NOCMap25D.render(main, this);
    else if (page === 'live') this.renderLiveMonitor(main);
    else if (page === 'tickets') this.renderTickets(main);
    else if (page === 'devices') this.renderDevicesCrud(main);
    else if (page === 'locations') this.renderLocationsCrud(main);
    else if (page === 'users') this.renderUsersCrud(main);
    else if (page === 'reports') this.renderReports(main);
    else if (page === 'settings') this.renderSettings(main);

    this.enhanceTables(main);
  },

  renderSidebar() {
    const allowed = this.getAllowedPages();
    const openTickets = this.state.tickets.filter(t => t.status !== 'closed').length;
    const offlineCount = this.state.devices.filter(d => d.status === 'offline').length;

    const menus = [
      { group: 'หน้าบ้าน (Frontend)', items: [
        { id: 'dashboard', icon: '📊', label: 'Main Dashboard' },
        { id: 'map', icon: '🗺️', label: 'Campus Map 2.5D' },
        { id: 'live', icon: '📡', label: 'Live Monitor', badge: offlineCount > 0 ? offlineCount : '' }
      ]},
      { group: 'หลังบ้าน (Backend)', items: [
        { id: 'tickets', icon: '🎫', label: 'Ticket & Maintenance', badge: openTickets > 0 ? openTickets : '' },
        { id: 'devices', icon: '🔌', label: 'Device Management' },
        { id: 'locations', icon: '🏢', label: 'Location Management' },
        { id: 'users', icon: '👥', label: 'User Management' },
        { id: 'reports', icon: '📈', label: 'Reports & Logs' },
        { id: 'settings', icon: '⚙️', label: 'System & GPT API' }
      ]}
    ];

    const navEl = document.getElementById('sidebarNav');
    navEl.innerHTML = menus.map(g => {
      const visibleItems = g.items.filter(i => allowed.includes(i.id));
      if (!visibleItems.length) return '';
      return `
        <div class="nav-group-label">${g.group}</div>
        ${visibleItems.map(i => `
          <button class="nav-item ${this.state.activePage === i.id ? 'active' : ''}" onclick="window.NOCApp.navigate('${i.id}')">
            <span>${i.icon}</span>
            <span>${i.label}</span>
            ${i.badge ? `<span class="nav-badge">${i.badge}</span>` : ''}
          </button>
        `).join('')}
      `;
    }).join('');
  },

  renderTopbar() {
    const titles = {
      dashboard: 'Main NOC Dashboard',
      map: 'Interactive 2.5D Campus Map',
      live: 'Live Network Monitor',
      tickets: 'Ticket & Maintenance Board',
      devices: 'Device Management',
      locations: 'Location & Rack Management',
      users: 'User & Role Management',
      reports: 'Reports & Ping Logs',
      settings: 'System & OpenAI GPT Settings'
    };
    document.getElementById('topbarTitle').textContent = titles[this.state.activePage] || 'NOC Monitor';
  },

  renderDashboard(el) {
    const total = this.state.devices.length;
    const online = this.state.devices.filter(d => d.status === 'online').length;
    const warning = this.state.devices.filter(d => d.status === 'warning').length;
    const offline = this.state.devices.filter(d => d.status === 'offline').length;
    const uptimePct = total ? ((online / total) * 100).toFixed(1) : '100.0';
    const hasGpt = Boolean(this.state.settings.has_openai_key || this.state.settings.openai_api_key);

    const alertsHtml = this.state.alerts.slice(0, 6).map(a => `
      <div class="alert-item">
        <button type="button" class="notif-close" title="ลบการแจ้งเตือนนี้" aria-label="ลบการแจ้งเตือน" onclick="window.NOCApp.dismissAlert(${a.id})">✕</button>
        <div style="font-size:13.5px;font-weight:700;">${a.title}</div>
        <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">${a.detail}</div>
        <div style="font-size:11px;color:var(--text-dim);margin-top:4px;">🕒 ${a.time}</div>
      </div>
    `).join('') || '<div style="color:var(--text-dim);font-size:13px;">ยังไม่มีการแจ้งเตือน</div>';

    el.innerHTML = `
      <div class="flow-steps">
        <div class="flow-step active"><div class="flow-step-num">STEP 1</div><div class="flow-step-title">Auto Monitoring</div><div class="flow-step-desc">Ping ทุก ${this.state.settings.ping_interval_sec || 15}s</div></div>
        <div class="flow-step ${offline > 0 ? 'active' : ''}"><div class="flow-step-num">STEP 2</div><div class="flow-step-title">Error Detection</div><div class="flow-step-desc">ดับครบ ${this.state.settings.fail_threshold || 3} ครั้ง</div></div>
        <div class="flow-step"><div class="flow-step-num">STEP 3</div><div class="flow-step-title">AI Analysis</div><div class="flow-step-desc">${hasGpt ? 'GPT Active' : 'Rule-Based AI'}</div></div>
        <div class="flow-step"><div class="flow-step-num">STEP 4</div><div class="flow-step-title">Auto Ticket</div><div class="flow-step-desc">สร้างใบงาน + แจ้งเตือน</div></div>
        <div class="flow-step"><div class="flow-step-num">STEP 5</div><div class="flow-step-title">Action & Repair</div><div class="flow-step-desc">ช่างรับงาน & บันทึก</div></div>
        <div class="flow-step"><div class="flow-step-num">STEP 6</div><div class="flow-step-title">Verify & Close</div><div class="flow-step-desc">Ping ซ้ำ & ปิดงาน</div></div>
      </div>

      <div class="grid-4">
        <div class="card stat-card">
          <div><div class="stat-label">อุปกรณ์ทั้งหมด</div><div class="stat-value">${total}</div><div class="stat-sub">Stability ${uptimePct}%</div></div>
          <div class="stat-icon" style="background:var(--accent-soft);color:var(--accent);">🖥️</div>
        </div>
        <div class="card stat-card">
          <div><div class="stat-label">Online (ปกติ)</div><div class="stat-value" style="color:var(--online);">${online}</div><div class="stat-sub">ตอบสนองปกติ</div></div>
          <div class="stat-icon" style="background:var(--online-soft);color:var(--online);">🟢</div>
        </div>
        <div class="card stat-card">
          <div><div class="stat-label">Warning (Ping สูง)</div><div class="stat-value" style="color:var(--warning);">${warning}</div><div class="stat-sub">เกิน ${this.state.settings.warning_latency_ms || 100} ms</div></div>
          <div class="stat-icon" style="background:var(--warning-soft);color:var(--warning);">🟡</div>
        </div>
        <div class="card stat-card">
          <div><div class="stat-label">Offline (ขัดข้อง)</div><div class="stat-value" style="color:var(--offline);">${offline}</div><div class="stat-sub">ต้องตรวจสอบด่วน</div></div>
          <div class="stat-icon" style="background:var(--offline-soft);color:var(--offline);">🔴</div>
        </div>
      </div>

      <div class="grid-3-1">
        <div class="card">
          <div class="card-header">
            <div class="card-title">📈 กราฟความเสถียรของระบบ (Network Latency & Uptime)</div>
            <div style="display:flex;gap:8px;">
              ${this.canRepair() ? `<button class="btn btn-warning btn-sm" onclick="window.NOCMonitor.simulateOutage(window.NOCApp, 3, true)">⚡ ทดสอบจำลอง Switch ชั้น 2 ดับ</button>` : ''}
            </div>
          </div>
          <div class="chart-box"><canvas id="stabilityChart"></canvas></div>
        </div>

        <div class="card">
          <div class="card-header">
            <div class="card-title">🔔 แจ้งเตือนล่าสุด ${this.state.alerts.length ? `<span class="badge badge-info">${this.state.alerts.length}</span>` : ''}</div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              ${this.state.alerts.length ? `<button class="btn btn-sm" onclick="window.NOCApp.clearAlerts()" title="ลบการแจ้งเตือนทั้งหมด">🗑️ ล้างทั้งหมด</button>` : ''}
              ${this.state.currentRole === 'member' ? `<button class="btn btn-primary btn-sm" onclick="window.NOCApp.openMemberReportModal()">+ แจ้งซ่อมเอง</button>` : ''}
            </div>
          </div>
          <div>${alertsHtml}</div>
        </div>
      </div>
    `;

    this.renderStabilityChart();
  },

  renderStabilityChart() {
    const canvas = document.getElementById('stabilityChart');
    if (!canvas || typeof Chart === 'undefined') return;
    if (this.chartInstance) this.chartInstance.destroy();

    const labels = this.state.devices.map(d => d.device_name);
    const values = this.state.devices.map(d => d.last_latency_ms ?? 0);
    const colors = this.state.devices.map(d =>
      d.status === 'online' ? '#10B981' : d.status === 'warning' ? '#F59E0B' : '#EF4444'
    );

    this.chartInstance = new Chart(canvas, {
      type: 'bar',
      data: {
        labels,
        datasets: [{
          label: 'Latency (ms)',
          data: values,
          backgroundColor: colors,
          borderRadius: 6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: '#94A3B8', font: { size: window.innerWidth < 768 ? 9 : 11 }, maxRotation: 60, autoSkip: true }, grid: { display: false } },
          y: { ticks: { color: '#94A3B8' }, grid: { color: 'rgba(51,65,85,0.4)' } }
        }
      }
    });
  },

  renderLiveMonitor(el) {
    const q = (this.state.searchQuery || '').toLowerCase();
    const f = this.state.statusFilter || 'all';
    const filtered = this.state.devices.filter(d => {
      const matchQ = !q || d.device_name.toLowerCase().includes(q) || d.ip_address.includes(q);
      const matchF = f === 'all' || d.status === f;
      return matchQ && matchF;
    });

    const rows = filtered.map(d => {
      const loc = this.state.locations.find(l => l.id === d.location_id) || {};
      return `
        <tr>
          <td><strong>${d.device_name}</strong><div style="font-size:11.5px;color:var(--text-dim);">${d.model_name || '-'}</div></td>
          <td><code>${d.ip_address}</code></td>
          <td>${d.type.toUpperCase()}</td>
          <td>${loc.building_name || ''} • ${loc.floor || ''}</td>
          <td><span class="badge badge-${d.status}"><span class="dot dot-${d.status}"></span>${d.status.toUpperCase()}</span></td>
          <td>${d.last_latency_ms != null ? `${d.last_latency_ms} ms` : '<span style="color:var(--offline);">Request Timed Out</span>'}</td>
          <td>
            <div style="display:flex;gap:6px;">
              <button class="btn btn-sm" onclick="window.NOCApp.openDeviceDetail(${d.id})">ดูข้อมูล</button>
              ${d.status !== 'offline'
                ? `<button class="btn btn-danger btn-sm" onclick="window.NOCMonitor.simulateOutage(window.NOCApp, ${d.id}, false)">จำลองดับ</button>`
                : `<button class="btn btn-success btn-sm" onclick="window.NOCMonitor.simulateRecover(window.NOCApp, ${d.id})">กู้คืน</button>`}
            </div>
          </td>
        </tr>
      `;
    }).join('');

    el.innerHTML = `
      <div class="card">
        <div class="card-header" style="flex-wrap:wrap;">
          <div class="card-title">📡 Live Ping Monitor (Auto-Refresh ทุก ${this.state.settings.ping_interval_sec || 15} วินาที)</div>
          <div class="toolbar">
            <input id="liveSearch" class="input" placeholder="ค้นหาชื่อหรือ IP..." value="${(this.state.searchQuery || '').replace(/"/g, '&quot;')}" oninput="window.NOCApp.onLiveSearch(this.value)" />
            <select class="select" onchange="window.NOCApp.onStatusFilterChange(this.value)">
              <option value="all" ${f === 'all' ? 'selected' : ''}>ทุกสถานะ</option>
              <option value="online" ${f === 'online' ? 'selected' : ''}>Online</option>
              <option value="warning" ${f === 'warning' ? 'selected' : ''}>Warning</option>
              <option value="offline" ${f === 'offline' ? 'selected' : ''}>Offline</option>
            </select>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>อุปกรณ์</th><th>IP Address</th><th>ชนิด</th><th>ตำแหน่ง</th><th>สถานะ</th><th>Latency</th><th>การจัดการ</th></tr></thead>
            <tbody>${rows || '<tr><td colspan="7" style="text-align:center;color:var(--text-dim);">ไม่พบข้อมูล</td></tr>'}</tbody>
          </table>
        </div>
      </div>
    `;
  },

  renderTickets(el) {
    const cols = [
      { key: 'open', title: '🆕 รอรับงาน (Open)', color: 'var(--offline)' },
      { key: 'assigned', title: '📌 มอบหมายแล้ว (Assigned)', color: 'var(--warning)' },
      { key: 'in_progress', title: '🔧 กำลังซ่อม (In Progress)', color: 'var(--accent)' },
      { key: 'closed_group', title: '✅ รอตรวจ / เสร็จสิ้น', color: 'var(--online)' }
    ];

    const techs = this.state.users.filter(u => u.role === 'technician');
    const leads = this.state.users.filter(u => ['admin', 'supervisor'].includes(u.role));

    const colsHtml = cols.map(col => {
      const list = this.state.tickets.filter(t =>
        col.key === 'closed_group' ? ['pending_verify', 'closed'].includes(t.status) : t.status === col.key
      );

      const cards = list.map(t => {
        const dev = this.state.devices.find(d => d.id === t.device_id) || {};
        const tech = this.state.users.find(u => u.id === t.assigned_to);
        const isServer = dev.type === 'server';
        const canHandle = this.canHandleTicket(t);
        const assignees = isServer ? leads : techs;
        return `
          <div class="ticket-card ${isServer ? 'ticket-server' : ''}">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
              <strong style="font-size:13.5px;">#${t.id} • ${dev.device_name || 'Unknown'}</strong>
              <span class="badge ${t.status === 'closed' ? 'badge-online' : t.status === 'pending_verify' ? 'badge-purple' : 'badge-warning'}">${t.status}</span>
            </div>
            ${isServer ? `<div class="server-tag">🖥️ งาน Server • เฉพาะ Admin / หัวหน้าช่าง</div>` : ''}
            <div style="font-size:12px;color:var(--text-muted);">IP: ${dev.ip_address || '-'} • ${t.created_at}</div>
            ${t.ai_analysis ? `<div class="ai-box">🤖 <strong>AI Analysis:</strong> ${t.ai_analysis}</div>` : ''}
            ${tech ? `<div style="font-size:12px;color:var(--accent);margin-bottom:6px;">👷 ผู้รับผิดชอบ: ${tech.fullname}</div>` : ''}
            ${t.repair_note ? `<div style="font-size:12px;color:var(--text-muted);background:rgba(15,23,42,0.5);padding:6px 8px;border-radius:6px;margin-bottom:8px;white-space:pre-line;">📝 ${t.repair_note}</div>` : ''}
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
              ${this.canAssign() && t.status === 'open' ? `
                <select class="select" style="padding:5px 8px;font-size:12px;" onchange="window.NOCApp.assignTicket(${t.id}, this.value)">
                  <option value="">-- ${isServer ? 'มอบหมายผู้รับผิดชอบ' : 'มอบหมายช่าง'} --</option>
                  ${assignees.map(u => `<option value="${u.id}">${u.fullname}</option>`).join('')}
                </select>
              ` : ''}
              ${canHandle && ['open', 'assigned'].includes(t.status) ? `
                <button class="btn btn-primary btn-sm" onclick="window.NOCApp.acceptTicket(${t.id})">กดรับงาน</button>
              ` : ''}
              ${canHandle && t.status === 'in_progress' ? `
                <button class="btn btn-success btn-sm" onclick="window.NOCApp.openResolveModal(${t.id})">บันทึกซ่อม & รอตรวจ</button>
              ` : ''}
              ${canHandle && t.status === 'pending_verify' ? `
                <button class="btn btn-warning btn-sm" onclick="window.NOCApp.verifyTicket(${t.id})">Verify Ping & ปิดงาน</button>
              ` : ''}
              ${isServer && canHandle ? `
                <label class="status-select-wrap" title="เปลี่ยนสถานะการซ่อม">
                  <span>สถานะซ่อม:</span>
                  <select class="select" style="padding:5px 8px;font-size:12px;" onchange="window.NOCApp.changeTicketStatus(${t.id}, this.value)">
                    ${Object.entries(this.TICKET_STATUS_LABELS).map(([key, label]) => `<option value="${key}" ${t.status === key ? 'selected' : ''}>${label}</option>`).join('')}
                  </select>
                </label>
              ` : ''}
              ${isServer && !canHandle && this.canRepair() ? `<span class="lock-note">🔒 ดูได้อย่างเดียว (งาน Server)</span>` : ''}
            </div>
          </div>
        `;
      }).join('');

      return `
        <div class="kanban-col">
          <div class="kanban-col-head" style="color:${col.color};">
            <span>${col.title}</span>
            <span>${list.length}</span>
          </div>
          ${cards || '<div style="font-size:12px;color:var(--text-dim);text-align:center;padding:20px 0;">ไม่มีใบงาน</div>'}
        </div>
      `;
    }).join('');

    el.innerHTML = `
      <div class="page-head">
        <div style="font-size:13px;color:var(--text-muted);">กระดานงานซ่อมอัตโนมัติ (AI Auto-Ticket & Verify Workflow)</div>
        <button class="btn btn-primary btn-sm" onclick="window.NOCApp.openMemberReportModal()">+ แจ้งซ่อมด้วยตนเอง</button>
      </div>
      <div class="kanban">${colsHtml}</div>
    `;
  },

  async assignTicket(ticketId, userId) {
    if (!userId || !this.canAssign()) return;
    const t = this.state.tickets.find(x => x.id === ticketId);
    if (!t) return;

    if (window.NOCApi && window.NOCApi.isBackend) {
      try {
        await window.NOCApi.updateTicket({
          id: ticketId,
          assigned_to: Number(userId),
          status: 'assigned',
          repair_note: t.repair_note || '',
          log_note: 'มอบหมายใบงานให้ผู้รับผิดชอบ'
        });
        await this.syncFromServer(false);
        this.showToast('online', `มอบหมายใบงาน #${ticketId}`, 'บันทึกลงฐานข้อมูลเรียบร้อยแล้ว');
      } catch (err) {
        this.showToast('offline', 'มอบหมายใบงานไม่สำเร็จ', err.message);
      }
      return;
    }

    t.assigned_to = Number(userId);
    t.status = 'assigned';
    this.saveState();
    this.render();
    this.showToast('online', `มอบหมายใบงาน #${ticketId}`, 'แจ้งเตือนส่งไปยังผู้รับผิดชอบเรียบร้อยแล้ว');
  },

  async acceptTicket(ticketId) {
    const t = this.state.tickets.find(x => x.id === ticketId);
    if (!t) return;
    if (!this.canHandleTicket(t)) return this.denyTicket();

    const assignedTo = (!t.assigned_to || this.isServerTicket(t)) ? this.state.currentUserId : t.assigned_to;

    if (window.NOCApi && window.NOCApi.isBackend) {
      try {
        await window.NOCApi.updateTicket({
          id: ticketId,
          assigned_to: assignedTo,
          status: 'in_progress',
          repair_note: t.repair_note || '',
          log_note: 'กดรับงานและเริ่มดำเนินการซ่อม'
        });
        await this.syncFromServer(false);
        this.showToast('online', `รับงาน Ticket #${ticketId} แล้ว`, 'สถานะเปลี่ยนเป็น กำลังซ่อม (In Progress)');
      } catch (err) {
        this.showToast('offline', 'รับงานไม่สำเร็จ', err.message);
      }
      return;
    }

    t.assigned_to = assignedTo;
    t.status = 'in_progress';
    this.saveState();
    this.render();
    this.showToast('online', `รับงาน Ticket #${ticketId} แล้ว`, 'สถานะเปลี่ยนเป็น กำลังซ่อม (In Progress)');
  },

  verifyTicket(ticketId) {
    const t = this.state.tickets.find(x => x.id === ticketId);
    if (!t) return;
    if (!this.canHandleTicket(t)) return this.denyTicket();
    window.NOCMonitor.simulateRecover(this, t.device_id);
  },

  /**
   * เปลี่ยนสถานะการซ่อมโดยตรง (เมนูสำหรับ Admin / หัวหน้าช่าง บนใบงาน Server)
   */
  async changeTicketStatus(ticketId, status) {
    const t = this.state.tickets.find(x => x.id === ticketId);
    if (!t || !this.TICKET_STATUS_LABELS[status] || t.status === status) return;
    if (!this.canHandleTicket(t)) {
      this.denyTicket();
      this.render();
      return;
    }

    const now = window.NOCMonitor.nowStr();
    const me = this.state.users.find(u => u.id === this.state.currentUserId);
    const dev = this.state.devices.find(d => d.id === t.device_id);

    let assignedTo = t.assigned_to;
    if (status === 'open') assignedTo = null;
    else if (!assignedTo) assignedTo = this.state.currentUserId;

    let repairNote = t.repair_note || '';
    if (status === 'closed') {
      repairNote = (repairNote ? repairNote + '\n' : '') + `[ปิดงานโดย ${me ? me.fullname : this.state.currentRole}] ${now}`;
    }

    if (window.NOCApi && window.NOCApi.isBackend) {
      try {
        await window.NOCApi.updateTicket({
          id: ticketId,
          assigned_to: assignedTo,
          status,
          repair_note: repairNote,
          log_note: `เปลี่ยนสถานะเป็น ${status}`
        });
        await this.syncFromServer(false);
        this.showToast('online', `อัปเดตสถานะ Ticket #${ticketId}`, `${dev ? dev.device_name + ' • ' : ''}${this.TICKET_STATUS_LABELS[status]}`);
      } catch (err) {
        this.showToast('offline', 'อัปเดตสถานะไม่สำเร็จ', err.message);
        this.render();
      }
      return;
    }

    t.assigned_to = assignedTo;
    t.repair_note = repairNote;
    if (status === 'closed') {
      t.resolved_at = now;
      if (dev) {
        dev._forcedOffline = false;
        dev._forcedWarning = false;
        dev.fail_streak = 0;
      }
    } else {
      t.resolved_at = null;
    }

    t.status = status;
    this.saveState();
    this.render();
    this.showToast('online', `อัปเดตสถานะ Ticket #${ticketId}`, `${dev ? dev.device_name + ' • ' : ''}${this.TICKET_STATUS_LABELS[status]}`);
  },

  openResolveModal(ticketId) {
    const ticket = this.state.tickets.find(x => x.id === ticketId);
    if (!ticket) return;
    if (!this.canHandleTicket(ticket)) return this.denyTicket();
    this.openModal(`🔧 บันทึกผลการซ่อม Ticket #${ticketId}`, `
      <div class="form-group" style="margin-bottom:12px;">
        <label>สาเหตุที่แท้จริงและวิธีแก้ไข</label>
        <textarea id="resolveNoteInput" class="textarea" rows="3" placeholder="เช่น เปลี่ยนสาย Patch Cord เส้นใหม่ / รีเซ็ตพอร์ต PoE"></textarea>
      </div>
      <button class="btn btn-success" onclick="window.NOCApp.submitResolve(${ticketId})">บันทึกและส่ง Verify Ping</button>
    `);
  },

  async submitResolve(ticketId) {
    const t = this.state.tickets.find(x => x.id === ticketId);
    if (!t) return;
    if (!this.canHandleTicket(t)) return this.denyTicket();
    const note = document.getElementById('resolveNoteInput').value.trim() || 'ซ่อมแซมเรียบร้อย';

    if (window.NOCApi && window.NOCApi.isBackend) {
      try {
        await window.NOCApi.updateTicket({
          id: ticketId,
          assigned_to: t.assigned_to || this.state.currentUserId,
          status: 'pending_verify',
          repair_note: note,
          log_note: note
        });
        this.closeModal();
        await this.syncFromServer(false);
        this.showToast('online', `บันทึกผลซ่อม Ticket #${ticketId}`, 'รอระบบ Ping ตรวจสอบซ้ำเพื่อปิดงานอัตโนมัติ');
      } catch (err) {
        this.showToast('offline', 'บันทึกผลซ่อมไม่สำเร็จ', err.message);
      }
      return;
    }

    t.repair_note = note;
    t.status = 'pending_verify';
    this.saveState();
    this.closeModal();
    this.render();
    this.showToast('online', `บันทึกผลซ่อม Ticket #${ticketId}`, 'รอระบบ Ping ตรวจสอบซ้ำเพื่อปิดงานอัตโนมัติ');
  },

  openMemberReportModal() {
    this.openModal('📝 แจ้งซ่อมอุปกรณ์ด้วยตนเอง', `
      <div class="form-group" style="margin-bottom:12px;">
        <label>เลือกอุปกรณ์ที่มีปัญหา</label>
        <select id="repDevId" class="select">
          ${this.state.devices.map(d => `<option value="${d.id}">${d.device_name} (${d.ip_address})</option>`).join('')}
        </select>
      </div>
      <div class="form-group" style="margin-bottom:14px;">
        <label>อาการที่พบ</label>
        <textarea id="repNote" class="textarea" rows="3" placeholder="เช่น Wi-Fi เชื่อมต่อไม่ได้ / เน็ตหลุดบ่อย"></textarea>
      </div>
      <button class="btn btn-primary" onclick="window.NOCApp.submitMemberReport()">ส่งแจ้งซ่อม</button>
    `);
  },

  async submitMemberReport() {
    const devId = Number(document.getElementById('repDevId').value);
    const note = document.getElementById('repNote').value.trim() || 'ผู้ใช้งานแจ้งปัญหาผ่านหน้าเว็บ';

    if (window.NOCApi && window.NOCApi.isBackend) {
      try {
        const res = await window.NOCApi.createTicket({
          device_id: devId,
          ai_source: 'user_report',
          ai_analysis: `[User Report] ${note}`,
          reported_by: this.state.currentUserId,
          status: 'open'
        });
        this.closeModal();
        await this.syncFromServer(false);
        this.showToast('warning', `สร้างใบงานแจ้งซ่อม #${res.id}`, 'บันทึกลง MySQL และส่งเรื่องให้ทีมช่างเรียบร้อยแล้ว');
      } catch (err) {
        this.showToast('offline', 'สร้างใบงานไม่สำเร็จ', err.message);
      }
      return;
    }

    const newId = this.state.tickets.length ? Math.max(...this.state.tickets.map(t => t.id)) + 1 : 101;
    this.state.tickets.unshift({
      id: newId,
      device_id: devId,
      ai_analysis: `[User Report] ${note}`,
      assigned_to: null,
      reported_by: this.state.currentUserId,
      status: 'open',
      repair_note: '',
      created_at: window.NOCMonitor.nowStr(),
      resolved_at: null
    });
    this.saveState();
    this.closeModal();
    this.render();
    this.showToast('warning', `สร้างใบงานแจ้งซ่อม #${newId}`, 'ส่งเรื่องให้ทีมช่างเรียบร้อยแล้ว');
  },

  renderDevicesCrud(el) {
    const rows = this.state.devices.map(d => {
      const loc = this.state.locations.find(l => l.id === d.location_id) || {};
      return `
        <tr>
          <td><strong>${d.device_name}</strong></td>
          <td><code>${d.ip_address}</code></td>
          <td>${d.type}</td>
          <td>${loc.building_name || ''} ${loc.floor || ''}</td>
          <td>X:${d.pos_x}%, Y:${d.pos_y}%, Z:${d.pos_z}</td>
          <td><button class="btn btn-danger btn-sm" onclick="window.NOCApp.deleteDevice(${d.id})">ลบ</button></td>
        </tr>
      `;
    }).join('');

    el.innerHTML = `
      <div class="card" style="margin-bottom:18px;">
        <div class="card-header"><div class="card-title">➕ เพิ่มอุปกรณ์ใหม่ (Switch / Wi-Fi AP / Server)</div></div>
        <div class="form-grid">
          <div class="form-group"><label>ชื่ออุปกรณ์</label><input id="devName" class="input" placeholder="เช่น SW-C1-01" /></div>
          <div class="form-group"><label>IP Address</label><input id="devIp" class="input" placeholder="10.30.1.1" /></div>
          <div class="form-group"><label>ชนิด</label>
            <select id="devType" class="select"><option value="switch">Switch</option><option value="wifi">Wi-Fi (AP)</option><option value="server">Server</option></select>
          </div>
          <div class="form-group"><label>สถานที่</label>
            <select id="devLoc" class="select">${this.state.locations.map(l => `<option value="${l.id}">${l.building_name} - ${l.floor}</option>`).join('')}</select>
          </div>
          <div class="form-group"><label>พิกัด X (%) บนผัง</label><input id="devX" type="number" class="input" value="50" min="5" max="95" /></div>
          <div class="form-group"><label>พิกัด Y (%) บนผัง</label><input id="devY" type="number" class="input" value="50" min="5" max="95" /></div>
        </div>
        <button class="btn btn-primary" style="margin-top:12px;" onclick="window.NOCApp.addDevice()">บันทึกอุปกรณ์</button>
      </div>

      <div class="card">
        <div class="card-header"><div class="card-title">📋 รายการอุปกรณ์ในระบบ (${this.state.devices.length})</div></div>
        <div class="table-wrap">
          <table><thead><tr><th>ชื่อ</th><th>IP</th><th>ชนิด</th><th>สถานที่</th><th>พิกัด (X,Y,Z)</th><th>จัดการ</th></tr></thead><tbody>${rows}</tbody></table>
        </div>
      </div>
    `;
  },

  async addDevice() {
    const name = document.getElementById('devName').value.trim();
    const ip = document.getElementById('devIp').value.trim();
    if (!name || !ip) return this.showToast('offline', 'ข้อมูลไม่ครบ', 'กรุณากรอกชื่ออุปกรณ์และ IP Address');

    const payload = {
      device_name: name,
      ip_address: ip,
      mac_address: '',
      model_name: 'Generic Network Device',
      type: document.getElementById('devType').value,
      location_id: Number(document.getElementById('devLoc').value),
      pos_x: Number(document.getElementById('devX').value || 50),
      pos_y: Number(document.getElementById('devY').value || 50),
      pos_z: 1,
      status: 'online',
      last_latency_ms: 8
    };

    if (window.NOCApi && window.NOCApi.isBackend) {
      try {
        await window.NOCApi.createDevice(payload);
        await this.syncFromServer(false);
        this.showToast('online', 'เพิ่มอุปกรณ์ลง MySQL สำเร็จ', `${name} (${ip})`);
      } catch (err) {
        this.showToast('offline', 'เพิ่มอุปกรณ์ไม่สำเร็จ', err.message);
      }
      return;
    }

    const newId = this.state.devices.length ? Math.max(...this.state.devices.map(d => d.id)) + 1 : 1;
    this.state.devices.push(Object.assign({ id: newId, fail_streak: 0 }, payload));
    this.saveState();
    this.render();
    this.showToast('online', 'เพิ่มอุปกรณ์สำเร็จ', `${name} (${ip})`);
  },

  async deleteDevice(id) {
    if (window.NOCApi && window.NOCApi.isBackend) {
      try {
        await window.NOCApi.deleteDevice(id);
        await this.syncFromServer(false);
        this.showToast('online', 'ลบอุปกรณ์เรียบร้อย', 'อัปเดตข้อมูลใน MySQL แล้ว');
      } catch (err) {
        this.showToast('offline', 'ลบอุปกรณ์ไม่สำเร็จ', err.message);
      }
      return;
    }
    this.state.devices = this.state.devices.filter(d => d.id !== id);
    this.saveState();
    this.render();
  },

  renderLocationsCrud(el) {
    const rows = this.state.locations.map(l => `
      <tr>
        <td><strong>${l.building_name}</strong></td>
        <td>${l.floor}</td>
        <td>${l.room_name}</td>
        <td>${l.map_file ? 'มีรูปผัง' : 'ตาราง Grid มาตรฐาน'}</td>
        <td><button class="btn btn-danger btn-sm" onclick="window.NOCApp.deleteLocation(${l.id})">ลบ</button></td>
      </tr>
    `).join('');

    el.innerHTML = `
      <div class="card" style="margin-bottom:18px;">
        <div class="card-header"><div class="card-title">🏢 เพิ่มตึก / ชั้น / ตู้ Rack</div></div>
        <div class="form-grid">
          <div class="form-group"><label>ชื่อตึก/อาคาร</label><input id="locBld" class="input" placeholder="เช่น อาคารหอสมุด" /></div>
          <div class="form-group"><label>ชั้น</label><input id="locFloor" class="input" placeholder="เช่น ชั้น 2" /></div>
          <div class="form-group"><label>ห้อง / ตู้ Rack</label><input id="locRoom" class="input" placeholder="เช่น ห้องสมุด (Rack L2)" /></div>
        </div>
        <button class="btn btn-primary" style="margin-top:12px;" onclick="window.NOCApp.addLocation()">เพิ่มสถานที่</button>
      </div>
      <div class="card">
        <div class="card-header"><div class="card-title">📍 สถานที่ทั้งหมด (${this.state.locations.length})</div></div>
        <div class="table-wrap"><table><thead><tr><th>อาคาร</th><th>ชั้น</th><th>ห้อง/Rack</th><th>แผนผัง</th><th>จัดการ</th></tr></thead><tbody>${rows}</tbody></table></div>
      </div>
    `;
  },

  async addLocation() {
    const b = document.getElementById('locBld').value.trim();
    const f = document.getElementById('locFloor').value.trim();
    const r = document.getElementById('locRoom').value.trim();
    if (!b || !f) return this.showToast('offline', 'ข้อมูลไม่ครบ', 'กรุณากรอกชื่ออาคารและชั้น');

    if (window.NOCApi && window.NOCApi.isBackend) {
      try {
        await window.NOCApi.createLocation({ building_name: b, floor: f, room_name: r || '-' });
        await this.syncFromServer(false);
        this.showToast('online', 'เพิ่มสถานที่ลง MySQL สำเร็จ', `${b} ${f}`);
      } catch (err) {
        this.showToast('offline', 'เพิ่มสถานที่ไม่สำเร็จ', err.message);
      }
      return;
    }

    const newId = this.state.locations.length ? Math.max(...this.state.locations.map(x => x.id)) + 1 : 1;
    this.state.locations.push({ id: newId, building_name: b, floor: f, room_name: r || '-', map_file: '' });
    this.saveState();
    this.render();
  },

  async deleteLocation(id) {
    if (window.NOCApi && window.NOCApi.isBackend) {
      try {
        await window.NOCApi.deleteLocation(id);
        await this.syncFromServer(false);
        this.showToast('online', 'ลบสถานที่เรียบร้อย', 'อัปเดตข้อมูลใน MySQL แล้ว');
      } catch (err) {
        this.showToast('offline', 'ลบสถานที่ไม่สำเร็จ', err.message);
      }
      return;
    }
    this.state.locations = this.state.locations.filter(l => l.id !== id);
    this.saveState();
    this.render();
  },

  renderUsersCrud(el) {
    const rows = this.state.users.map(u => `
      <tr>
        <td><strong>${u.username}</strong></td>
        <td>${u.fullname}</td>
        <td><span class="badge badge-info">${u.role.toUpperCase()}</span></td>
        <td><code>${u.line_user_id || '-'}</code></td>
        <td>${u.id !== 1 ? `<button class="btn btn-danger btn-sm" onclick="window.NOCApp.deleteUser(${u.id})">ลบ</button>` : '-'}</td>
      </tr>
    `).join('');

    el.innerHTML = `
      <div class="card" style="margin-bottom:18px;">
        <div class="card-header"><div class="card-title">👤 เพิ่มผู้ใช้งานและกำหนดสิทธิ์ (Role)</div></div>
        <div class="form-grid">
          <div class="form-group"><label>Username</label><input id="uName" class="input" placeholder="tech03" /></div>
          <div class="form-group"><label>ชื่อ-นามสกุล</label><input id="uFull" class="input" placeholder="ช่างเอก ฝ่ายอาคาร" /></div>
          <div class="form-group"><label>สิทธิ์ (Role)</label>
            <select id="uRole" class="select">
              <option value="technician">Technician (ทีมช่าง)</option>
              <option value="supervisor">Supervisor (หัวหน้าช่าง)</option>
              <option value="member">Member (อาจารย์/เจ้าหน้าที่)</option>
              <option value="admin">Admin</option>
            </select>
          </div>
          <div class="form-group"><label>LINE User ID (สำหรับแจ้งเตือน)</label><input id="uLine" class="input" placeholder="U_TECH_003" /></div>
        </div>
        <button class="btn btn-primary" style="margin-top:12px;" onclick="window.NOCApp.addUser()">เพิ่มผู้ใช้</button>
      </div>
      <div class="card">
        <div class="card-header"><div class="card-title">👥 ผู้ใช้งานทั้งหมด (${this.state.users.length})</div></div>
        <div class="table-wrap"><table><thead><tr><th>Username</th><th>ชื่อ-นามสกุล</th><th>Role</th><th>LINE User ID</th><th>จัดการ</th></tr></thead><tbody>${rows}</tbody></table></div>
      </div>
    `;
  },

  async addUser() {
    const username = document.getElementById('uName').value.trim();
    const fullname = document.getElementById('uFull').value.trim();
    if (!username || !fullname) return this.showToast('offline', 'ข้อมูลไม่ครบ', 'กรุณากรอก Username และชื่อ-นามสกุล');

    const payload = {
      username,
      fullname,
      role: document.getElementById('uRole').value,
      line_user_id: document.getElementById('uLine').value.trim()
    };

    if (window.NOCApi && window.NOCApi.isBackend) {
      try {
        await window.NOCApi.createUser(payload);
        await this.syncFromServer(false);
        this.showToast('online', 'เพิ่มผู้ใช้งานลง MySQL สำเร็จ', `${username} (${fullname})`);
      } catch (err) {
        this.showToast('offline', 'เพิ่มผู้ใช้งานไม่สำเร็จ', err.message);
      }
      return;
    }

    const newId = this.state.users.length ? Math.max(...this.state.users.map(u => u.id)) + 1 : 1;
    this.state.users.push(Object.assign({ id: newId }, payload));
    this.saveState();
    this.render();
  },

  async deleteUser(id) {
    if (window.NOCApi && window.NOCApi.isBackend) {
      try {
        await window.NOCApi.deleteUser(id);
        await this.syncFromServer(false);
        this.showToast('online', 'ลบผู้ใช้งานเรียบร้อย', 'อัปเดตข้อมูลใน MySQL แล้ว');
      } catch (err) {
        this.showToast('offline', 'ลบผู้ใช้งานไม่สำเร็จ', err.message);
      }
      return;
    }
    this.state.users = this.state.users.filter(u => u.id !== id);
    this.saveState();
    this.render();
  },

  renderReports(el) {
    const counts = {};
    this.state.tickets.forEach(t => {
      counts[t.device_id] = (counts[t.device_id] || 0) + 1;
    });

    const topBroken = Object.entries(counts)
      .map(([devId, count]) => ({ dev: this.state.devices.find(d => d.id === Number(devId)), count }))
      .filter(x => x.dev)
      .sort((a, b) => b.count - a.count);

    const logRows = this.state.ping_logs.slice(0, 25).map(l => `
      <tr>
        <td>${l.checked_at}</td>
        <td><strong>${l.device_name}</strong></td>
        <td><code>${l.ip_address}</code></td>
        <td><span class="badge badge-${l.status}">${l.status.toUpperCase()}</span></td>
        <td>${l.latency_ms != null ? `${l.latency_ms} ms` : 'Timeout'}</td>
      </tr>
    `).join('');

    el.innerHTML = `
      <div class="grid-2">
        <div class="card">
          <div class="card-header"><div class="card-title">🔥 อุปกรณ์ที่พังบ่อย (เพื่อวางแผนเปลี่ยนอุปกรณ์)</div></div>
          ${topBroken.length ? topBroken.map(x => `
            <div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--border);">
              <span><strong>${x.dev.device_name}</strong> (${x.dev.ip_address})</span>
              <span class="badge badge-offline">${x.count} ครั้ง</span>
            </div>
          `).join('') : '<div style="color:var(--text-dim);">ยังไม่มีสถิติการเสีย</div>'}
        </div>
        <div class="card">
          <div class="card-header"><div class="card-title">📊 สรุป SLA การซ่อม</div></div>
          <div style="font-size:14px;line-height:1.9;">
            <div>• ใบงานทั้งหมด: <strong>${this.state.tickets.length}</strong> งาน</div>
            <div>• ปิดงานแล้ว (Closed): <strong style="color:var(--online);">${this.state.tickets.filter(t => t.status === 'closed').length}</strong> งาน</div>
            <div>• กำลังดำเนินการ: <strong style="color:var(--warning);">${this.state.tickets.filter(t => t.status !== 'closed').length}</strong> งาน</div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><div class="card-title">📜 Ping Logs ล่าสุด (25 รายการ)</div></div>
        <div class="table-wrap"><table><thead><tr><th>เวลา</th><th>อุปกรณ์</th><th>IP</th><th>สถานะ</th><th>Latency</th></tr></thead><tbody>${logRows}</tbody></table></div>
      </div>
    `;
  },

  renderSettings(el) {
    const s = this.state.settings;
    const isMysql = Boolean(window.NOCApi && window.NOCApi.isBackend);
    el.innerHTML = `
      <div class="card" style="max-width:740px;">
        <div class="card-header">
          <div class="card-title">⚙️ ตั้งค่าระบบ & OpenAI GPT API</div>
          <span class="badge ${isMysql ? 'badge-online' : 'badge-warning'}">
            ${isMysql ? '🟢 เชื่อมต่อ PHP + MySQL (noc_monitoring)' : '🟡 Demo Mode (localStorage)'}
          </span>
        </div>
        <div class="form-grid">
          <div class="form-group" style="grid-column:1 / -1;">
            <label>OpenAI API Key (หากเว้นว่าง ระบบจะใช้ Rule-Based AI อัตโนมัติ)</label>
            <input id="setKey" type="password" class="input" value="${s.openai_api_key || ''}" placeholder="sk-..." />
          </div>
          <div class="form-group">
            <label>GPT Model</label>
            <input id="setModel" class="input" value="${s.openai_model || 'gpt-4o-mini'}" />
          </div>
          <div class="form-group">
            <label>โหมดการตรวจสอบ Ping</label>
            <select id="setMonitorMode" class="select">
              <option value="simulated" ${(s.monitor_mode || 'simulated') === 'simulated' ? 'selected' : ''}>Simulated Ping (จำลองค่า Latency สำหรับนำเสนอ/ทดสอบ)</option>
              <option value="real_ping" ${s.monitor_mode === 'real_ping' ? 'selected' : ''}>Real OS Ping (ยิง Ping จริงไปยัง IP อุปกรณ์ในเครือข่าย)</option>
            </select>
          </div>
          <div class="form-group">
            <label>ความถี่ Auto-Ping (วินาที)</label>
            <input id="setInterval" type="number" class="input" value="${s.ping_interval_sec || 15}" min="5" />
          </div>
          <div class="form-group">
            <label>จำนวนครั้งที่ดับติดกันก่อนแจ้ง Offline</label>
            <input id="setThreshold" type="number" class="input" value="${s.fail_threshold || 3}" min="1" />
          </div>
          <div class="form-group">
            <label>ค่า Latency เตือน Warning (ms)</label>
            <input id="setWarnMs" type="number" class="input" value="${s.warning_latency_ms || 100}" min="20" />
          </div>
        </div>
        <div style="display:flex;gap:10px;margin-top:16px;flex-wrap:wrap;">
          <button class="btn btn-primary" onclick="window.NOCApp.saveSettings()">💾 บันทึกการตั้งค่า</button>
          <button class="btn btn-danger" onclick="window.NOCApp.resetDemo()">🔄 รีเซ็ตข้อมูลเริ่มต้น</button>
        </div>
      </div>
    `;
  },

  async saveSettings() {
    const payload = {
      openai_api_key: document.getElementById('setKey').value.trim(),
      openai_model: document.getElementById('setModel').value.trim() || 'gpt-4o-mini',
      monitor_mode: document.getElementById('setMonitorMode').value || 'simulated',
      ping_interval_sec: Number(document.getElementById('setInterval').value || 15),
      fail_threshold: Number(document.getElementById('setThreshold').value || 3),
      warning_latency_ms: Number(document.getElementById('setWarnMs').value || 100)
    };

    if (window.NOCApi && window.NOCApi.isBackend) {
      try {
        await window.NOCApi.saveSettings(payload);
        await this.syncFromServer(false);
        window.NOCMonitor.start(this);
        this.showToast('online', 'บันทึกการตั้งค่าลง MySQL แล้ว', 'อัปเดตพารามิเตอร์ Monitoring & AI เรียบร้อย');
      } catch (err) {
        this.showToast('offline', 'บันทึกการตั้งค่าไม่สำเร็จ', err.message);
      }
      return;
    }

    Object.assign(this.state.settings, payload);
    this.saveState();
    window.NOCMonitor.start(this);
    this.render();
    this.showToast('online', 'บันทึกการตั้งค่าแล้ว', 'อัปเดตพารามิเตอร์ Monitoring & AI เรียบร้อย');
  }
};

document.addEventListener('DOMContentLoaded', () => window.NOCApp.init());
