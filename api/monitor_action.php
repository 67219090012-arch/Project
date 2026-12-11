<?php
/**
 * Live Monitoring & Simulation Action API (MySQL Backed)
 * POST /api/monitor_action.php
 * Actions:
 * - ping_cycle       : รันตรวจสอบอุปกรณ์ทั้งหมด 1 รอบ (รองรับโหมด simulated และ real_ping)
 * - simulate_outage  : จำลองอุปกรณ์ดับครบเกณฑ์ + AI วิเคราะห์ + สร้าง Ticket + Alert ลง MySQL
 * - simulate_recover : กู้คืนอุปกรณ์กลับมา Online + Auto Verify & Close Ticket
 * - reset_demo       : รีเซ็ตข้อมูลกลับสู่ค่าเริ่มต้นในฐานข้อมูล
 */
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/ai_analyze.php';

function pingHostReal(string $ip): array
{
    $isWin = stripos(PHP_OS_FAMILY, 'Windows') !== false;
    $cmd = $isWin
        ? sprintf('ping -n 1 -w 1000 %s', escapeshellarg($ip))
        : sprintf('ping -c 1 -W 1 %s', escapeshellarg($ip));

    $output = [];
    $exitCode = 1;
    @exec($cmd, $output, $exitCode);
    $joined = implode("\n", $output);

    if ($exitCode !== 0) {
        return ['alive' => false, 'latency' => null];
    }
    if (preg_match('/time[=<]\s*([\d\.]+)\s*ms/i', $joined, $m)) {
        return ['alive' => true, 'latency' => (int)round((float)$m[1])];
    }
    return ['alive' => true, 'latency' => 1];
}

