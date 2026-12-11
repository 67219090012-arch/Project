<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    header('Content-Type: application/json; charset=utf-8');
    header('Access-Control-Allow-Origin: *');
    header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, Authorization, X-User-Id');

    if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
        http_response_code(204);
        exit;
    }
}

require_once __DIR__ . '/../config/database.php';

function jsonResponse(array $payload, int $status = 200): void
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
    exit;
}

function getJsonInput(): array
{
    $raw = file_get_contents('php://input');
    if (!$raw) {
        return $_POST ?: [];
    }
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

function loadSettingsMap(PDO $pdo, bool $maskSecret = false): array
{
    $rows = $pdo->query("SELECT setting_key, setting_value FROM system_settings")->fetchAll();
    $map = [
        'openai_api_key'      => '',
        'openai_model'        => 'gpt-4o-mini',
        'ping_interval_sec'   => 15,
        'fail_threshold'      => 3,
        'warning_latency_ms'  => 100,
        'ai_mode'             => 'rule_fallback',
        'monitor_mode'        => 'simulated',
        'last_active_user_id' => 1,
    ];

    foreach ($rows as $r) {
        $k = (string)$r['setting_key'];
        $v = (string)($r['setting_value'] ?? '');
        if ($maskSecret && $k === 'openai_api_key' && $v !== '') {
            $map[$k] = str_repeat('*', 8) . substr($v, -4);
            $map['has_openai_key'] = true;
        } else {
            $map[$k] = $v;
        }
    }

    if ($maskSecret && !isset($map['has_openai_key'])) {
        $map['has_openai_key'] = false;
    }

    $map['ping_interval_sec']   = max(5, (int)$map['ping_interval_sec']);
    $map['fail_threshold']      = max(1, (int)$map['fail_threshold']);
    $map['warning_latency_ms']  = max(20, (int)$map['warning_latency_ms']);
    $map['last_active_user_id'] = max(1, (int)$map['last_active_user_id']);

    return $map;
}

function getActorUser(PDO $pdo, array $input = []): ?array
{
    $userId = 0;
    if (!empty($input['actor_id'])) {
        $userId = (int)$input['actor_id'];
    } elseif (!empty($_SERVER['HTTP_X_USER_ID'])) {
        $userId = (int)$_SERVER['HTTP_X_USER_ID'];
    } elseif (!empty($_GET['user_id'])) {
        $userId = (int)$_GET['user_id'];
    } else {
        $stmt = $pdo->prepare("SELECT setting_value FROM system_settings WHERE setting_key = 'last_active_user_id'");
        $stmt->execute();
        $val = $stmt->fetchColumn();
        $userId = $val ? (int)$val : 1;
    }

    $stmt = $pdo->prepare("SELECT id, username, fullname, role, line_user_id FROM users WHERE id = ? LIMIT 1");
    $stmt->execute([$userId]);
    $user = $stmt->fetch();
    if ($user) {
        $user['id'] = (int)$user['id'];
        return $user;
    }

    $fallback = $pdo->query("SELECT id, username, fullname, role, line_user_id FROM users ORDER BY id ASC LIMIT 1")->fetch();
    if ($fallback) {
        $fallback['id'] = (int)$fallback['id'];
        return $fallback;
    }
    return null;
}

function pushDbAlert(PDO $pdo, string $type, string $title, string $detail, ?int $deviceId = null, ?int $ticketId = null): int
{
    $allowedTypes = ['online', 'warning', 'offline', 'info'];
    if (!in_array($type, $allowedTypes, true)) {
        $type = 'info';
    }
    $stmt = $pdo->prepare(
        "INSERT INTO alerts (type, title, detail, device_id, ticket_id, is_dismissed, created_at)
         VALUES (?, ?, ?, ?, ?, 0, NOW())"
    );
    $stmt->execute([$type, $title, $detail, $deviceId, $ticketId]);
    return (int)$pdo->lastInsertId();
}

function logTicketChange(PDO $pdo, int $ticketId, ?int $actorId, ?string $oldStatus, string $newStatus, ?string $note = null): void
{
    $stmt = $pdo->prepare(
        "INSERT INTO ticket_logs (ticket_id, actor_id, old_status, new_status, note, created_at)
         VALUES (?, ?, ?, ?, ?, NOW())"
    );
    $stmt->execute([$ticketId, $actorId, $oldStatus, $newStatus, $note]);
}

function castDeviceRow(array $row): array
{
    $row['id']                   = (int)$row['id'];
    $row['location_id']          = (int)$row['location_id'];
    $row['pos_x']                = (float)$row['pos_x'];
    $row['pos_y']                = (float)$row['pos_y'];
    $row['pos_z']                = (float)$row['pos_z'];
    $row['fail_streak']          = (int)$row['fail_streak'];
    $row['last_latency_ms']      = $row['last_latency_ms'] !== null ? (int)$row['last_latency_ms'] : null;
    $row['is_simulated_offline'] = (int)($row['is_simulated_offline'] ?? 0);
    $row['is_simulated_warning'] = (int)($row['is_simulated_warning'] ?? 0);
    $row['_forcedOffline']       = $row['is_simulated_offline'] === 1;
    $row['_forcedWarning']       = $row['is_simulated_warning'] === 1;
    return $row;
}

function castTicketRow(array $row): array
{
    $row['id']          = (int)$row['id'];
    $row['device_id']   = (int)$row['device_id'];
    $row['assigned_to'] = $row['assigned_to'] !== null ? (int)$row['assigned_to'] : null;
    $row['reported_by'] = $row['reported_by'] !== null ? (int)$row['reported_by'] : null;
    return $row;
}

function castAlertRow(array $row): array
{
    $created = (string)($row['created_at'] ?? '');
    return [
        'id'         => (int)$row['id'],
        'type'       => (string)$row['type'],
        'title'      => (string)$row['title'],
        'detail'     => (string)($row['detail'] ?? ''),
        'device_id'  => $row['device_id'] !== null ? (int)$row['device_id'] : null,
        'ticket_id'  => $row['ticket_id'] !== null ? (int)$row['ticket_id'] : null,
        'time'       => strlen($created) >= 19 ? substr($created, 11, 8) : date('H:i:s'),
        'created_at' => $created,
    ];
}
