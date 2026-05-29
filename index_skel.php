<?php

$dir = __DIR__;
$outputFile = $dir . '/index.json';

$skelFiles = [];
$iterator = new RecursiveIteratorIterator(
    new RecursiveDirectoryIterator($dir, RecursiveDirectoryIterator::SKIP_DOTS)
);
foreach ($iterator as $file) {
    if ($file->isFile() && strtolower($file->getExtension()) === 'skel') {
        $skelFiles[] = $file->getPathname();
    }
}

if (empty($skelFiles)) {
    echo "No .skel files found.\n";
    exit(0);
}

$index = [];

foreach ($skelFiles as $path) {
    $fp = fopen($path, 'rb');
    if (!$fp) {
        echo "Warning: cannot open $path\n";
        continue;
    }

    $marker = ord(fread($fp, 1));
    $hash = fread($fp, $marker - 1);
    $verLen = ord(fread($fp, 1));
    $version = fread($fp, $verLen - 1);
    fclose($fp);

    $skelPath = str_replace('\\', '/', substr($path, strlen($dir) + 1));
    $atlasPath = preg_replace('/\.skel$/', '.atlas', $skelPath);
    $name = pathinfo($path, PATHINFO_FILENAME);

    $images = [];
    $atlasFullPath = preg_replace('/\.skel$/', '.atlas', $path);
    if (file_exists($atlasFullPath)) {
        $lines = file($atlasFullPath, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
        foreach ($lines as $line) {
            if (preg_match('/\.png$/i', $line)) {
                $images[] = trim($line);
            }
        }
    }

    $hasEff = false;
    foreach ($images as $img) {
        if (preg_match('/_eff\.png$/i', $img)) {
            $hasEff = true;
            break;
        }
    }
    if ($hasEff) {
        continue;
    }

    $index[] = [
        'name'    => $name,
        'version' => $version,
        'hash'    => $hash,
        'skel'    => $skelPath,
        'atlas'   => $atlasPath,
        'images'  => $images,
    ];
}

$json = json_encode($index, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
file_put_contents($outputFile, $json);

echo "Indexed " . count($index) . " skel files -> index.json\n";
