<?php
declare(strict_types=1);

/**
 * AI Analysis Helper:
 * 1) หากตั้งค่า OpenAI API Key ไว้ จะเรียก GPT วิเคราะห์สาเหตุจากอุปกรณ์ที่ดับ + อุปกรณ์ข้างเคียง
 * 2) หากยังไม่มี Key หรือเรียกไม่สำเร็จ จะสลับใช้ Rule-based Analysis อัตโนมัติ
 */
function analyzeOutageWithAI(PDO $pdo, array $device, array $neighbors): array
{
    $stmt = $pdo->query("SELECT setting_key, setting_value FROM system_settings WHERE setting_key IN ('openai_api_key', 'openai_model', 'ai_mode')");
    $settings = [];
    foreach ($stmt->fetchAll() as $row) {
        $settings[$row['setting_key']] = $row['setting_value'];
    }

    $apiKey = trim((string)($settings['openai_api_key'] ?? ''));
    $model  = trim((string)($settings['openai_model'] ?? 'gpt-4o-mini'));

    $offlineNeighbors = array_values(array_filter($neighbors, fn($n) => ($n['status'] ?? '') === 'offline'));

    if ($apiKey !== '') {
        $prompt = buildAnalysisPrompt($device, $offlineNeighbors);
        $gptResult = callOpenAiChat($apiKey, $model, $prompt);
        if ($gptResult !== null) {
            return [
                'source'   => 'gpt',
                'model'    => $model,
                'analysis' => $gptResult,
            ];
        }
    }

    return [
        'source'   => 'rule_based',
        'model'    => 'NOC-RuleEngine-v1',
        'analysis' => runRuleBasedAnalysis($device, $offlineNeighbors),
    ];
}

function buildAnalysisPrompt(array $device, array $offlineNeighbors): string
{
    $neighborList = empty($offlineNeighbors)
        ? 'ไม่มีอุปกรณ์ข้างเคียงดับพร้อมกัน'
        : implode(', ', array_map(fn($n) => "{$n['device_name']} ({$n['type']}, {$n['ip_address']})", $offlineNeighbors));

    return "คุณคือวิศวกรเครือข่าย NOC วิเคราะห์เหตุขัดข้องสั้นๆ ภาษาไทย (2-3 ประโยค):\n"
        . "- อุปกรณ์หลักที่ดับ: {$device['device_name']} (ชนิด: {$device['type']}, IP: {$device['ip_address']})\n"
        . "- สถานที่: {$device['building_name']} {$device['floor']} {$device['room_name']}\n"
        . "- อุปกรณ์ข้างเคียงที่ดับพร้อมกัน: {$neighborList}\n"
        . "ระบุสาเหตุที่เป็นไปได้มากที่สุด และจุดที่ควรตรวจสอบทันที";
}

function callOpenAiChat(string $apiKey, string $model, string $prompt): ?string
{
    if (!function_exists('curl_init')) {
        return null;
    }

    $ch = curl_init('https://api.openai.com/v1/chat/completions');
    $body = json_encode([
        'model' => $model ?: 'gpt-4o-mini',
        'messages' => [
            ['role' => 'system', 'content' => 'You are a concise Thai NOC network troubleshooting assistant.'],
            ['role' => 'user', 'content' => $prompt],
        ],
        'temperature' => 0.3,
        'max_tokens' => 250,
    ]);

    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST           => true,
        CURLOPT_TIMEOUT        => 12,
        CURLOPT_HTTPHEADER     => [
            'Content-Type: application/json',
            'Authorization: Bearer ' . $apiKey,
        ],
        CURLOPT_POSTFIELDS     => $body,
    ]);

    $response = curl_exec($ch);
    $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($response === false || $httpCode < 200 || $httpCode >= 300) {
        return null;
    }

    $data = json_decode($response, true);
    return $data['choices'][0]['message']['content'] ?? null;
}

function runRuleBasedAnalysis(array $device, array $offlineNeighbors): string
{
    $count = count($offlineNeighbors);
    $place = trim(($device['building_name'] ?? '') . ' ' . ($device['floor'] ?? '') . ' ' . ($device['room_name'] ?? ''));

    if ($device['type'] === 'switch' && $count > 0) {
        return "[Rule-Based AI] {$device['device_name']} ({$place}) ดับพร้อมกับอุปกรณ์ข้างเคียง {$count} ตัว คาดว่าเกิดจากไฟดับเฉพาะจุด, เบรกเกอร์ทริป หรือสาย Uplink/Fiber ขาด แนะนำให้ตรวจสอบตู้ Rack และระบบไฟสำรอง (UPS) ที่ {$place} เป็นอันดับแรก";
    }

    if ($device['type'] === 'wifi' && $count === 0) {
        return "[Rule-Based AI] {$device['device_name']} ดับเพียงตัวเดียวขณะที่ Switch ต้นทางยังปกติ คาดว่าสาย LAN/PoE หลวม หรือตัว Access Point ขัดข้อง แนะนำให้เช็คพอร์ต PoE บน Switch ที่ {$place}";
    }

    if ($device['type'] === 'server') {
        return "[Rule-Based AI] เซิร์ฟเวอร์ {$device['device_name']} ({$device['ip_address']}) ไม่ตอบสนอง ติดต่อกันเกินเกณฑ์ ควรตรวจสอบสถานะ OS/Service, สาย LAN และแหล่งจ่ายไฟใน {$place} ทันที";
    }

    return "[Rule-Based AI] พบ {$device['device_name']} ({$device['ip_address']}) สถานะ Offline ที่ {$place} แนะนำให้ตรวจสอบการเชื่อมต่อสายสัญญาณและปลั๊กไฟบริเวณจุดติดตั้ง";
}

// Direct API call support: POST /api/ai_analyze.php
if (basename(__FILE__) === basename($_SERVER['SCRIPT_FILENAME'] ?? '')) {
    require_once __DIR__ . '/bootstrap.php';
    try {
        $pdo = getDbConnection();
        $input = getJsonInput();
        $deviceId = (int)($input['device_id'] ?? 0);
        if ($deviceId <= 0) {
            jsonResponse(['ok' => false, 'error' => 'device_id is required'], 400);
        }

        $stmt = $pdo->prepare("SELECT d.*, l.building_name, l.floor, l.room_name FROM devices d JOIN locations l ON d.location_id = l.id WHERE d.id = ?");
        $stmt->execute([$deviceId]);
        $device = $stmt->fetch();
        if (!$device) {
            jsonResponse(['ok' => false, 'error' => 'Device not found'], 404);
        }

        $nStmt = $pdo->prepare("SELECT * FROM devices WHERE location_id = ? AND id != ?");
        $nStmt->execute([$device['location_id'], $deviceId]);
        $neighbors = $nStmt->fetchAll();

        $result = analyzeOutageWithAI($pdo, $device, $neighbors);
        jsonResponse(['ok' => true, 'data' => $result]);
    } catch (Throwable $e) {
        jsonResponse(['ok' => false, 'error' => $e->getMessage()], 500);
    }
}
