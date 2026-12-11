<?php
/**
 * Alerts API
 * GET    /api/alerts.php        — ดึงรายการแจ้งเตือนที่ยังไม่ถูกลบ
 * DELETE /api/alerts.php?id=X   — ลบแจ้งเตือนทีละรายการ
 * DELETE /api/alerts.php?all=1  — ล้างแจ้งเตือนทั้งหมด
 */
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

try {
    $pdo = getDbConnection();
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    if ($method === 'GET') {
        $rows = $pdo->query("SELECT * FROM alerts WHERE is_dismissed = 0 ORDER BY id DESC LIMIT 30")->fetchAll();
        jsonResponse(['ok' => true, 'data' => array_map('castAlertRow', $rows)]);
    }

    $input = getJsonInput();

    if ($method === 'POST') {
        $id = pushDbAlert(
            $pdo,
            (string)($input['type'] ?? 'info'),
            (string)($input['title'] ?? 'แจ้งเตือนระบบ'),
            (string)($input['detail'] ?? ''),
            !empty($input['device_id']) ? (int)$input['device_id'] : null,
            !empty($input['ticket_id']) ? (int)$input['ticket_id'] : null
        );
        jsonResponse(['ok' => true, 'id' => $id], 201);
    }

    if ($method === 'DELETE') {
        $clearAll = !empty($_GET['all']) || !empty($input['all']);
        if ($clearAll) {
            $pdo->exec("UPDATE alerts SET is_dismissed = 1 WHERE is_dismissed = 0");
            jsonResponse(['ok' => true, 'cleared' => 'all']);
        }

        $id = (int)($_GET['id'] ?? $input['id'] ?? 0);
        if ($id <= 0) {
            jsonResponse(['ok' => false, 'error' => 'id or all=1 required'], 400);
        }

        $stmt = $pdo->prepare("UPDATE alerts SET is_dismissed = 1 WHERE id = ?");
        $stmt->execute([$id]);
        jsonResponse(['ok' => true, 'id' => $id]);
    }

    jsonResponse(['ok' => false, 'error' => 'Method not allowed'], 405);
} catch (Throwable $e) {
    jsonResponse(['ok' => false, 'error' => $e->getMessage()], 500);
}
