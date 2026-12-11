<?php
require_once __DIR__ . '/bootstrap.php';

try {
    $pdo = getDbConnection();
    $limit = min(200, max(10, (int)($_GET['limit'] ?? 50)));
    $deviceId = isset($_GET['device_id']) ? (int)$_GET['device_id'] : 0;

    if ($deviceId > 0) {
        $stmt = $pdo->prepare(
            "SELECT p.*, d.device_name, d.ip_address
             FROM ping_logs p JOIN devices d ON p.device_id = d.id
             WHERE p.device_id = ?
             ORDER BY p.checked_at DESC LIMIT ?"
        );
        $stmt->bindValue(1, $deviceId, PDO::PARAM_INT);
        $stmt->bindValue(2, $limit, PDO::PARAM_INT);
        $stmt->execute();
        $rows = $stmt->fetchAll();
    } else {
        $stmt = $pdo->prepare(
            "SELECT p.*, d.device_name, d.ip_address
             FROM ping_logs p JOIN devices d ON p.device_id = d.id
             ORDER BY p.checked_at DESC LIMIT ?"
        );
        $stmt->bindValue(1, $limit, PDO::PARAM_INT);
        $stmt->execute();
        $rows = $stmt->fetchAll();
    }

    jsonResponse(['ok' => true, 'data' => $rows]);
} catch (Throwable $e) {
    jsonResponse(['ok' => false, 'error' => $e->getMessage()], 500);
}
