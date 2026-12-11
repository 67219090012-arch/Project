<?php
/**
 * Tickets API (CRUD + RBAC สำหรับใบงาน Server + Ticket Audit Logs)
 */
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

try {
    $pdo = getDbConnection();
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    if ($method === 'GET') {
        $sql = "SELECT t.*, d.device_name, d.ip_address, d.type AS device_type, d.status AS device_status,
                       l.building_name, l.floor, l.room_name,
                       u.fullname AS assigned_name, r.fullname AS reporter_name
                FROM tickets t
                JOIN devices d ON t.device_id = d.id
                JOIN locations l ON d.location_id = l.id
                LEFT JOIN users u ON t.assigned_to = u.id
                LEFT JOIN users r ON t.reported_by = r.id
                ORDER BY t.id DESC";
        $rows = array_map('castTicketRow', $pdo->query($sql)->fetchAll());

        if (!empty($_GET['include_logs'])) {
            $logStmt = $pdo->query(
                "SELECT tl.*, u.fullname AS actor_name
                 FROM ticket_logs tl
                 LEFT JOIN users u ON tl.actor_id = u.id
                 ORDER BY tl.id ASC"
            );
            $logsByTicket = [];
            foreach ($logStmt->fetchAll() as $lg) {
                $tid = (int)$lg['ticket_id'];
                $logsByTicket[$tid][] = $lg;
            }
            foreach ($rows as &$r) {
                $r['logs'] = $logsByTicket[$r['id']] ?? [];
            }
            unset($r);
        }

        jsonResponse(['ok' => true, 'data' => $rows]);
    }

    $input = getJsonInput();
    $actor = getActorUser($pdo, $input);
    $actorId = $actor ? (int)$actor['id'] : null;
    $actorRole = $actor ? (string)$actor['role'] : 'member';

    if ($method === 'POST') {
        $deviceId = (int)($input['device_id'] ?? 0);
        if ($deviceId <= 0) {
            jsonResponse(['ok' => false, 'error' => 'device_id is required'], 400);
        }

        $devStmt = $pdo->prepare("SELECT id, device_name FROM devices WHERE id = ? LIMIT 1");
        $devStmt->execute([$deviceId]);
        $dev = $devStmt->fetch();
        if (!$dev) {
            jsonResponse(['ok' => false, 'error' => 'ไม่พบอุปกรณ์ที่ระบุ'], 404);
        }

        $aiSource = (string)($input['ai_source'] ?? 'user_report');
        if (!in_array($aiSource, ['gpt', 'rule_based', 'user_report'], true)) {
            $aiSource = 'user_report';
        }
        $aiAnalysis = (string)($input['ai_analysis'] ?? '');
        $assignedTo = !empty($input['assigned_to']) ? (int)$input['assigned_to'] : null;
        $reportedBy = !empty($input['reported_by']) ? (int)$input['reported_by'] : $actorId;
        $status = (string)($input['status'] ?? 'open');
        $repairNote = (string)($input['repair_note'] ?? '');

        $stmt = $pdo->prepare(
            "INSERT INTO tickets (device_id, ai_source, ai_analysis, assigned_to, reported_by, status, repair_note, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, NOW())"
        );
        $stmt->execute([$deviceId, $aiSource, $aiAnalysis, $assignedTo, $reportedBy, $status, $repairNote]);
        $ticketId = (int)$pdo->lastInsertId();

        logTicketChange($pdo, $ticketId, $actorId, null, $status, $aiAnalysis ?: 'สร้างใบงานแจ้งซ่อมใหม่');
        pushDbAlert($pdo, 'warning', "📝 แจ้งซ่อมใหม่ #{$ticketId} • {$dev['device_name']}", $aiAnalysis ?: 'ผู้ใช้งานแจ้งซ่อมผ่านหน้าเว็บ', $deviceId, $ticketId);

        jsonResponse(['ok' => true, 'id' => $ticketId], 201);
    }

    if ($method === 'PUT') {
        $id = (int)($input['id'] ?? 0);
        if ($id <= 0) {
            jsonResponse(['ok' => false, 'error' => 'id required'], 400);
        }

        $tStmt = $pdo->prepare(
            "SELECT t.*, d.type AS device_type, d.device_name
             FROM tickets t
             JOIN devices d ON t.device_id = d.id
             WHERE t.id = ? LIMIT 1"
        );
        $tStmt->execute([$id]);
        $existing = $tStmt->fetch();
        if (!$existing) {
            jsonResponse(['ok' => false, 'error' => 'ไม่พบใบงานซ่อม'], 404);
        }

        $isServer = ($existing['device_type'] === 'server');
        $canAssign = in_array($actorRole, ['admin', 'supervisor'], true);
        $canRepair = in_array($actorRole, ['admin', 'supervisor', 'technician'], true);
        $canHandle = $isServer ? $canAssign : $canRepair;

        if (!$canHandle) {
            jsonResponse([
                'ok'    => false,
                'error' => $isServer
                    ? 'ใบงานของ Server ให้เฉพาะ Admin และหัวหน้าช่าง (Supervisor) เท่านั้น'
                    : 'ไม่มีสิทธิ์ดำเนินการใบงานนี้',
            ], 403);
        }

        $allowedStatus = ['open', 'assigned', 'in_progress', 'pending_verify', 'closed'];
        $newStatus = (string)($input['status'] ?? $existing['status']);
        if (!in_array($newStatus, $allowedStatus, true)) {
            jsonResponse(['ok' => false, 'error' => 'สถานะใบงานไม่ถูกต้อง'], 400);
        }

        $assignedTo = array_key_exists('assigned_to', $input)
            ? (!empty($input['assigned_to']) ? (int)$input['assigned_to'] : null)
            : ($existing['assigned_to'] !== null ? (int)$existing['assigned_to'] : null);

        $repairNote = array_key_exists('repair_note', $input)
            ? (string)($input['repair_note'] ?? '')
            : (string)($existing['repair_note'] ?? '');

        $resolvedAt = ($newStatus === 'closed')
            ? ($existing['resolved_at'] ?: date('Y-m-d H:i:s'))
            : null;

        $uStmt = $pdo->prepare(
            "UPDATE tickets SET assigned_to = ?, status = ?, repair_note = ?, resolved_at = ? WHERE id = ?"
        );
        $uStmt->execute([$assignedTo, $newStatus, $repairNote, $resolvedAt, $id]);

        if ($newStatus === 'closed') {
            $devReset = $pdo->prepare(
                "UPDATE devices SET is_simulated_offline = 0, is_simulated_warning = 0, fail_streak = 0 WHERE id = ?"
            );
            $devReset->execute([(int)$existing['device_id']]);
        }

        $logNote = (string)($input['log_note'] ?? $repairNote);
        if ($existing['status'] !== $newStatus || !empty($input['log_note'])) {
            logTicketChange($pdo, $id, $actorId, (string)$existing['status'], $newStatus, $logNote ?: null);
        }

        jsonResponse(['ok' => true, 'id' => $id, 'status' => $newStatus]);
    }

    jsonResponse(['ok' => false, 'error' => 'Method not allowed'], 405);
} catch (Throwable $e) {
    jsonResponse(['ok' => false, 'error' => $e->getMessage()], 500);
}
