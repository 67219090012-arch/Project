/**
 * Auto Monitoring Engine
 * รองรับทั้งโหมด MySQL จริง (เรียก api/monitor_action.php) และ Demo Mode (localStorage)
 */
window.NOCMonitor = {
  timer: null,
  isRunning: false,

  start(app) {
    this.stop();
    const sec = Math.max(5, Number(app.state.settings.ping_interval_sec || 15));
    this.timer = setInterval(() => this.runCycle(app, false, true), sec * 1000);
  },

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  },

  nowStr() {
    const d = new Date();
    return d.toISOString().slice(0, 19).replace('T', ' ');
  },

  timeOnly() {
    return new Date().toTimeString().slice(0, 8);
  },

  async analyzeOutage(app, device) {
    const loc = app.state.locations.find(l => l.id === device.location_id) || {};
    const neighbors = app.state.devices.filter(d => d.location_id === device.location_id && d.id !== device.id);
    const offlineNeighbors = neighbors.filter(d => d.status === 'offline');
    const apiKey = (app.state.settings.openai_api_key || '').trim();

    if (apiKey && !apiKey.startsWith('********')) {
      try {
        const neighborText = offlineNeighbors.length
          ? offlineNeighbors.map(n => `${n.device_name} (${n.type}, ${n.ip_address})`).join(', ')
          : 'ไม่มีอุปกรณ์ข้างเคียงดับพร้อมกัน';
        const prompt = `วิเคราะห์เหตุขัดข้องเครือข่ายสั้นๆ ภาษาไทย (2-3 ประโยค): อุปกรณ์ ${device.device_name} (${device.type}, ${device.ip_address}) ที่ ${loc.building_name || ''} ${loc.floor || ''} ${loc.room_name || ''} สถานะ Offline อุปกรณ์ข้างเคียงที่ดับพร้อมกัน: ${neighborText}`;

        const resp = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey}`
          },
          body: JSON.stringify({
            model: app.state.settings.openai_model || 'gpt-4o-mini',
            messages: [
              { role: 'system', content: 'You are a concise Thai NOC network troubleshooting assistant.' },
              { role: 'user', content: prompt }
            ],
            temperature: 0.3,
            max_tokens: 220
          })
        });
        if (resp.ok) {
          const json = await resp.json();
          const text = json.choices?.[0]?.message?.content;
          if (text) return `[GPT] ${text}`;
        }
      } catch (e) {
        // Fallback to rule-based if network/CORS/key fails
      }
    }

    const place = `${loc.building_name || ''} ${loc.floor || ''} ${loc.room_name || ''}`.trim();
    if (device.type === 'switch' && offlineNeighbors.length > 0) {
      return `[Rule-Based AI] ${device.device_name} (${place}) ดับพร้อมกับอุปกรณ์ข้างเคียง ${offlineNeighbors.length} ตัว คาดว่าไฟดับเฉพาะจุด หรือสาย Uplink/Fiber ขาด แนะนำให้เช็คตู้ Rack และ UPS ที่ ${place}`;
    }
    if (device.type === 'wifi' && offlineNeighbors.length === 0) {
      return `[Rule-Based AI] ${device.device_name} ดับเพียงตัวเดียวขณะที่ Switch ต้นทางปกติ คาดว่าสาย LAN/PoE หลวม หรือ AP ค้าง แนะนำให้ตรวจสอบพอร์ต PoE ที่ ${place}`;
    }
    if (device.type === 'server') {
      return `[Rule-Based AI] เซิร์ฟเวอร์ ${device.device_name} (${device.ip_address}) ไม่ตอบสนองติดต่อกัน ควรตรวจสอบ OS/Service, สาย LAN และระบบไฟใน ${place}`;
    }
    return `[Rule-Based AI] พบ ${device.device_name} (${device.ip_address}) Offline ที่ ${place} แนะนำให้ตรวจสอบสายสัญญาณและแหล่งจ่ายไฟ`;
  },

  async runCycle(app, manual = false, background = false) {
    if (this.isRunning) return;
    this.isRunning = true;
    try {
      if (window.NOCApi && window.NOCApi.isBackend) {
        const res = await window.NOCApi.monitorAction('ping_cycle');
        await app.syncFromServer(background);
        if (manual) {
          const checked = res?.data?.checked ?? app.state.devices.length;
          app.showToast('online', 'Ping รอบใหม่สำเร็จ (MySQL)', `บันทึกผลตรวจสอบอุปกรณ์ทั้งหมด ${checked} ตัวลงฐานข้อมูลแล้ว`);
        }
        return;
      }

      const threshold = Math.max(1, Number(app.state.settings.fail_threshold || 3));
      const warnMs = Math.max(20, Number(app.state.settings.warning_latency_ms || 100));
      const ts = this.nowStr();

      for (const dev of app.state.devices) {
        if (dev._forcedOffline) {
          dev.fail_streak = (dev.fail_streak || 0) + 1;
          dev.last_latency_ms = null;
          dev.status = dev.fail_streak >= threshold ? 'offline' : 'warning';
        } else {
          const base = dev.type === 'server' ? 4 : dev.type === 'switch' ? 7 : 14;
          const jitter = Math.floor(Math.random() * 14);
          const latency = dev._forcedWarning ? (warnMs + 45) : (base + jitter);
          dev.fail_streak = 0;
          dev.last_latency_ms = latency;
          dev.status = latency >= warnMs ? 'warning' : 'online';
        }

        app.state.ping_logs.unshift({
          id: Date.now() + Math.floor(Math.random() * 1000),
          device_id: dev.id,
          device_name: dev.device_name,
          ip_address: dev.ip_address,
          status: dev.status,
          latency_ms: dev.last_latency_ms,
          checked_at: ts
        });

        // Step 3 & 4: ครบเกณฑ์ -> AI Analyze + Auto Ticket
        if (dev.status === 'offline') {
          const existing = app.state.tickets.find(t => t.device_id === dev.id && t.status !== 'closed');
          if (!existing) {
            const analysis = await this.analyzeOutage(app, dev);
            const newId = app.state.tickets.length ? Math.max(...app.state.tickets.map(t => t.id)) + 1 : 101;
            const loc = app.state.locations.find(l => l.id === dev.location_id) || {};
            app.state.tickets.unshift({
              id: newId,
              device_id: dev.id,
              ai_analysis: analysis,
              assigned_to: null,
              reported_by: null,
              status: 'open',
              repair_note: '',
              created_at: ts,
              resolved_at: null
            });
            app.pushAlert('offline', `🔴 ${dev.device_name} Offline (สร้าง Ticket #${newId})`, `${loc.building_name || ''} ${loc.floor || ''} • ${analysis}`);
          }
        }

        // Step 6: Verify & Close
        if (dev.status === 'online') {
          const pending = app.state.tickets.find(t => t.device_id === dev.id && t.status === 'pending_verify');
          if (pending) {
            pending.status = 'closed';
            pending.resolved_at = ts;
            pending.repair_note = (pending.repair_note ? pending.repair_note + '\n' : '') + '[Auto Verify] Ping กลับมา Online ปกติ ปิดงานอัตโนมัติ';
            app.pushAlert('online', `🟢 ปิดงาน Ticket #${pending.id} อัตโนมัติ`, `${dev.device_name} กลับมา Online แล้ว`);
          }
        }
      }

      if (app.state.ping_logs.length > 200) {
        app.state.ping_logs = app.state.ping_logs.slice(0, 200);
      }

      app.saveState();
      if (background) {
        app.refreshLive();
      } else {
        app.render();
      }
      if (manual) {
        app.showToast('online', 'Ping รอบใหม่สำเร็จ', `ตรวจสอบอุปกรณ์ทั้งหมด ${app.state.devices.length} ตัวแล้ว`);
      }
    } catch (err) {
      if (manual) {
        app.showToast('offline', 'Ping ไม่สำเร็จ', err.message || 'ไม่สามารถเชื่อมต่อฐานข้อมูลได้');
      }
    } finally {
      this.isRunning = false;
    }
  },

  async simulateOutage(app, deviceId, includeFloorNeighbors = false) {
    const dev = app.state.devices.find(d => d.id === deviceId);
    if (!dev) return;

    const threshold = Math.max(1, Number(app.state.settings.fail_threshold || 3));

    if (window.NOCApi && window.NOCApi.isBackend) {
      try {
        const res = await window.NOCApi.monitorAction('simulate_outage', {
          device_id: deviceId,
          include_neighbors: includeFloorNeighbors
        });
        await app.syncFromServer(false);
        const cnt = res?.data?.affected_count || 1;
        app.showToast('offline', `จำลองอุปกรณ์ดับ (${cnt} ตัว)`, `บันทึกลง MySQL ครบ ${threshold} ครั้ง และสร้าง Ticket พร้อมวิเคราะห์ AI แล้ว`);
      } catch (err) {
        app.showToast('offline', 'เกิดข้อผิดพลาด', err.message);
      }
      return;
    }

    const targets = [dev];
    if (includeFloorNeighbors) {
      app.state.devices
        .filter(d => d.location_id === dev.location_id && d.id !== dev.id)
        .forEach(n => targets.push(n));
    }

    targets.forEach(t => {
      t._forcedOffline = true;
      t._forcedWarning = false;
      t.fail_streak = threshold;
      t.status = 'offline';
      t.last_latency_ms = null;
    });

    await this.runCycle(app, false);
    app.showToast('offline', `จำลองอุปกรณ์ดับ (${targets.length} ตัว)`, `ระบบตรวจพบ Offline ครบ ${threshold} ครั้ง และสร้าง Ticket พร้อมวิเคราะห์ AI แล้ว`);
  },

  async simulateRecover(app, deviceId) {
    const dev = app.state.devices.find(d => d.id === deviceId);
    if (!dev) return;

    if (window.NOCApi && window.NOCApi.isBackend) {
      try {
        await window.NOCApi.monitorAction('simulate_recover', { device_id: deviceId });
        await app.syncFromServer(false);
        app.showToast('online', `กู้คืน ${dev.device_name} สำเร็จ`, 'อัปเดตสถานะใน MySQL และตรวจสอบปิดงานอัตโนมัติแล้ว');
      } catch (err) {
        app.showToast('offline', 'กู้คืนไม่สำเร็จ', err.message);
      }
      return;
    }

    dev._forcedOffline = false;
    dev._forcedWarning = false;
    dev.fail_streak = 0;
    await this.runCycle(app, false);
    app.showToast('online', `กู้คืน ${dev.device_name} สำเร็จ`, 'อุปกรณ์กลับมา Online และตรวจสอบปิดงานอัตโนมัติแล้ว');
  }
};
