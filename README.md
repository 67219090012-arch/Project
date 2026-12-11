# Campus NOC Monitor & AI Auto-Ticket System

ระบบติดตามสถานะเครือข่าย (Network Operations Center) พร้อมการวิเคราะห์สาเหตุด้วย AI (OpenAI GPT + Rule-Based Fallback), การสร้างใบงานซ่อมอัตโนมัติ และฐานข้อมูล **PHP + MySQL (9 ตาราง)** ที่จดจำหน้าระบบและข้อมูลทั้งหมดแบบเรียลไทม์

---

## 1. วิธีเชื่อมต่อ PHP + MySQL จริง (XAMPP / Laragon — แนะนำ)
1. คัดลอกโฟลเดอร์โปรเจกต์ไปไว้ใน `C:\xampp\htdocs\Project TAE-THNG` (หรือ `C:\laragon\www\Project TAE-THNG`)
2. เปิด **Apache** และ **MySQL** ใน XAMPP / Laragon
3. เข้า **phpMyAdmin** แล้ว Import ไฟล์ `sql/schema.sql` (ระบบจะสร้างฐานข้อมูล `noc_monitoring` ทั้ง 9 ตารางพร้อมข้อมูลเริ่มต้นให้อัตโนมัติ)
4. หาก MySQL ของเครื่องมีรหัสผ่าน ให้แก้ไขใน `config/database.php` (ค่าเริ่มต้นคือ `root` / รหัสผ่านว่าง)
5. เปิดเบราว์เซอร์ไปที่ `http://localhost/Project%20TAE-THNG/index.html`
   - มุมขวาบนของแถบหัวเรื่องจะแสดงสถานะ **`MYSQL LIVE`** อัตโนมัติ
   - ทุกการเพิ่ม/ลบอุปกรณ์ สถานที่ ผู้ใช้ ใบงานซ่อม การแจ้งเตือน การอัปโหลดรูปผังชั้น รวมถึง **หน้าล่าสุดและฟิลเตอร์ที่เปิดค้างไว้** (`user_ui_state`) จะบันทึกลง MySQL ทันที
6. ตั้งค่าโหมด Ping ได้ในหน้า **System & GPT API**:
   - `Simulated Ping`: จำลองค่า Latency สำหรับนำเสนอ/ทดสอบระบบได้ทุกเครื่อง
   - `Real OS Ping`: ยิงคำสั่ง `ping` จริงไปยัง IP ของอุปกรณ์ในเครือข่าย
7. (ตัวเลือก) ตั้ง Task Scheduler / Cron ให้รันเบื้องหลังทุก 1–5 นาที:
   ```bash
   php cron/auto_monitor.php
   ```

## 2. วิธีเปิดใช้งานทันที (Demo Mode — ไม่ต้องลง PHP/MySQL)
- เปิดไฟล์ `index.html` โดยตรงผ่านเบราว์เซอร์ ระบบจะสลับเป็นโหมด **`DEMO LIVE`** (`localStorage`) อัตโนมัติ

---

## โครงสร้างฐานข้อมูล MySQL (`sql/schema.sql` — 9 ตาราง)
1. `users` — ผู้ใช้งานและสิทธิ์ (`admin`, `supervisor`, `technician`, `member`)
2. `locations` — อาคาร ชั้น ห้อง/ตู้ Rack และรูปผังชั้น (`map_file`)
3. `devices` — อุปกรณ์เครือข่าย (`switch`, `wifi`, `server`), พิกัด `(pos_x, pos_y, pos_z)`, สถานะและตัวนับ `fail_streak`
4. `ping_logs` — ประวัติผลการ Ping และ Latency รายครั้ง
5. `tickets` — ใบงานซ่อมบนกระดาน Kanban พร้อมแหล่งวิเคราะห์ (`ai_source`: `gpt` / `rule_based` / `user_report`)
6. `ticket_logs` — ประวัติการเปลี่ยนสถานะใบงาน (Audit Trail)
7. `alerts` — การแจ้งเตือนบน Dashboard (รองรับการลบทีละรายการและล้างทั้งหมด)
8. `user_ui_state` — จดจำหน้าระบบล่าสุด (`active_page`), ตึก/ชั้นบนแผนผัง 2.5D และตัวกรองหน้า Live Monitor ของผู้ใช้แต่ละคน
9. `system_settings` — ตั้งค่าระบบ, OpenAI GPT API, โหมดการ Ping และผู้ใช้งานล่าสุด

---

## โครงสร้างไฟล์หลัก
- `index.html`, `css/style.css` — หน้าเว็บหลัก (SPA Dark Mode NOC + Responsive)
- `js/data.js` — ชุดข้อมูลตั้งต้นสำหรับ Demo Mode
- `js/api.js` — ตัวเชื่อม REST API (PHP + MySQL) พร้อมระบบตรวจจับ Backend อัตโนมัติ
- `js/monitor.js` — Auto-Monitoring Engine (รองรับทั้ง MySQL API และ Demo Mode)
- `js/map25d.js` — แผนผังแคมปัส 2.5D Isometric และผังรายชั้น
- `js/app.js` — Controller หลักของทั้ง 9 หน้า และสิทธิ์การจัดการตามบทบาท (รวมกฎใบงาน Server เฉพาะ Admin/Supervisor)
- `sql/schema.sql` — สคริปต์สร้างฐานข้อมูล MySQL 9 ตาราง + Seed Data
- `config/database.php` — การเชื่อมต่อ PDO MySQL
- `api/*.php` — REST API (`state`, `ui_state`, `alerts`, `devices`, `locations`, `upload_map`, `tickets`, `users`, `ping_logs`, `settings`, `monitor_action`, `ai_analyze`)
- `cron/auto_monitor.php` — PHP Cron Job ยิง Ping จริงลง MySQL + AI วิเคราะห์ + เปิด/ปิด Ticket อัตโนมัติ
