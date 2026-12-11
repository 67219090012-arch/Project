<?php
/**
 * PHP Cron Job: Auto Monitoring, Error Detection (3x), AI Analysis, Auto Ticket, Alerts, Verify & Close
 * รันผ่าน CLI / Task Scheduler ทุก 1-5 นาที: php cron/auto_monitor.php
 */
declare(strict_types=1);

require_once __DIR__ . '/../api/bootstrap.php';
require_once __DIR__ . '/../api/ai_analyze.php';

$pdo = getDbConnection();
$settings = loadSettingsMap($pdo, false);

$failThreshold    = max(1, (int)($settings['fail_threshold'] ?? 3));
$warningLatencyMs = max(20, (int)($settings['warning_latency_ms'] ?? 100));

function pingHost(string $ip): array
{
    $isWin = stripos(PHP_OS_FAMILY, 'Windows') !== false;
    $cmd = $isWin
        ? sprintf('ping -n 1 -w 1000 %s', escapeshellarg($ip))
        : sprintf('ping -c 1 -W 1 %s', escapeshellarg($ip));

    $output = [];
    $exitCode = 1;
    exec($cmd, $output, $exitCode);
    $joined = implode("\n", $output);

    if ($exitCode !== 0) {
        return ['alive' => false, 'latency' => null];
    }

    if (preg_match('/time[=<]\s*([\d\.]+)\s*ms/i', $joined, $m)) {
        return ['alive' => true, 'latency' => (int)round((float)$m[1])];
    }

    return ['alive' => true, 'latency' => 1];
}

$devices = $pdo->query(
    "SELECT d.*, l.building_name, l.floor, l.room_name
     FROM devices d JOIN locations l ON d.location_id = l.id"
)->fetchAll();

$insertLog = $pdo->prepare("INSERT INTO ping_logs (device_id, status, latency_ms, checked_at) VALUES (?, ?, ?, NOW())");
$updateDev = $pdo->prepare("UPDATE devices SET status=?, fail_streak=?, last_latency_ms=?, last_checked_at=NOW() WHERE id=?");

foreach ($devices as $dev) {
    $devId = (int)$dev['id'];
    $failStreak = (int)$dev['fail_streak'];
    $isSimOff = ((int)($dev['is_simulated_offline'] ?? 0)) === 1;

    if ($isSimOff) {
        $res = ['alive' => false, 'latency' => null];
    } else {
        $res = pingHost((string)$dev['ip_address']);
    }

    if (!$res['alive']) {
        $failStreak++;
        $newStatus = ($failStreak >= $failThreshold) ? 'offline' : 'warning';
    } else {
        $failStreak = 0;
        $newStatus = ($res['latency'] >= $warningLatencyMs) ? 'warning' : 'online';
    }

    $insertLog->execute([$devId, $newStatus, $res['latency']]);
    $updateDev->execute([$newStatus, $failStreak, $res['latency'], $devId]);

    // Step 3 & 4: เมื่อ Offline ครบเกณฑ์ และยังไม่มี Ticket ที่เปิดค้างอยู่ -> วิเคราะห์ AI + สร้าง Ticket + แจ้งเตือน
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

            $tStmt = $pdo->prepare("INSERT INTO tickets (device_id, ai_source, ai_analysis, status) VALUES (?, ?, ?, 'open')");
            $tStmt->execute([$devId, $aiSource, $analysis]);
            $ticketId = (int)$pdo->lastInsertId();

            logTicketChange($pdo, $ticketId, null, null, 'open', 'สร้างใบงานอัตโนมัติจาก Cron Auto-Monitor');
            pushDbAlert(
                $pdo,
                'offline',
                "🔴 {$dev['device_name']} Offline (สร้าง Ticket #{$ticketId})",
                trim(($dev['building_name'] ?? '') . ' ' . ($dev['floor'] ?? '')) . " • {$analysis}",
                $devId,
                $ticketId
            );
        }
    }

    // Step 6: Verify & Close — ถ้าอุปกรณ์กลับมา Online และมี Ticket ที่ pending_verify -> ปิดงานอัตโนมัติ
    if ($newStatus === 'online') {
        $pStmt = $pdo->prepare("SELECT id, repair_note FROM tickets WHERE device_id = ? AND status = 'pending_verify'");
        $pStmt->execute([$devId]);
        foreach ($pStmt->fetchAll() as $pt) {
            $tid = (int)$pt['id'];
            $note = trim((string)($pt['repair_note'] ?? ''));
            $newNote = ($note !== '' ? $note . "\n" : '') . '[Auto Verify] Ping กลับมา Online ปกติ ปิดงานอัตโนมัติ';

            $closeStmt = $pdo->prepare("UPDATE tickets SET status='closed', resolved_at=NOW(), repair_note=? WHERE id=?");
            $closeStmt->execute([$newNote, $tid]);

            logTicketChange($pdo, $tid, null, 'pending_verify', 'closed', 'Auto Verify จาก Cron Auto-Monitor');
            pushDbAlert($pdo, 'online', "🟢 ปิดงาน Ticket #{$tid} อัตโนมัติ", "{$dev['device_name']} กลับมา Online แล้ว", $devId, $tid);
        }
    }
}

echo sprintf("[%s] Checked %d devices.\n", date('Y-m-d H:i:s'), count($devices));
