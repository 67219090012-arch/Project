/**
 * Interactive 2.5D Isometric Campus Map + Floorplan Drill-Down
 */
window.NOCMap25D = {
  selectedBuilding: null,
  selectedLocationId: null,

  render(container, app) {
    const buildings = [...new Set(app.state.locations.map(l => l.building_name))];
    if (!this.selectedBuilding && buildings.length) {
      this.selectedBuilding = buildings[0];
    }

    const buildingLocations = app.state.locations.filter(l => l.building_name === this.selectedBuilding);
    if (!this.selectedLocationId || !buildingLocations.some(l => l.id === this.selectedLocationId)) {
      this.selectedLocationId = buildingLocations[0]?.id || null;
    }

    const activeLoc = app.state.locations.find(l => l.id === this.selectedLocationId);
    const floorDevices = app.state.devices.filter(d => d.location_id === this.selectedLocationId);

    const buildingCardsHtml = buildings.map((bName, idx) => {
      const locs = app.state.locations.filter(l => l.building_name === bName);
      const locIds = locs.map(l => l.id);
      const devs = app.state.devices.filter(d => locIds.includes(d.location_id));
      const offlineCount = devs.filter(d => d.status === 'offline').length;
      const warnCount = devs.filter(d => d.status === 'warning').length;
      const onlineCount = devs.filter(d => d.status === 'online').length;
      const isSelected = bName === this.selectedBuilding;

      return `
        <div class="iso-building ${offlineCount > 0 ? 'has-offline' : ''}"
             style="${isSelected ? 'border-color: var(--accent); box-shadow: 0 0 0 2px rgba(56,189,248,0.28);' : ''}"
             onclick="window.NOCApp.selectMapBuilding('${bName.replace(/'/g, "\\'")}')">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <span class="badge badge-info">ตึกที่ ${idx + 1}</span>
            <span style="font-size:12px;color:var(--text-muted);">${locs.length} ชั้น • ${devs.length} อุปกรณ์</span>
          </div>
          <div style="font-size:15px;font-weight:700;margin-bottom:12px;">🏢 ${bName}</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <span class="badge badge-online"><span class="dot dot-online"></span>${onlineCount}</span>
            <span class="badge badge-warning"><span class="dot dot-warning"></span>${warnCount}</span>
            <span class="badge badge-offline"><span class="dot dot-offline"></span>${offlineCount}</span>
          </div>
        </div>
      `;
    }).join('');

    const floorTabsHtml = buildingLocations.map(loc => {
      const devs = app.state.devices.filter(d => d.location_id === loc.id);
      const hasOff = devs.some(d => d.status === 'offline');
      const active = loc.id === this.selectedLocationId;
      return `
        <button class="btn ${active ? 'btn-primary' : ''}" onclick="window.NOCApp.selectMapLocation(${loc.id})">
          ${hasOff ? '🔴' : '🟢'} ${loc.floor} (${loc.room_name})
        </button>
      `;
    }).join('');

    const pinsHtml = floorDevices.map(dev => {
      const icon = dev.type === 'switch' ? 'SW' : dev.type === 'wifi' ? 'AP' : 'SV';
      return `
        <div class="map-pin" style="left:${dev.pos_x}%;top:${dev.pos_y}%;"
             onclick="window.NOCApp.openDeviceDetail(${dev.id})"
             title="${dev.device_name} (${dev.ip_address})">
          <div class="pin-led ${dev.status}">${icon}</div>
          <div class="pin-label">${dev.device_name}<span class="pin-lat"> ${dev.last_latency_ms != null ? `(${dev.last_latency_ms}ms)` : '(Timeout)'}</span></div>
        </div>
      `;
    }).join('');

    container.innerHTML = `
      <div class="card" style="margin-bottom:18px;">
        <div class="card-header">
          <div class="card-title">🗺️ Interactive Campus Map (2.5D Isometric)</div>
          <div style="font-size:12.5px;color:var(--text-muted);">คลิกที่อาคารเพื่อดูผังแต่ละชั้น • คลิกจุดอุปกรณ์เพื่อดูรายละเอียดและประวัติ</div>
        </div>
        <div class="map-stage" style="min-height:auto;">
          <div class="iso-campus-grid">${buildingCardsHtml}</div>
        </div>
      </div>

      <div class="card">
        <div class="card-header" style="flex-wrap:wrap;">
          <div>
            <div class="card-title">📐 ผังอุปกรณ์: ${activeLoc ? `${activeLoc.building_name} — ${activeLoc.floor} (${activeLoc.room_name})` : '-'}</div>
            <div style="font-size:12px;color:var(--text-muted);margin-top:3px;">จุดสีเขียว = Online • เหลือง = Latency สูง • แดงกระพริบ = Offline</div>
          </div>
          <div class="floor-tabs">
            ${floorTabsHtml}
            ${activeLoc && app.canManage() ? `
              <label class="btn btn-sm" style="cursor:pointer;">
                🖼️ อัปโหลดรูปผังชั้น
                <input type="file" accept="image/*" style="display:none;" onchange="window.NOCApp.uploadFloorMap(event, ${activeLoc.id})" />
              </label>
            ` : ''}
          </div>
        </div>

        <div class="floor-canvas">
          ${activeLoc?.map_file ? `<img class="floor-bg-img" src="${activeLoc.map_file}" alt="Floor Map" />` : ''}
          ${pinsHtml || '<div style="position:absolute;inset:0;display:grid;place-items:center;color:var(--text-dim);">ยังไม่มีอุปกรณ์ในชั้นนี้</div>'}
        </div>
      </div>
    `;
  }
};