function executeMonitorCycle(PDO $pdo, array $settings): array
{
    $threshold = max(1, (int)($settings['fail_threshold'] ?? 3));
    $warnMs = max(20, (int)($settings['warning_latency_ms'] ?? 100));
    $mode = (string)($settings['monitor_mode'] ?? 'simulated');

    $devices = $pdo->query(
        "SELECT d.*, l.building_name, l.floor, l.room_name
         FROM devices d
         JOIN locations l ON d.location_id = l.id
         ORDER BY d.id ASC"
    )->fetchAll();

    $insertLog = $pdo->prepare(
        "INSERT INTO ping_logs (device_id, status, latency_ms, checked_at) VALUES (?, ?, ?, NOW())"
    );
    $updateDev = $pdo->prepare(
        "UPDATE devices SET status = ?, fail_streak = ?, last_latency_ms = ?, last_checked_at = NOW() WHERE id = ?"
    );

    $createdTickets = [];
    $closedTickets = [];

    foreach ($devices as $dev) {
        $devId = (int)$dev['id'];
        $failStreak = (int)$dev['fail_streak'];
        $isSimOff = ((int)($dev['is_simulated_offline'] ?? 0)) === 1;
        $isSimWarn = ((int)($dev['is_simulated_warning'] ?? 0)) === 1;

        if ($isSimOff) {
            $failStreak++;
            $latency = null;
            $newStatus = ($failStreak >= $threshold) ? 'offline' : 'warning';
        } elseif ($mode === 'real_ping') {
            $res = pingHostReal((string)$dev['ip_address']);
            if (!$res['alive']) {
                $failStreak++;
                $latency = null;
                $newStatus = ($failStreak >= $threshold) ? 'offline' : 'warning';
            } else {
                $failStreak = 0;
                $latency = $res['latency'];
                $newStatus = ($latency >= $warnMs) ? 'warning' : 'online';
            }
        } else {
            $base = $dev['type'] === 'server' ? 4 : ($dev['type'] === 'switch' ? 7 : 14);
            $jitter = random_int(0, 13);
            $latency = $isSimWarn ? ($warnMs + 45) : ($base + $jitter);
            $failStreak = 0;
            $newStatus = ($latency >= $warnMs) ? 'warning' : 'online';
        }

        $insertLog->execute([$devId, $newStatus, $latency]);
        $updateDev->execute([$newStatus, $failStreak, $latency, $devId]);

        // Step 3 & 4: ครบเกณฑ์ Offline -> AI Analyze + Auto Ticket + Alert
        if ($newStatus === 'offline') {
            $openCheck = $pdo->prepare("SELECT id FROM tickets WHERE device_id = ? AND status != 'closed' LIMIT 1");
            $openCheck->execute([$devId]);
            if (!$openCheck->fetch()) {
                $nStmt = $pdo->prepare("SELECT * FROM devices WHERE location_id = ? AND id != ?");
                $nStmt->execute([(int)$dev['location_id'], $devId]);
                $neighbors = $nStmt->fetchAll();

                $ai = analyzeOutageWithAI($pdo, $dev, $neighbors);
                $aiSource = ($ai['source'] ?? '') === 'gpt' ? 'gpt' : 'rule_based';
                $analysis = (string)($ai['analysis'] ?? '');

                $tStmt = $pdo->prepare(
                    "INSERT INTO tickets (device_id, ai_source, ai_analysis, status, created_at)
                     VALUES (?, ?, ?, 'open', NOW())"
                );
                $tStmt->execute([$devId, $aiSource, $analysis]);
                $ticketId = (int)$pdo->lastInsertId();

                logTicketChange($pdo, $ticketId, null, null, 'open', 'สร้างใบงานอัตโนมัติ (AI Auto-Ticket)');
                pushDbAlert(
                    $pdo,
                    'offline',
                    "🔴 {$dev['device_name']} Offline (สร้าง Ticket #{$ticketId})",
                    trim(($dev['building_name'] ?? '') . ' ' . ($dev['floor'] ?? '')) . " • {$analysis}",
                    $devId,
                    $ticketId
                );
                $createdTickets[] = $ticketId;
            }
        }

        // Step 6: Auto Verify & Close
        if ($newStatus === 'online') {
            $pStmt = $pdo->prepare("SELECT id, repair_note FROM tickets WHERE device_id = ? AND status = 'pending_verify'");
            $pStmt->execute([$devId]);
            foreach ($pStmt->fetchAll() as $pt) {
                $tid = (int)$pt['id'];
                $note = trim((string)($pt['repair_note'] ?? ''));
                $newNote = ($note !== '' ? $note . "\n" : '') . '[Auto Verify] Ping กลับมา Online ปกติ ปิดงานอัตโนมัติ';

                $closeStmt = $pdo->prepare(
                    "UPDATE tickets SET status = 'closed', resolved_at = NOW(), repair_note = ? WHERE id = ?"
                );
                $closeStmt->execute([$newNote, $tid]);

                logTicketChange($pdo, $tid, null, 'pending_verify', 'closed', 'Auto Verify Ping กลับมา Online ปกติ');
                pushDbAlert(
                    $pdo,
                    'online',
                    "🟢 ปิดงาน Ticket #{$tid} อัตโนมัติ",
                    "{$dev['device_name']} กลับมา Online แล้ว",
                    $devId,
                    $tid
                );
                $closedTickets[] = $tid;
            }
        }
    }

    // ตัด Ping Logs เก่าเก็บไว้ล่าสุด 1,000 แถวไม่ให้ฐานข้อมูลโตเกินจำเป็น
    $pdo->exec(
        "DELETE FROM ping_logs
         WHERE id NOT IN (SELECT id FROM (SELECT id FROM ping_logs ORDER BY id DESC LIMIT 1000) AS keep_logs)"
    );

    return [
        'checked'         => count($devices),
        'created_tickets' => $createdTickets,
        'closed_tickets'  => $closedTickets,
    ];
}

