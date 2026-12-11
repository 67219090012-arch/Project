-- =====================================================================
-- Campus NOC Monitor & AI Auto-Ticket System
-- MySQL Database Schema (9 Tables — Full System + UI State Persistence)
-- รองรับ MySQL 5.7+ / 8.0+ / MariaDB 10.3+ (XAMPP / Laragon)
-- =====================================================================

CREATE DATABASE IF NOT EXISTS noc_monitoring
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE noc_monitoring;

-- 1. ตารางผู้ใช้งาน (Users)
CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    fullname VARCHAR(120) NOT NULL,
    role ENUM('admin', 'supervisor', 'technician', 'member') NOT NULL DEFAULT 'member',
    line_user_id VARCHAR(100) NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. ตารางสถานที่ (Locations)
CREATE TABLE IF NOT EXISTS locations (
    id INT AUTO_INCREMENT PRIMARY KEY,
    building_name VARCHAR(120) NOT NULL,
    floor VARCHAR(30) NOT NULL,
    room_name VARCHAR(120) NOT NULL,
    map_file MEDIUMTEXT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. ตารางอุปกรณ์เครือข่าย (Devices)
CREATE TABLE IF NOT EXISTS devices (
    id INT AUTO_INCREMENT PRIMARY KEY,
    device_name VARCHAR(120) NOT NULL,
    ip_address VARCHAR(45) NOT NULL,
    mac_address VARCHAR(32) NULL,
    model_name VARCHAR(100) NULL,
    type ENUM('switch', 'wifi', 'server') NOT NULL DEFAULT 'switch',
    location_id INT NOT NULL,
    pos_x DECIMAL(6,2) NOT NULL DEFAULT 50.00,
    pos_y DECIMAL(6,2) NOT NULL DEFAULT 50.00,
    pos_z DECIMAL(6,2) NOT NULL DEFAULT 1.00,
    status ENUM('online', 'warning', 'offline') NOT NULL DEFAULT 'online',
    fail_streak TINYINT UNSIGNED NOT NULL DEFAULT 0,
    last_latency_ms INT NULL,
    is_simulated_offline TINYINT(1) NOT NULL DEFAULT 0,
    is_simulated_warning TINYINT(1) NOT NULL DEFAULT 0,
    last_checked_at DATETIME NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_devices_location (location_id),
    INDEX idx_devices_status (status),
    CONSTRAINT fk_devices_location FOREIGN KEY (location_id) REFERENCES locations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. ตารางประวัติการ Ping (Ping Logs)
CREATE TABLE IF NOT EXISTS ping_logs (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    device_id INT NOT NULL,
    status ENUM('online', 'warning', 'offline') NOT NULL,
    latency_ms INT NULL,
    checked_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_ping_device_time (device_id, checked_at),
    INDEX idx_ping_checked_at (checked_at),
    CONSTRAINT fk_ping_device FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. ตารางใบงานซ่อม (Tickets)
CREATE TABLE IF NOT EXISTS tickets (
    id INT AUTO_INCREMENT PRIMARY KEY,
    device_id INT NOT NULL,
    ai_source ENUM('gpt', 'rule_based', 'user_report') NOT NULL DEFAULT 'rule_based',
    ai_analysis TEXT NULL,
    assigned_to INT NULL,
    reported_by INT NULL,
    status ENUM('open', 'assigned', 'in_progress', 'pending_verify', 'closed') NOT NULL DEFAULT 'open',
    repair_note TEXT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    resolved_at DATETIME NULL,
    INDEX idx_tickets_device_status (device_id, status),
    INDEX idx_tickets_status_created (status, created_at),
    CONSTRAINT fk_tickets_device FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE,
    CONSTRAINT fk_tickets_assigned FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT fk_tickets_reporter FOREIGN KEY (reported_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. ตารางประวัติการเปลี่ยนสถานะใบงานซ่อม (Ticket Audit Logs)
CREATE TABLE IF NOT EXISTS ticket_logs (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    ticket_id INT NOT NULL,
    actor_id INT NULL,
    old_status VARCHAR(30) NULL,
    new_status VARCHAR(30) NOT NULL,
    note TEXT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_tlog_ticket (ticket_id, created_at),
    CONSTRAINT fk_tlog_ticket FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
    CONSTRAINT fk_tlog_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. ตารางการแจ้งเตือนบน Dashboard (Alerts)
CREATE TABLE IF NOT EXISTS alerts (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    type ENUM('online', 'warning', 'offline', 'info') NOT NULL DEFAULT 'info',
    title VARCHAR(255) NOT NULL,
    detail TEXT NULL,
    device_id INT NULL,
    ticket_id INT NULL,
    is_dismissed TINYINT(1) NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_alerts_active (is_dismissed, created_at),
    CONSTRAINT fk_alerts_device FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE SET NULL,
    CONSTRAINT fk_alerts_ticket FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. ตารางจดจำหน้าระบบและตัวกรองล่าสุดของผู้ใช้แต่ละคน (User UI State)
CREATE TABLE IF NOT EXISTS user_ui_state (
    user_id INT PRIMARY KEY,
    active_page VARCHAR(40) NOT NULL DEFAULT 'dashboard',
    selected_building VARCHAR(120) NULL,
    selected_location_id INT NULL,
    live_search_query VARCHAR(120) NOT NULL DEFAULT '',
    live_status_filter VARCHAR(20) NOT NULL DEFAULT 'all',
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_uistate_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_uistate_loc FOREIGN KEY (selected_location_id) REFERENCES locations(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. ตารางตั้งค่าระบบ (System Settings)
CREATE TABLE IF NOT EXISTS system_settings (
    setting_key VARCHAR(80) PRIMARY KEY,
    setting_value TEXT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- Seed Data (ข้อมูลเริ่มต้นตรงกับหน้าเว็บ)
-- =====================================================================

INSERT IGNORE INTO users (id, username, password, fullname, role, line_user_id) VALUES
(1, 'admin', '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'อ.ธนากร ผู้ดูแลระบบ', 'admin', 'U_ADMIN_001'),
(2, 'supervisor', '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'หน.วิชัย หัวหน้าทีมช่าง', 'supervisor', 'U_SUP_001'),
(3, 'tech01', '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'ช่างต้น ฝ่ายเครือข่าย', 'technician', 'U_TECH_001'),
(4, 'tech02', '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'ช่างบอส ฝ่ายระบบ', 'technician', 'U_TECH_002'),
(5, 'member01', '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'อ.สมหญิง คณะเทคโนโลยี', 'member', NULL);

INSERT IGNORE INTO locations (id, building_name, floor, room_name, map_file) VALUES
(1, 'อาคารอำนวยการ (Building A)', 'ชั้น 1', 'ห้อง Server หลัก (Rack A1)', NULL),
(2, 'อาคารอำนวยการ (Building A)', 'ชั้น 2', 'โถงสำนักงาน (Rack A2)', NULL),
(3, 'อาคารปฏิบัติการ IT (Building B)', 'ชั้น 1', 'ห้อง Lab 101 (Rack B1)', NULL),
(4, 'อาคารปฏิบัติการ IT (Building B)', 'ชั้น 2', 'ห้อง Lab 202 (Rack B2)', NULL),
(5, 'อาคารเรียนรวม (Building C)', 'ชั้น 3', 'โถงทางเดิน (Rack C3)', NULL);

INSERT IGNORE INTO devices (id, device_name, ip_address, mac_address, model_name, type, location_id, pos_x, pos_y, pos_z, status, fail_streak, last_latency_ms, is_simulated_offline, is_simulated_warning) VALUES
(1,  'CORE-SRV-01', '10.10.1.10', '00:1A:2B:3C:4D:01', 'Dell PowerEdge R750',    'server', 1, 28, 38, 1, 'online',  0, 4,   0, 0),
(2,  'SW-A1-CORE',  '10.10.1.1',  '00:1A:2B:3C:4D:02', 'Cisco Catalyst 9300',    'switch', 1, 56, 48, 1, 'online',  0, 3,   0, 0),
(3,  'SW-A2-DIST',  '10.10.2.1',  '00:1A:2B:3C:4D:03', 'Aruba 2930F-48G',        'switch', 2, 48, 48, 2, 'online',  0, 7,   0, 0),
(4,  'AP-A2-01',    '10.10.2.11', '00:1A:2B:3C:4D:04', 'UniFi U6 Pro',           'wifi',   2, 24, 30, 2, 'online',  0, 12,  0, 0),
(5,  'AP-A2-02',    '10.10.2.12', '00:1A:2B:3C:4D:05', 'UniFi U6 Pro',           'wifi',   2, 74, 66, 2, 'online',  0, 14,  0, 0),
(6,  'SW-B1-LAB',   '10.20.1.1',  '00:1A:2B:3C:4D:06', 'Cisco Catalyst 2960X',   'switch', 3, 48, 50, 1, 'online',  0, 6,   0, 0),
(7,  'AP-B1-01',    '10.20.1.11', '00:1A:2B:3C:4D:07', 'Aruba Instant On AP22',  'wifi',   3, 76, 28, 1, 'warning', 0, 142, 0, 1),
(8,  'SW-B2-LAB',   '10.20.2.1',  '00:1A:2B:3C:4D:08', 'Cisco Catalyst 2960X',   'switch', 4, 48, 42, 2, 'online',  0, 8,   0, 0),
(9,  'AP-B2-01',    '10.20.2.11', '00:1A:2B:3C:4D:09', 'Aruba Instant On AP22',  'wifi',   4, 22, 62, 2, 'online',  0, 11,  0, 0),
(10, 'AP-C3-01',    '10.30.3.11', '00:1A:2B:3C:4D:10', 'UniFi U6 Long-Range',    'wifi',   5, 62, 45, 3, 'online',  0, 15,  0, 0);

INSERT IGNORE INTO tickets (id, device_id, ai_source, ai_analysis, assigned_to, reported_by, status, repair_note, created_at, resolved_at) VALUES
(100, 4, 'rule_based', '[Rule-Based AI] AP-A2-01 ไม่ตอบสนอง 3 ครั้งติดต่อกัน คาดว่าพอร์ต PoE ค้างหรือสายหลวม', 4, NULL, 'closed', 'รีเซ็ตพอร์ต PoE บน SW-A2-DIST และเปลี่ยนหัว RJ45 ใหม่\n[Auto Verify] Ping กลับมา Online ปกติ ปิดงานอัตโนมัติ', '2026-11-23 14:10:00', '2026-11-23 14:38:00'),
(101, 7, 'rule_based', '[Rule-Based AI] AP-B1-01 มีค่า Latency สูงต่อเนื่อง (142 ms) ขณะที่ Switch ต้นทางปกติ คาดว่าช่องสัญญาณ Wi-Fi หนาแน่นหรือสาย LAN ช่วงปลายมีสัญญาณรบกวน', 3, NULL, 'in_progress', 'กำลังตรวจสอบสาย Patch Cord และช่องสัญญาณ 5GHz', '2026-11-24 18:45:00', NULL);

INSERT IGNORE INTO ticket_logs (id, ticket_id, actor_id, old_status, new_status, note, created_at) VALUES
(1, 100, NULL, NULL, 'open', 'สร้างใบงานอัตโนมัติจากระบบ Monitoring', '2026-11-23 14:10:00'),
(2, 100, 4, 'open', 'closed', 'รีเซ็ตพอร์ต PoE และปิดงานอัตโนมัติ', '2026-11-23 14:38:00'),
(3, 101, NULL, NULL, 'open', 'สร้างใบงานอัตโนมัติจาก Latency สูงต่อเนื่อง', '2026-11-24 18:45:00'),
(4, 101, 3, 'open', 'in_progress', 'กำลังตรวจสอบสาย Patch Cord และช่องสัญญาณ 5GHz', '2026-11-24 18:50:00');

INSERT IGNORE INTO alerts (id, type, title, detail, device_id, ticket_id, is_dismissed, created_at) VALUES
(1, 'warning', 'AP-B1-01 Latency สูง (142 ms)', 'อาคารปฏิบัติการ IT ชั้น 1 • สร้าง Ticket #101 แล้ว', 7, 101, 0, '2026-11-24 18:45:00');

INSERT IGNORE INTO user_ui_state (user_id, active_page, selected_building, selected_location_id, live_search_query, live_status_filter) VALUES
(1, 'dashboard', 'อาคารอำนวยการ (Building A)', 1, '', 'all'),
(2, 'dashboard', 'อาคารอำนวยการ (Building A)', 1, '', 'all'),
(3, 'dashboard', 'อาคารอำนวยการ (Building A)', 1, '', 'all'),
(4, 'dashboard', 'อาคารอำนวยการ (Building A)', 1, '', 'all'),
(5, 'dashboard', 'อาคารอำนวยการ (Building A)', 1, '', 'all');

INSERT INTO system_settings (setting_key, setting_value) VALUES
('openai_api_key', ''),
('openai_model', 'gpt-4o-mini'),
('ping_interval_sec', '15'),
('fail_threshold', '3'),
('warning_latency_ms', '100'),
('ai_mode', 'rule_fallback'),
('monitor_mode', 'simulated'),
('last_active_user_id', '1')
ON DUPLICATE KEY UPDATE setting_value = setting_value;
