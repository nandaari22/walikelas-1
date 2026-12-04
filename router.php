<?php

declare(strict_types=1);

/**
 * Router terpadu untuk PHP 8.1+ built-in server:
 *   php -S 0.0.0.0:8000 router.php
 */

$uriPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';

if (
    preg_match('#^/(\.env|config\.php|database\.php|router\.php|ruangkelas\.sql|server\.ts|package\.json|package-lock\.json|tsconfig\.json|vite\.config\.ts|metadata\.json|php(/|$)|data(/|$)|server(/|$)|node_modules(/|$))#i', $uriPath) === 1
) {
    http_response_code(403);
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Forbidden';
    exit;
}

if ($uriPath === '/api' || str_starts_with($uriPath, '/api/')) {
    require __DIR__ . '/api/index.php';
    return true;
}

if (preg_match('#^/(?:src/)?assets/(.+)$#', $uriPath, $assetMatch) === 1) {
    $relAsset = '/assets/' . $assetMatch[1];
    $assetFile = realpath(__DIR__ . $relAsset);
    $assetRoot = realpath(__DIR__ . '/assets');
    if ($assetFile !== false && $assetRoot !== false && str_starts_with($assetFile, $assetRoot) && is_file($assetFile)) {
        $ext = strtolower(pathinfo($assetFile, PATHINFO_EXTENSION));
        $mimes = [
            'js' => 'application/javascript; charset=utf-8',
            'css' => 'text/css; charset=utf-8',
            'svg' => 'image/svg+xml',
            'png' => 'image/png',
            'jpg' => 'image/jpeg',
            'jpeg' => 'image/jpeg',
            'webp' => 'image/webp',
            'gif' => 'image/gif',
            'ico' => 'image/x-icon',
            'woff2' => 'font/woff2',
        ];
        header('Content-Type: ' . ($mimes[$ext] ?? 'application/octet-stream'));
        readfile($assetFile);
        return true;
    }
}

$target = realpath(__DIR__ . $uriPath);
$root = realpath(__DIR__);
if (
    $target !== false &&
    $root !== false &&
    str_starts_with($target, $root) &&
    is_file($target) &&
    $uriPath !== '/' &&
    $uriPath !== '/index.html'
) {
    return false;
}

require __DIR__ . '/index.php';
return true;
