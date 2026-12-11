<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

try {
    $pdo = getDbConnection();
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    if ($method === 'GET') {
        $rows = $pdo->query("SELECT id, username, fullname, role, line_user_id, is_active, created_at FROM users ORDER BY id ASC")->fetchAll();
        foreach ($rows as &$r) {
            $r['id'] = (int)$r['id'];
            $r['is_active'] = (int)($r['is_active'] ?? 1);
        }
        unset($r);
        jsonResponse(['ok' => true, 'data' => $rows]);
    }

    $input = getJsonInput();

    if ($method === 'POST') {
        $username = trim((string)($input['username'] ?? ''));
        $fullname = trim((string)($input['fullname'] ?? ''));
        if ($username === '' || $fullname === '') {
            jsonResponse(['ok' => false, 'error' => 'กรุณากรอก Username และชื่อ-นามสกุล'], 400);
        }
        $role = (string)($input['role'] ?? 'member');
        if (!in_array($role, ['admin', 'supervisor', 'technician', 'member'], true)) {
            $role = 'member';
        }
        $hash = password_hash((string)($input['password'] ?? '123456'), PASSWORD_BCRYPT);
        $stmt = $pdo->prepare("INSERT INTO users (username, password, fullname, role, line_user_id) VALUES (?, ?, ?, ?, ?)");
        $stmt->execute([
            $username,
            $hash,
            $fullname,
            $role,
            trim((string)($input['line_user_id'] ?? '')) ?: null,
        ]);
        $newId = (int)$pdo->lastInsertId();

        // สร้างค่าเริ่มต้นสำหรับจดจำหน้าระบบของผู้ใช้ใหม่
        $uiStmt = $pdo->prepare("INSERT IGNORE INTO user_ui_state (user_id, active_page) VALUES (?, 'dashboard')");
        $uiStmt->execute([$newId]);

        jsonResponse(['ok' => true, 'id' => $newId], 201);
    }

    if ($method === 'PUT') {
        $id = (int)($input['id'] ?? 0);
        if ($id <= 0) {
            jsonResponse(['ok' => false, 'error' => 'id required'], 400);
        }
        $stmt = $pdo->prepare("UPDATE users SET fullname=?, role=?, line_user_id=? WHERE id=?");
        $stmt->execute([
            $input['fullname'],
            $input['role'],
            $input['line_user_id'] ?? null,
            $id,
        ]);
        jsonResponse(['ok' => true]);
    }

    if ($method === 'DELETE') {
        $id = (int)($_GET['id'] ?? $input['id'] ?? 0);
        if ($id <= 1) {
            jsonResponse(['ok' => false, 'error' => 'ไม่สามารถลบผู้ดูแลระบบหลักได้'], 400);
        }
        $stmt = $pdo->prepare("DELETE FROM users WHERE id = ?");
        $stmt->execute([$id]);
        jsonResponse(['ok' => true]);
    }

    jsonResponse(['ok' => false, 'error' => 'Method not allowed'], 405);
} catch (Throwable $e) {
    jsonResponse(['ok' => false, 'error' => $e->getMessage()], 500);
}
