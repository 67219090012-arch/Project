<?php
/**
 * Database Configuration (PDO MySQL)
 * รองรับ XAMPP / Laragon ค่าเริ่มต้น (root / ไม่มีรหัสผ่าน) และ Environment Variables
 */
declare(strict_types=1);

date_default_timezone_set('Asia/Bangkok');

define('DB_HOST', getenv('NOC_DB_HOST') ?: '127.0.0.1');
define('DB_PORT', getenv('NOC_DB_PORT') ?: '3306');
define('DB_NAME', getenv('NOC_DB_NAME') ?: 'noc_monitoring');
define('DB_USER', getenv('NOC_DB_USER') ?: 'root');
define('DB_PASS', getenv('NOC_DB_PASS') !== false ? (string)getenv('NOC_DB_PASS') : '');
define('DB_CHARSET', 'utf8mb4');

function getDbConnection(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    $dsn = sprintf(
        'mysql:host=%s;port=%s;dbname=%s;charset=%s',
        DB_HOST,
        DB_PORT,
        DB_NAME,
        DB_CHARSET
    );
    $options = [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false,
    ];

    $pdo = new PDO($dsn, DB_USER, DB_PASS, $options);
    return $pdo;
}
