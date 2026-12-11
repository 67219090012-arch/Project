<?php
/**
 * User UI State Persistence API
 * จดจำหน้าระบบล่าสุด (active_page), บทบาท/ผู้ใช้ล่าสุด, ตึก/ชั้นบนแผนผัง และฟิลเตอร์ค้นหาลง MySQL
 */
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

try {
    $pdo = getDbConnection();
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    if ($method === 'GET') {
        $actor = getActorUser($pdo);
        $uid = $actor ? (int)$actor['id'] : 1;
        $stmt = $pdo->prepare("SELECT * FROM user_ui_state WHERE user_id = ? LIMIT 1");
        $stmt->execute([$uid]);
        $row = $stmt->fetch();
        jsonResponse(['ok' => true, 'data' => $row ?: null]);
    }

    if ($method === 'POST' || $method === 'PUT') {
        $input = getJsonInput();
        $userId = (int)($input['user_id'] ?? 0);
        if ($userId <= 0) {
            $actor = getActorUser($pdo, $input);
            $userId = $actor ? (int)$actor['id'] : 1;
        }

        // บันทึกผู้ใช้ล่าสุดไว้ใน system_settings เพื่อให้เปิดเว็บครั้งถัดไปจำบทบาทและหน้าเดิมได้ทันที
        if (!empty($input['remember_user'])) {
            $setStmt = $pdo->prepare(
                "INSERT INTO system_settings (setting_key, setting_value) VALUES ('last_active_user_id', ?)
                 ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)"
            );
            $setStmt->execute([(string)$userId]);
        }

        $activePage = (string)($input['active_page'] ?? 'dashboard');
        $allowedPages = ['dashboard', 'map', 'live', 'tickets', 'devices', 'locations', 'users', 'reports', 'settings'];
        if (!in_array($activePage, $allowedPages, true)) {
            $activePage = 'dashboard';
        }

        $selectedBuilding = isset($input['selected_building']) && $input['selected_building'] !== ''
            ? (string)$input['selected_building']
            : null;
        $selectedLocationId = !empty($input['selected_location_id'])
            ? (int)$input['selected_location_id']
            : null;
        $searchQuery = substr((string)($input['live_search_query'] ?? ''), 0, 120);
        $statusFilter = (string)($input['live_status_filter'] ?? 'all');
        if (!in_array($statusFilter, ['all', 'online', 'warning', 'offline'], true)) {
            $statusFilter = 'all';
        }

        // ตรวจสอบว่า selected_location_id ยังมีอยู่ใน locations จริง ป้องกัน FK error
        if ($selectedLocationId !== null) {
            $chk = $pdo->prepare("SELECT id FROM locations WHERE id = ? LIMIT 1");
            $chk->execute([$selectedLocationId]);
            if (!$chk->fetch()) {
                $selectedLocationId = null;
            }
        }

        $stmt = $pdo->prepare(
            "INSERT INTO user_ui_state (user_id, active_page, selected_building, selected_location_id, live_search_query, live_status_filter)
             VALUES (?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               active_page = VALUES(active_page),
               selected_building = VALUES(selected_building),
               selected_location_id = VALUES(selected_location_id),
               live_search_query = VALUES(live_search_query),
               live_status_filter = VALUES(live_status_filter)"
        );
        $stmt->execute([
            $userId,
            $activePage,
            $selectedBuilding,
            $selectedLocationId,
            $searchQuery,
            $statusFilter,
        ]);

        jsonResponse(['ok' => true]);
    }

    jsonResponse(['ok' => false, 'error' => 'Method not allowed'], 405);
} catch (Throwable $e) {
    jsonResponse(['ok' => false, 'error' => $e->getMessage()], 500);
}
