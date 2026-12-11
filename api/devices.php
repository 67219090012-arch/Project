<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

try {
    $pdo = getDbConnection();
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    if ($method === 'GET') {
        $sql = "SELECT d.*, l.building_name, l.floor, l.room_name, l.map_file
                FROM devices d
                JOIN locations l ON d.location_id = l.id
                ORDER BY d.id ASC";
        $rows = array_map('castDeviceRow', $pdo->query($sql)->fetchAll());
        jsonResponse(['ok' => true, 'data' => $rows]);
    }

    $input = getJsonInput();

    if ($method === 'POST') {
        $name = trim((string)($input['device_name'] ?? ''));
        $ip = trim((string)($input['ip_address'] ?? ''));
        if ($name === '' || $ip === '') {
            jsonResponse(['ok' => false, 'error' => 'กรุณากรอกชื่ออุปกรณ์และ IP Address'], 400);
        }

        $type = (string)($input['type'] ?? 'switch');
        if (!in_array($type, ['switch', 'wifi', 'server'], true)) {
            $type = 'switch';
        }

        $stmt = $pdo->prepare(
            "INSERT INTO devices (device_name, ip_address, mac_address, model_name, type, location_id, pos_x, pos_y, pos_z, status, fail_streak, last_latency_ms)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)"
        );
        $stmt->execute([
            $name,
            $ip,
            $input['mac_address'] ?? '',
            $input['model_name'] ?? 'Generic Network Device',
            $type,
            (int)($input['location_id'] ?? 1),
            (float)($input['pos_x'] ?? 50),
            (float)($input['pos_y'] ?? 50),
            (float)($input['pos_z'] ?? 1),
            $input['status'] ?? 'online',
            isset($input['last_latency_ms']) ? (int)$input['last_latency_ms'] : 8,
        ]);
        jsonResponse(['ok' => true, 'id' => (int)$pdo->lastInsertId()], 201);
    }

    if ($method === 'PUT') {
        $id = (int)($input['id'] ?? 0);
        if ($id <= 0) {
            jsonResponse(['ok' => false, 'error' => 'id required'], 400);
        }
        $stmt = $pdo->prepare(
            "UPDATE devices
             SET device_name=?, ip_address=?, mac_address=?, model_name=?, type=?, location_id=?, pos_x=?, pos_y=?, pos_z=?, status=?
             WHERE id=?"
        );
        $stmt->execute([
            $input['device_name'],
            $input['ip_address'],
            $input['mac_address'] ?? null,
            $input['model_name'] ?? null,
            $input['type'] ?? 'switch',
            (int)$input['location_id'],
            (float)$input['pos_x'],
            (float)$input['pos_y'],
            (float)($input['pos_z'] ?? 1),
            $input['status'] ?? 'online',
            $id,
        ]);
        jsonResponse(['ok' => true]);
    }

    if ($method === 'DELETE') {
        $id = (int)($_GET['id'] ?? $input['id'] ?? 0);
        if ($id <= 0) {
            jsonResponse(['ok' => false, 'error' => 'id required'], 400);
        }
        $stmt = $pdo->prepare("DELETE FROM devices WHERE id = ?");
        $stmt->execute([$id]);
        jsonResponse(['ok' => true]);
    }

    jsonResponse(['ok' => false, 'error' => 'Method not allowed'], 405);
} catch (Throwable $e) {
    jsonResponse(['ok' => false, 'error' => $e->getMessage()], 500);
}
