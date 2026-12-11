<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

try {
    $pdo = getDbConnection();
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    if ($method === 'GET') {
        $rows = $pdo->query("SELECT * FROM locations ORDER BY id ASC")->fetchAll();
        foreach ($rows as &$r) {
            $r['id'] = (int)$r['id'];
            $r['map_file'] = $r['map_file'] ?? '';
        }
        unset($r);
        jsonResponse(['ok' => true, 'data' => $rows]);
    }

    $input = getJsonInput();

    if ($method === 'POST') {
        $building = trim((string)($input['building_name'] ?? ''));
        $floor = trim((string)($input['floor'] ?? ''));
        if ($building === '' || $floor === '') {
            jsonResponse(['ok' => false, 'error' => 'กรุณากรอกชื่ออาคารและชั้น'], 400);
        }
        $stmt = $pdo->prepare("INSERT INTO locations (building_name, floor, room_name, map_file) VALUES (?, ?, ?, ?)");
        $stmt->execute([
            $building,
            $floor,
            trim((string)($input['room_name'] ?? '-')) ?: '-',
            $input['map_file'] ?? null,
        ]);
        jsonResponse(['ok' => true, 'id' => (int)$pdo->lastInsertId()], 201);
    }

    if ($method === 'PUT') {
        $id = (int)($input['id'] ?? 0);
        if ($id <= 0) {
            jsonResponse(['ok' => false, 'error' => 'id required'], 400);
        }
        $stmt = $pdo->prepare("UPDATE locations SET building_name=?, floor=?, room_name=?, map_file=? WHERE id=?");
        $stmt->execute([
            $input['building_name'],
            $input['floor'],
            $input['room_name'] ?? '-',
            $input['map_file'] ?? null,
            $id,
        ]);
        jsonResponse(['ok' => true]);
    }

    if ($method === 'DELETE') {
        $id = (int)($_GET['id'] ?? $input['id'] ?? 0);
        if ($id <= 0) {
            jsonResponse(['ok' => false, 'error' => 'id required'], 400);
        }
        $stmt = $pdo->prepare("DELETE FROM locations WHERE id = ?");
        $stmt->execute([$id]);
        jsonResponse(['ok' => true]);
    }

    jsonResponse(['ok' => false, 'error' => 'Method not allowed'], 405);
} catch (Throwable $e) {
    jsonResponse(['ok' => false, 'error' => $e->getMessage()], 500);
}
