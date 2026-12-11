<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

try {
    $pdo = getDbConnection();
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    if ($method === 'GET') {
        jsonResponse(['ok' => true, 'data' => loadSettingsMap($pdo, true)]);
    }

    if ($method === 'POST' || $method === 'PUT') {
        $input = getJsonInput();
        $allowedKeys = [
            'openai_api_key',
            'openai_model',
            'ping_interval_sec',
            'fail_threshold',
            'warning_latency_ms',
            'ai_mode',
            'monitor_mode',
            'last_active_user_id',
        ];
        $stmt = $pdo->prepare(
            "INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?)
             ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)"
        );
        foreach ($input as $key => $val) {
            $k = (string)$key;
            if (!in_array($k, $allowedKeys, true)) {
                continue;
            }
            $sVal = (string)$val;
            if ($k === 'openai_api_key' && strpos($sVal, '********') === 0) {
                continue;
            }
            $stmt->execute([$k, $sVal]);
        }
        jsonResponse(['ok' => true, 'data' => loadSettingsMap($pdo, true)]);
    }

    jsonResponse(['ok' => false, 'error' => 'Method not allowed'], 405);
} catch (Throwable $e) {
    jsonResponse(['ok' => false, 'error' => $e->getMessage()], 500);
}