try {
    $pdo = getDbConnection();
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
        jsonResponse(['ok' => false, 'error' => 'Method not allowed'], 405);
    }

    $input = getJsonInput();
    $action = (string)($input['action'] ?? 'ping_cycle');
    $settings = loadSettingsMap($pdo, false);

    if ($action === 'ping_cycle') {
        $summary = executeMonitorCycle($pdo, $settings);
        jsonResponse(['ok' => true, 'data' => $summary]);
    }

    if ($action === 'simulate_outage') {
        $deviceId = (int)($input['device_id'] ?? 0);
        $includeNeighbors = !empty($input['include_neighbors']);
        if ($deviceId <= 0) {
            jsonResponse(['ok' => false, 'error' => 'device_id required'], 400);
        }

        $dStmt = $pdo->prepare("SELECT * FROM devices WHERE id = ? LIMIT 1");
        $dStmt->execute([$deviceId]);
        $dev = $dStmt->fetch();
        if (!$dev) {
            jsonResponse(['ok' => false, 'error' => 'Device not found'], 404);
        }

        $threshold = max(1, (int)($settings['fail_threshold'] ?? 3));
        $targetIds = [$deviceId];
        if ($includeNeighbors) {
            $nStmt = $pdo->prepare("SELECT id FROM devices WHERE location_id = ? AND id != ?");
            $nStmt->execute([(int)$dev['location_id'], $deviceId]);
            foreach ($nStmt->fetchAll() as $n) {
                $targetIds[] = (int)$n['id'];
            }
        }

        $upd = $pdo->prepare(
            "UPDATE devices
             SET is_simulated_offline = 1, is_simulated_warning = 0, fail_streak = ?, status = 'offline', last_latency_ms = NULL
             WHERE id = ?"
        );
        foreach ($targetIds as $tid) {
            $upd->execute([$threshold, $tid]);
        }

        $summary = executeMonitorCycle($pdo, $settings);
        $summary['affected_count'] = count($targetIds);
        jsonResponse(['ok' => true, 'data' => $summary]);
    }

    if ($action === 'simulate_recover') {
        $deviceId = (int)($input['device_id'] ?? 0);
        if ($deviceId <= 0) {
            jsonResponse(['ok' => false, 'error' => 'device_id required'], 400);
        }

        $upd = $pdo->prepare(
            "UPDATE devices
             SET is_simulated_offline = 0, is_simulated_warning = 0, fail_streak = 0, status = 'online'
             WHERE id = ?"
        );
        $upd->execute([$deviceId]);

        $summary = executeMonitorCycle($pdo, $settings);
        jsonResponse(['ok' => true, 'data' => $summary]);
    }

    if ($action === 'reset_demo') {
        $pdo->exec("DELETE FROM alerts");
        $pdo->exec("DELETE FROM ticket_logs");
        $pdo->exec("DELETE FROM tickets");
        $pdo->exec("DELETE FROM ping_logs");

        // คืนค่าสถานที่และอุปกรณ์เริ่มต้นหากถูกลบไป เพื่อไม่ให้ติด FK
        $pdo->exec(
            "INSERT IGNORE INTO locations (id, building_name, floor, room_name, map_file) VALUES
             (1, 'อาคารอำนวยการ (Building A)', 'ชั้น 1', 'ห้อง Server หลัก (Rack A1)', NULL),
             (2, 'อาคารอำนวยการ (Building A)', 'ชั้น 2', 'โถงสำนักงาน (Rack A2)', NULL),
             (3, 'อาคารปฏิบัติการ IT (Building B)', 'ชั้น 1', 'ห้อง Lab 101 (Rack B1)', NULL),
             (4, 'อาคารปฏิบัติการ IT (Building B)', 'ชั้น 2', 'ห้อง Lab 202 (Rack B2)', NULL),
             (5, 'อาคารเรียนรวม (Building C)', 'ชั้น 3', 'โถงทางเดิน (Rack C3)', NULL)"
        );
        $pdo->exec(
            "INSERT IGNORE INTO devices (id, device_name, ip_address, mac_address, model_name, type, location_id, pos_x, pos_y, pos_z, status, fail_streak, last_latency_ms, is_simulated_offline, is_simulated_warning) VALUES
             (1,  'CORE-SRV-01', '10.10.1.10', '00:1A:2B:3C:4D:01', 'Dell PowerEdge R750',    'server', 1, 28, 38, 1, 'online',  0, 4,   0, 0),
             (2,  'SW-A1-CORE',  '10.10.1.1',  '00:1A:2B:3C:4D:02', 'Cisco Catalyst 9300',    'switch', 1, 56, 48, 1, 'online',  0, 3,   0, 0),
             (3,  'SW-A2-DIST',  '10.10.2.1',  '00:1A:2B:3C:4D:03', 'Aruba 2930F-48G',        'switch', 2, 48, 48, 2, 'online',  0, 7,   0, 0),
             (4,  'AP-A2-01',    '10.10.2.11', '00:1A:2B:3C:4D:04', 'UniFi U6 Pro',           'wifi',   2, 24, 30, 2, 'online',  0, 12,  0, 0),
             (5,  'AP-A2-02',    '10.10.2.12', '00:1A:2B:3C:4D:05', 'UniFi U6 Pro',           'wifi',   2, 74, 66, 2, 'online',  0, 14,  0, 0),
             (6,  'SW-B1-LAB',   '10.20.1.1',  '00:1A:2B:3C:4D:06', 'Cisco Catalyst 2960X',   'switch', 3, 48, 50, 1, 'online',  0, 6,   0, 0),
             (7,  'AP-B1-01',    '10.20.1.11', '00:1A:2B:3C:4D:07', 'Aruba Instant On AP22',  'wifi',   3, 76, 28, 1, 'warning', 0, 142, 0, 1),
             (8,  'SW-B2-LAB',   '10.20.2.1',  '00:1A:2B:3C:4D:08', 'Cisco Catalyst 2960X',   'switch', 4, 48, 42, 2, 'online',  0, 8,   0, 0),
             (9,  'AP-B2-01',    '10.20.2.11', '00:1A:2B:3C:4D:09', 'Aruba Instant On AP22',  'wifi',   4, 22, 62, 2, 'online',  0, 11,  0, 0),
             (10, 'AP-C3-01',    '10.30.3.11', '00:1A:2B:3C:4D:10', 'UniFi U6 Long-Range',    'wifi',   5, 62, 45, 3, 'online',  0, 15,  0, 0)"
        );

        $pdo->exec("UPDATE devices SET status = 'online', fail_streak = 0, is_simulated_offline = 0, is_simulated_warning = 0, last_latency_ms = 8");
        $pdo->exec("UPDATE devices SET status = 'warning', is_simulated_warning = 1, last_latency_ms = 142 WHERE id = 7");

        $pdo->exec(
            "INSERT INTO tickets (id, device_id, ai_source, ai_analysis, assigned_to, reported_by, status, repair_note, created_at, resolved_at) VALUES
             (100, 4, 'rule_based', '[Rule-Based AI] AP-A2-01 ไม่ตอบสนอง 3 ครั้งติดต่อกัน คาดว่าพอร์ต PoE ค้างหรือสายหลวม', 4, NULL, 'closed', 'รีเซ็ตพอร์ต PoE บน SW-A2-DIST และเปลี่ยนหัว RJ45 ใหม่\n[Auto Verify] Ping กลับมา Online ปกติ ปิดงานอัตโนมัติ', '2026-11-23 14:10:00', '2026-11-23 14:38:00'),
             (101, 7, 'rule_based', '[Rule-Based AI] AP-B1-01 มีค่า Latency สูงต่อเนื่อง (142 ms) ขณะที่ Switch ต้นทางปกติ คาดว่าช่องสัญญาณ Wi-Fi หนาแน่นหรือสาย LAN ช่วงปลายมีสัญญาณรบกวน', 3, NULL, 'in_progress', 'กำลังตรวจสอบสาย Patch Cord และช่องสัญญาณ 5GHz', '2026-11-24 18:45:00', NULL)"
        );
        $pdo->exec(
            "INSERT INTO alerts (type, title, detail, device_id, ticket_id, is_dismissed, created_at) VALUES
             ('warning', 'AP-B1-01 Latency สูง (142 ms)', 'อาคารปฏิบัติการ IT ชั้น 1 • สร้าง Ticket #101 แล้ว', 7, 101, 0, NOW())"
        );
        $pdo->exec("UPDATE user_ui_state SET active_page = 'dashboard', live_search_query = '', live_status_filter = 'all'");
        $pdo->exec("UPDATE system_settings SET setting_value = '1' WHERE setting_key = 'last_active_user_id'");

        $summary = executeMonitorCycle($pdo, $settings);
        jsonResponse(['ok' => true, 'data' => $summary]);
    }

    jsonResponse(['ok' => false, 'error' => 'Unknown action'], 400);
} catch (Throwable $e) {
    jsonResponse(['ok' => false, 'error' => $e->getMessage()], 500);
}
