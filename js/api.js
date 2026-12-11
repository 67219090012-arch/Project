/**
 * PHP + MySQL REST API Client (Auto-detects Backend; falls back to Demo localStorage if unavailable)
 */
window.NOCApi = {
  isBackend: false,
  actorId: 1,
  _uiTimer: null,

  setActor(userId) {
    if (userId) this.actorId = Number(userId);
  },

  async request(endpoint, method = 'GET', body = null) {
    const headers = {
      'X-User-Id': String(this.actorId || 1)
    };
    const opts = { method, headers, cache: 'no-store' };
    if (body !== null && method !== 'GET') {
      headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }

    const resp = await fetch(`api/${endpoint}`, opts);
    const text = await resp.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch (e) {
      throw new Error('Backend did not return valid JSON');
    }
    if (!resp.ok || !json || json.ok === false) {
      throw new Error((json && json.error) || `HTTP ${resp.status}`);
    }
    return json;
  },

  async loadState(userId = null) {
    if (window.location.protocol === 'file:') {
      this.isBackend = false;
      return null;
    }
    try {
      const qs = userId ? `state.php?user_id=${encodeURIComponent(userId)}` : 'state.php';
      const json = await this.request(qs, 'GET');
      if (json && json.ok && json.data) {
        this.isBackend = true;
        this.setActor(json.data.currentUserId);
        return json.data;
      }
    } catch (e) {
      this.isBackend = false;
    }
    return null;
  },

  syncUiState(payload, immediate = false) {
    if (!this.isBackend) return;
    const send = () => {
      this.request('ui_state.php', 'POST', payload).catch(() => {});
    };
    clearTimeout(this._uiTimer);
    if (immediate) {
      send();
    } else {
      this._uiTimer = setTimeout(send, 250);
    }
  },

  async uploadFloorMap(locationId, file, dataUrl) {
    const form = new FormData();
    form.append('location_id', String(locationId));
    if (file) {
      form.append('map', file);
      const resp = await fetch('api/upload_map.php', {
        method: 'POST',
        headers: { 'X-User-Id': String(this.actorId || 1) },
        body: form
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) throw new Error(json.error || 'อัปโหลดรูปไม่สำเร็จ');
      return json;
    }
    return this.request('upload_map.php', 'POST', { location_id: locationId, map_data: dataUrl });
  },

  monitorAction(action, extra = {}) {
    return this.request('monitor_action.php', 'POST', Object.assign({ action }, extra));
  },

  createDevice(payload) { return this.request('devices.php', 'POST', payload); },
  deleteDevice(id) { return this.request(`devices.php?id=${encodeURIComponent(id)}`, 'DELETE'); },

  createLocation(payload) { return this.request('locations.php', 'POST', payload); },
  deleteLocation(id) { return this.request(`locations.php?id=${encodeURIComponent(id)}`, 'DELETE'); },

  createUser(payload) { return this.request('users.php', 'POST', payload); },
  deleteUser(id) { return this.request(`users.php?id=${encodeURIComponent(id)}`, 'DELETE'); },

  createTicket(payload) { return this.request('tickets.php', 'POST', payload); },
  updateTicket(payload) { return this.request('tickets.php', 'PUT', payload); },

  dismissAlert(id) { return this.request(`alerts.php?id=${encodeURIComponent(id)}`, 'DELETE'); },
  clearAlerts() { return this.request('alerts.php?all=1', 'DELETE'); },

  saveSettings(payload) { return this.request('settings.php', 'POST', payload); }
};
