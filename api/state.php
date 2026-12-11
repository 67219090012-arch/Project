<?php
/**
 * Full System State Endpoint
 * GET /api/state.php[?user_id=1]
 * โหลดข้อมูลทั้งหมดของระบบพร้อมสถานะหน้าระบบล่าสุด (user_ui_state) ในคำขอเดียว
 */
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

try {
    $pdo = getDbConnection();
    $settings = loadSettingsMap($pdo, true);
    $actor = getActorUser($pdo);
    $currentUserId = $actor ? (int)$actor['id'] : 1;
    $currentRole = $actor ? (string)$actor['role'] : 'admin';

    $users = $pdo->query("SELECT id, username, fullname, role, line_user_id, is_active, created_at FROM users ORDER BY id ASC")->fetchAll();
    foreach ($users as &$u) {
        $u['id'] = (int)$u['id'];
        $u['is_active'] = (int)($u['is_active'] ?? 1);
    }
    unset($u);

    $locations = $pdo->query("SELECT id, building_name, floor, room_name, map_file, created_at FROM locations ORDER BY id ASC")->fetchAll();
    foreach ($locations as &$l) {
        $l['id'] = (int)$l['id'];
        $l['map_file'] = $l['map_file'] ?? '';
    }
    unset($l);

    $devRows = $pdo->query("SELECT * FROM devices ORDER BY id ASC")->fetchAll();
    $devices = array_map('castDeviceRow', $devRows);

    $ticketRows = $pdo->query("SELECT * FROM tickets ORDER BY id DESC")->fetchAll();
    $tickets = array_map('castTicketRow', $ticketRows);

    $pingRows = $pdo->query(
        "SELECT p.id, p.device_id, d.device_name, d.ip_address, p.status, p.latency_ms, p.checked_at
         FROM ping_logs p
         JOIN devices d ON p.device_id = d.id
         ORDER BY p.id DESC
         LIMIT 120"
    )->fetchAll();
    foreach ($pingRows as &$p) {
        $p['id'] = (int)$p['id'];
        $p['device_id'] = (int)$p['device_id'];
        $p['latency_ms'] = $p['latency_ms'] !== null ? (int)$p['latency_ms'] : null;
    }
    unset($p);

    $alertRows = $pdo->query(
        "SELECT * FROM alerts WHERE is_dismissed = 0 ORDER BY id DESC LIMIT 30"
    )->fetchAll();
    $alerts = array_map('castAlertRow', $alertRows);

    $uiStmt = $pdo->prepare("SELECT * FROM user_ui_state WHERE user_id = ? LIMIT 1");
    $uiStmt->execute([$currentUserId]);
    $uiState = $uiStmt->fetch();
    if (!$uiState) {
        $uiState = [
            'user_id'              => $currentUserId,
            'active_page'          => 'dashboard',
            'selected_building'    => $locations[0]['building_name'] ?? null,
            'selected_location_id' => $locations[0]['id'] ?? null,
            'live_search_query'    => '',
            'live_status_filter'   => 'all',
        ];
    } else {
        $uiState['user_id'] = (int)$uiState['user_id'];
        $uiState['selected_location_id'] = $uiState['selected_location_id'] !== null ? (int)$uiState['selected_location_id'] : null;
    }

    jsonResponse([
        'ok'   => true,
        'mode' => 'mysql',
        'data' => [
            'currentRole'   => $currentRole,
            'currentUserId' => $currentUserId,
            'ui_state'      => $uiState,
            'users'         => $users,
            'locations'     => $locations,
            'devices'       => $devices,
            'tickets'       => $tickets,
            'ping_logs'     => $pingRows,
            'alerts'        => $alerts,
            'settings'      => $settings,
        ],
    ]);
} catch (Throwable $e) {
    jsonResponse(['ok' => false, 'error' => $e->getMessage()], 500);
}
