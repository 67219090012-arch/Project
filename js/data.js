/**
 * Initial Demo Dataset (ตรงกับ schema.sql)
 * เก็บและซิงค์ลง localStorage เพื่อให้ทดสอบระบบได้ทันทีโดยไม่ต้องต่อ MySQL
 */
window.NOC_DEFAULT_DATA = {
  users: [
    { id: 1, username: 'admin', fullname: 'อ.ธนากร ผู้ดูแลระบบ', role: 'admin', line_user_id: 'U_ADMIN_001' },
    { id: 2, username: 'supervisor', fullname: 'หน.วิชัย หัวหน้าทีมช่าง', role: 'supervisor', line_user_id: 'U_SUP_001' },
    { id: 3, username: 'tech01', fullname: 'ช่างต้น ฝ่ายเครือข่าย', role: 'technician', line_user_id: 'U_TECH_001' },
    { id: 4, username: 'tech02', fullname: 'ช่างบอส ฝ่ายระบบ', role: 'technician', line_user_id: 'U_TECH_002' },
    { id: 5, username: 'member01', fullname: 'อ.สมหญิง คณะเทคโนโลยี', role: 'member', line_user_id: '' }
  ],

  locations: [
    { id: 1, building_name: 'อาคารอำนวยการ (Building A)', floor: 'ชั้น 1', room_name: 'ห้อง Server หลัก (Rack A1)', map_file: '' },
    { id: 2, building_name: 'อาคารอำนวยการ (Building A)', floor: 'ชั้น 2', room_name: 'โถงสำนักงาน (Rack A2)', map_file: '' },
    { id: 3, building_name: 'อาคารปฏิบัติการ IT (Building B)', floor: 'ชั้น 1', room_name: 'ห้อง Lab 101 (Rack B1)', map_file: '' },
    { id: 4, building_name: 'อาคารปฏิบัติการ IT (Building B)', floor: 'ชั้น 2', room_name: 'ห้อง Lab 202 (Rack B2)', map_file: '' },
    { id: 5, building_name: 'อาคารเรียนรวม (Building C)', floor: 'ชั้น 3', room_name: 'โถงทางเดิน (Rack C3)', map_file: '' }
  ],

  devices: [
    { id: 1, device_name: 'CORE-SRV-01', ip_address: '10.10.1.10', mac_address: '00:1A:2B:3C:4D:01', model_name: 'Dell PowerEdge R750', type: 'server', location_id: 1, pos_x: 28, pos_y: 38, pos_z: 1, status: 'online', fail_streak: 0, last_latency_ms: 4 },
    { id: 2, device_name: 'SW-A1-CORE', ip_address: '10.10.1.1', mac_address: '00:1A:2B:3C:4D:02', model_name: 'Cisco Catalyst 9300', type: 'switch', location_id: 1, pos_x: 56, pos_y: 48, pos_z: 1, status: 'online', fail_streak: 0, last_latency_ms: 3 },
    { id: 3, device_name: 'SW-A2-DIST', ip_address: '10.10.2.1', mac_address: '00:1A:2B:3C:4D:03', model_name: 'Aruba 2930F-48G', type: 'switch', location_id: 2, pos_x: 48, pos_y: 48, pos_z: 2, status: 'online', fail_streak: 0, last_latency_ms: 7 },
    { id: 4, device_name: 'AP-A2-01', ip_address: '10.10.2.11', mac_address: '00:1A:2B:3C:4D:04', model_name: 'UniFi U6 Pro', type: 'wifi', location_id: 2, pos_x: 24, pos_y: 30, pos_z: 2, status: 'online', fail_streak: 0, last_latency_ms: 12 },
    { id: 5, device_name: 'AP-A2-02', ip_address: '10.10.2.12', mac_address: '00:1A:2B:3C:4D:05', model_name: 'UniFi U6 Pro', type: 'wifi', location_id: 2, pos_x: 74, pos_y: 66, pos_z: 2, status: 'online', fail_streak: 0, last_latency_ms: 14 },
    { id: 6, device_name: 'SW-B1-LAB', ip_address: '10.20.1.1', mac_address: '00:1A:2B:3C:4D:06', model_name: 'Cisco Catalyst 2960X', type: 'switch', location_id: 3, pos_x: 48, pos_y: 50, pos_z: 1, status: 'online', fail_streak: 0, last_latency_ms: 6 },
    { id: 7, device_name: 'AP-B1-01', ip_address: '10.20.1.11', mac_address: '00:1A:2B:3C:4D:07', model_name: 'Aruba Instant On AP22', type: 'wifi', location_id: 3, pos_x: 76, pos_y: 28, pos_z: 1, status: 'warning', fail_streak: 0, last_latency_ms: 142 },
    { id: 8, device_name: 'SW-B2-LAB', ip_address: '10.20.2.1', mac_address: '00:1A:2B:3C:4D:08', model_name: 'Cisco Catalyst 2960X', type: 'switch', location_id: 4, pos_x: 48, pos_y: 42, pos_z: 2, status: 'online', fail_streak: 0, last_latency_ms: 8 },
    { id: 9, device_name: 'AP-B2-01', ip_address: '10.20.2.11', mac_address: '00:1A:2B:3C:4D:09', model_name: 'Aruba Instant On AP22', type: 'wifi', location_id: 4, pos_x: 22, pos_y: 62, pos_z: 2, status: 'online', fail_streak: 0, last_latency_ms: 11 },
    { id: 10, device_name: 'AP-C3-01', ip_address: '10.30.3.11', mac_address: '00:1A:2B:3C:4D:10', model_name: 'UniFi U6 Long-Range', type: 'wifi', location_id: 5, pos_x: 62, pos_y: 45, pos_z: 3, status: 'online', fail_streak: 0, last_latency_ms: 15 }
  ],

  tickets: [
    {
      id: 101,
      device_id: 7,
      ai_analysis: '[Rule-Based AI] AP-B1-01 มีค่า Latency สูงต่อเนื่อง (142 ms) ขณะที่ Switch ต้นทางปกติ คาดว่าช่องสัญญาณ Wi-Fi หนาแน่นหรือสาย LAN ช่วงปลายมีสัญญาณรบกวน',
      assigned_to: 3,
      reported_by: null,
      status: 'in_progress',
      repair_note: 'กำลังตรวจสอบสาย Patch Cord และช่องสัญญาณ 5GHz',
      created_at: '2026-11-24 18:45:00',
      resolved_at: null
    },
    {
      id: 100,
      device_id: 4,
      ai_analysis: '[Rule-Based AI] AP-A2-01 ไม่ตอบสนอง 3 ครั้งติดต่อกัน คาดว่าพอร์ต PoE ค้างหรือสายหลวม',
      assigned_to: 4,
      reported_by: null,
      status: 'closed',
      repair_note: 'รีเซ็ตพอร์ต PoE บน SW-A2-DIST และเปลี่ยนหัว RJ45 ใหม่\n[Auto Verify] Ping กลับมา Online ปกติ ปิดงานอัตโนมัติ',
      created_at: '2026-11-23 14:10:00',
      resolved_at: '2026-11-23 14:38:00'
    }
  ],

  ping_logs: [],
  alerts: [
    { id: 1, type: 'warning', title: 'AP-B1-01 Latency สูง (142 ms)', detail: 'อาคารปฏิบัติการ IT ชั้น 1 • สร้าง Ticket #101 แล้ว', time: '18:45:00' }
  ],

  settings: {
    openai_api_key: '',
    openai_model: 'gpt-4o-mini',
    ping_interval_sec: 15,
    fail_threshold: 3,
    warning_latency_ms: 100,
    ai_mode: 'rule_fallback',
    monitor_mode: 'simulated'
  }
};
