$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$private = Join-Path $env:USERPROFILE '.thousandthchapter'
$key = Join-Path $private 'play-upload.jks'
$config = Join-Path $private 'google-services-play.json'
$stage = Join-Path $env:LOCALAPPDATA ('TTC-Play-' + [guid]::NewGuid().ToString('N'))
$out = Join-Path $private 'play-output'
function Run([string]$tool, [string[]]$arguments) {
    Write-Host "Running: $tool $($arguments -join ' ')"
    & $tool @arguments
    if ($LASTEXITCODE -ne 0) { throw "$tool failed ($LASTEXITCODE)" }
}
try {
    if ($env:JAVA_HOME) { $env:PATH = "$env:JAVA_HOME\bin;$env:PATH" }
    foreach ($tool in @('java.exe','jarsigner.exe','keytool.exe','npm.cmd','npx.cmd','py.exe')) {
        Get-Command $tool -ErrorAction Stop | Out-Null
    }
    if (!(Test-Path $key)) { throw 'Run Create-Play-Upload-Key.bat first.' }
    if (!(Test-Path $config)) { throw "Place the new Firebase Android configuration at $config" }
    if (!$env:ANDROID_HOME -and !$env:ANDROID_SDK_ROOT) {
        $env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
    }
    $sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { $env:ANDROID_SDK_ROOT }
    if (!(Test-Path (Join-Path $sdk 'platforms\android-36\android.jar'))) {
        throw 'Install Android SDK Platform 36 in Android Studio SDK Manager.'
    }
    New-Item -ItemType Directory -Path $stage,$out -Force | Out-Null
    $version = (Get-Content (Join-Path $repo 'package.json') -Raw | ConvertFrom-Json).version
    $parts = $version.Split('.')
    $code = ([int]$parts[0]*10000 + [int]$parts[1]*100 + [int]$parts[2])*10 + 1
    $target = Join-Path $out "The-Thousandth-Chapter-$version-$code.aab"
    if (Test-Path $target) { throw "Bundle exists: $target. Archive before rebuilding; never reuse an uploaded version code." }
    foreach ($name in @('package.json','capacitor.config.json','index.html','app.js','style.css','sw.js','manifest.json','icon-192.png','icon-512.png','test-config.js','update-policy.json','v122-intelligence.js','v122-intelligence.css','scripts','native')) {
        Copy-Item (Join-Path $repo $name) $stage -Recurse
    }
    New-Item -ItemType Directory -Path (Join-Path $stage 'functions-push') -Force | Out-Null
    Copy-Item (Join-Path $repo 'functions-push/push.js') (Join-Path $stage 'functions-push/push.js')
    if (Test-Path (Join-Path $repo 'package-lock.json')) { Copy-Item (Join-Path $repo 'package-lock.json') $stage }
    Push-Location $stage
    try {
        Run 'py.exe' @('-3','-m','pip','install','Pillow')
        Run 'py.exe' @('-3','scripts/configure-play-android.py','prepare',$config)
        if (Test-Path 'package-lock.json') { Run 'npm.cmd' @('ci') } else { Run 'npm.cmd' @('install') }
        Run 'npm.cmd' @('run','check')
        Run 'npm.cmd' @('run','build')
        Run 'npx.cmd' @('cap','add','android')
        Run 'py.exe' @('-3','scripts/configure-play-android.py','android',$config)
        Push-Location android
        try { Run '.\gradlew.bat' @(':app:bundleRelease','--no-daemon') } finally { Pop-Location }
        $unsigned = Join-Path $stage 'android\app\build\outputs\bundle\release\app-release.aab'
        if (!(Test-Path $unsigned)) { throw 'Gradle did not produce the release bundle.' }
        $signed = Join-Path $stage 'signed.aab'
        Write-Host 'Enter your upload-key password when jarsigner prompts.'
        Run 'jarsigner.exe' @('-keystore',$key,'-storetype','PKCS12','-signedjar',$signed,$unsigned,'ttc-upload')
        $verification = & jarsigner.exe -verify $signed
        if ($LASTEXITCODE -ne 0 -or ($verification -join ' ') -notmatch 'jar verified\.') { throw 'Bundle signature verification failed.' }
        $verification | Write-Host
        Run 'keytool.exe' @('-printcert','-jarfile',$signed)
        Copy-Item $signed $target
        Get-FileHash $target -Algorithm SHA256 | Format-List
        Write-Host "SUCCESS: $target"
    } finally { Pop-Location }
    exit 0
} catch {
    Write-Host "BUILD FAILED: $_" -ForegroundColor Red
    Write-Host "Build files retained for diagnostics: $stage"
    exit 1
}
