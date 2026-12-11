<?php
/**
 * Floor Map Image Upload API
 * POST /api/upload_map.php
 * รองรับทั้ง multipart/form-data (location_id + map) และ JSON base64 (location_id + map_data)
 */
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

try {
    $pdo = getDbConnection();
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
        jsonResponse(['ok' => false, 'error' => 'Method not allowed'], 405);
    }

    $actor = getActorUser($pdo);
    if (!$actor || $actor['role'] !== 'admin') {
        jsonResponse(['ok' => false, 'error' => 'เฉพาะ Admin เท่านั้นที่อัปโหลดรูปผังชั้นได้'], 403);
    }

    $locationId = (int)($_POST['location_id'] ?? 0);
    $mapValue = null;

    if (!empty($_FILES['map']) && ($_FILES['map']['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_OK) {
        $tmpName = $_FILES['map']['tmp_name'];
        $origName = (string)($_FILES['map']['name'] ?? 'floor.png');
        $ext = strtolower(pathinfo($origName, PATHINFO_EXTENSION));
        $allowedExt = ['png', 'jpg', 'jpeg', 'webp', 'gif'];
        if (!in_array($ext, $allowedExt, true)) {
            jsonResponse(['ok' => false, 'error' => 'รองรับเฉพาะไฟล์รูปภาพ PNG, JPG, WEBP, GIF'], 400);
        }

        $uploadDir = dirname(__DIR__) . DIRECTORY_SEPARATOR . 'uploads' . DIRECTORY_SEPARATOR . 'maps';
        if (!is_dir($uploadDir)) {
            @mkdir($uploadDir, 0775, true);
        }

        $fileName = sprintf('loc_%d_%d.%s', $locationId, time(), $ext);
        $destPath = $uploadDir . DIRECTORY_SEPARATOR . $fileName;

        if (is_dir($uploadDir) && is_writable($uploadDir) && @move_uploaded_file($tmpName, $destPath)) {
            $mapValue = 'uploads/maps/' . $fileName;
        } else {
            $mime = mime_content_type($tmpName) ?: 'image/png';
            $raw = file_get_contents($tmpName);
            $mapValue = 'data:' . $mime . ';base64,' . base64_encode($raw ?: '');
        }
    } else {
        $input = getJsonInput();
        $locationId = (int)($input['location_id'] ?? $locationId);
        $dataUrl = (string)($input['map_data'] ?? '');
        if ($dataUrl !== '' && preg_match('/^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i', $dataUrl, $m)) {
            $ext = strtolower($m[1]) === 'jpeg' ? 'jpg' : strtolower($m[1]);
            $binary = base64_decode($m[2], true);
            $uploadDir = dirname(__DIR__) . DIRECTORY_SEPARATOR . 'uploads' . DIRECTORY_SEPARATOR . 'maps';
            if (!is_dir($uploadDir)) {
                @mkdir($uploadDir, 0775, true);
            }
            $fileName = sprintf('loc_%d_%d.%s', $locationId, time(), $ext);
            $destPath = $uploadDir . DIRECTORY_SEPARATOR . $fileName;

            if ($binary !== false && is_dir($uploadDir) && is_writable($uploadDir) && @file_put_contents($destPath, $binary) !== false) {
                $mapValue = 'uploads/maps/' . $fileName;
            } else {
                $mapValue = $dataUrl;
            }
        }
    }

    if ($locationId <= 0 || !$mapValue) {
        jsonResponse(['ok' => false, 'error' => 'location_id และไฟล์รูปผังชั้นจำเป็นต้องระบุ'], 400);
    }

    $stmt = $pdo->prepare("UPDATE locations SET map_file = ? WHERE id = ?");
    $stmt->execute([$mapValue, $locationId]);

    jsonResponse(['ok' => true, 'map_file' => $mapValue]);
} catch (Throwable $e) {
    jsonResponse(['ok' => false, 'error' => $e->getMessage()], 500);
}
