# Cai SyncDeck - dong bo OpenCode Desktop qua GitHub / USB
# Chay: chuot phai CAI-DAT.ps1 -> Run with PowerShell (khong can quyen Admin)
param(
    [string]$ConfigRoot = (Join-Path $env:USERPROFILE '.config\opencode'),
    [string]$HomeRoot = $env:USERPROFILE,
    [switch]$SkipToolsCheck
)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$srcPlugin = Join-Path $here 'plugin'
$srcWin = Join-Path $here 'win'
$dstPlugin = Join-Path $ConfigRoot 'plugins\syncdeck'
$dstWin = Join-Path $ConfigRoot 'syncdeck-win'
$oldPlugin = Join-Path $ConfigRoot 'plugins\opencode-synced-panel'
$oldWin = Join-Path $ConfigRoot 'opencode-synced-win'
$shareBase = Join-Path $HomeRoot '.local\share\opencode'
$oldRepo = Join-Path $shareBase 'opencode-synced\repo'
$newRepo = Join-Path $shareBase 'syncdeck\repo'

if (-not (Test-Path $srcPlugin)) { Write-Host "[LOI] Khong thay thu muc plugin\ canh script nay."; exit 1 }
if (-not (Test-Path $srcWin)) { Write-Host "[LOI] Khong thay thu muc win\ canh script nay."; exit 1 }

Write-Host '=== SyncDeck installer ==='
New-Item -ItemType Directory -Force -Path (Split-Path $dstPlugin) | Out-Null

# 1) Migration du lieu ca nhan tu ban cu (neu co) truoc khi ghi de
New-Item -ItemType Directory -Force -Path $dstWin | Out-Null
if (Test-Path $oldWin) {
    foreach ($name in @('settings.json', 'du_an.json')) {
        $from = Join-Path $oldWin $name
        $to = Join-Path $dstWin $name
        if ((Test-Path $from) -and -not (Test-Path $to)) {
            Copy-Item $from $to -Force
            Write-Host "[OK] Chuyen $name tu ban cu sang $dstWin"
        }
    }
}

# 2) Plugin panel (kem node_modules trong goi phat hanh)
$r = robocopy $srcPlugin $dstPlugin /MIR /NFL /NDL /NJH /NJS
if ($LASTEXITCODE -ge 8) { Write-Host "[LOI] Copy plugin that bai (robocopy $LASTEXITCODE)"; exit 1 }
Write-Host "[OK] Plugin -> $dstPlugin"

# 3) GUI + script Python (KHONG ghi de settings.json / du_an.json cua may nay)
$r = robocopy $srcWin $dstWin /E /XF settings.json du_an.json .sync.lock .usb.lock /NFL /NDL /NJH /NJS
if ($LASTEXITCODE -ge 8) { Write-Host "[LOI] Copy GUI Windows that bai (robocopy $LASTEXITCODE)"; exit 1 }
if (-not (Test-Path (Join-Path $dstWin 'settings.json'))) {
    $ex = Join-Path $srcWin 'settings.example.json'
    if (Test-Path $ex) { Copy-Item $ex (Join-Path $dstWin 'settings.json') -Force; Write-Host '[OK] Tao settings.json tu mau (co the sua trong panel/Cai dat)' }
}
if (-not (Test-Path (Join-Path $dstWin 'du_an.json'))) {
    $ex = Join-Path $srcWin 'du_an.example.json'
    if (Test-Path $ex) { Copy-Item $ex (Join-Path $dstWin 'du_an.json') -Force; Write-Host '[OK] Tao du_an.json tu mau (them du an cua ban vao day)' }
}
Write-Host "[OK] GUI Windows -> $dstWin"

# 4) Go ban cu de tranh OpenCode nap trung plugin
if (Test-Path $oldPlugin) {
    Remove-Item $oldPlugin -Recurse -Force
    Write-Host "[OK] Da go plugin cu: $oldPlugin"
}
if (Test-Path $oldWin) {
    Remove-Item $oldWin -Recurse -Force
    Write-Host "[OK] Da go GUI cu: $oldWin"
}

# 5) Migration repo local cu -> syncdeck\repo (neu repo moi chua co)
$oldParent = Split-Path $oldRepo
if ((Test-Path $oldRepo) -and -not (Test-Path $newRepo)) {
    New-Item -ItemType Directory -Force -Path (Split-Path $newRepo) | Out-Null
    Move-Item $oldRepo $newRepo
    Write-Host "[OK] Da chuyen repo local cu -> $newRepo"
    if ((Test-Path $oldParent) -and -not (Get-ChildItem $oldParent -Force)) { Remove-Item $oldParent -Force }
} elseif ((Test-Path $oldRepo) -and (Test-Path $newRepo)) {
    Write-Host "[!] Ca repo cu ($oldRepo) va repo moi ($newRepo) deu ton tai - giu repo moi, co the xoa repo cu sau khi kiem tra."
}

# 6) Kiem tra cong cu (khong bat buoc voi -SkipToolsCheck)
if (-not $SkipToolsCheck) {
    if (Get-Command git -ErrorAction SilentlyContinue) {
        Write-Host '[OK] Co git.'
    } else {
        Write-Host '[!] Chua co git. Cai: winget install Git.Git'
    }
    if (Get-Command gh -ErrorAction SilentlyContinue) {
        Write-Host '[OK] Co GitHub CLI (gh).'
        $null = gh auth status 2>$null
        if ($LASTEXITCODE -ne 0) { Write-Host '[!] Chua dang nhap GitHub. Chay: gh auth login (HTTPS, scope repo) - hoac dung nut trong panel.' }
    } else {
        Write-Host '[!] Chua co GitHub CLI (gh). Panel co nut Cai GitHub CLI, hoac chay: winget install GitHub.cli'
    }

    $py = $env:SYNCDECK_PYTHON
    if (-not $py -or -not (Test-Path $py)) {
        $py = $null
        $candidates = @(
            (Join-Path $HomeRoot 'AppData\Local\Python\bin\python.exe'),
            (Join-Path $HomeRoot 'AppData\Local\Programs\Python\Python313\python.exe'),
            (Join-Path $HomeRoot 'AppData\Local\Programs\Python\Python312\python.exe'),
            (Join-Path $HomeRoot 'AppData\Local\Programs\Python\Python311\python.exe')
        )
        foreach ($c in $candidates) { if (Test-Path $c) { $py = $c; break } }
    }
    if (-not $py) {
        try {
            $p = (& py -3 -c "import sys; print(sys.executable)" 2>$null | Select-Object -First 1)
            if ($p -and (Test-Path $p)) { $py = $p }
        } catch { }
    }
    if (-not $py) {
        try {
            $p = (& where.exe python 2>$null | Select-Object -First 1)
            if ($p -and (Test-Path $p)) { $py = $p }
        } catch { }
    }
    if ($py) {
        Write-Host "[OK] Python: $py"
    } else {
        Write-Host '[!] Chua thay Python 3. Cai: winget install Python.Python.3.12 (nho tick Add to PATH hoac dung vi tri %USERPROFILE%\AppData\Local\Python\bin\python.exe).'
    }
}

Write-Host ''
Write-Host 'Xong. Mo (hoac khoi dong lai) OpenCode Desktop -> bat plugin SyncDeck -> Ctrl+Shift+Y.'
Write-Host 'Lan dau: bam Dang nhap GitHub / Tao repo roi Keo ve hoac Day len.'
Write-Host 'Xem them: HUONG-DAN-CAI.md trong goi, hoac README tren GitHub.'
