// Persistent Windows helper for Privacy Lock, CoreAudio Volume, and Touchpad/Keyboard input
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');

const IS_WINDOWS = process.platform === 'win32';

function writePs1(filename, content) {
    const filePath = path.join(os.tmpdir(), filename);
    // UTF-8 BOM ensures Windows PowerShell 5.1 reads Unicode bullets (·) cleanly
    fs.writeFileSync(filePath, `\uFEFF${content}`, 'utf8');
    return filePath;
}

const SENDKEY_MAP = {
    enter: '{ENTER}',
    backspace: '{BACKSPACE}',
    space: ' ',
    tab: '{TAB}',
    escape: '{ESC}',
    esc: '{ESC}',
    up: '{UP}',
    down: '{DOWN}',
    left: '{LEFT}',
    right: '{RIGHT}',
    delete: '{DELETE}'
};

function escapeSendKeysText(text) {
    // Escape characters that SendKeys treats as modifiers or grouping tokens
    return String(text || '')
        .replace(/([+^%~(){}[\]])/g, '{$1}')
        .replace(/\r?\n/g, '{ENTER}');
}

function createWindowsController({ onVolumeChange, onPrivacyChange, onPrivacyError }) {
    let helperProc = null;
    let privacyProc = null;
    let privacyLocked = false;
    let volumeState = { level: 50, muted: false };
    let helperReady = false;
    const pendingQueue = [];

    function setPrivacyState(locked) {
        const next = Boolean(locked);
        if (privacyLocked === next) return;
        privacyLocked = next;
        if (typeof onPrivacyChange === 'function') {
            onPrivacyChange(privacyLocked);
        }
    }

    function setVolumeState(level, muted) {
        const nextLevel = Math.max(0, Math.min(100, Math.round(Number(level) || 0)));
        const nextMuted = Boolean(muted);
        volumeState = { level: nextLevel, muted: nextMuted };
        if (typeof onVolumeChange === 'function') {
            onVolumeChange({ ...volumeState });
        }
    }

    function buildHelperScript() {
        // Pure PowerShell + inline C# for zero-dependency CoreAudio + Win32 input
        return `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class RelayNative {
    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int X; public int Y; }

    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT lpPoint);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
    [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

    public const uint MOVE = 0x0001;
    public const uint LEFTDOWN = 0x0002;
    public const uint LEFTUP = 0x0004;
    public const uint RIGHTDOWN = 0x0008;
    public const uint RIGHTUP = 0x0010;
    public const uint WHEEL = 0x0800;
    public const uint WM_SYSCOMMAND = 0x0112;
    public const int SC_MONITORPOWER = 0xF170;

    [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioEndpointVolume {
        int f(); int g(); int h(); int i();
        int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
        int j();
        int GetMasterVolumeLevelScalar(out float pfLevel);
        int k(); int l(); int m(); int n();
        int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);
        int GetMute(out bool pbMute);
    }

    [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice {
        int Activate(ref Guid id, int clsCtx, int activationParams, out IAudioEndpointVolume aev);
    }

    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator {
        int f();
        int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
    }

    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    class MMDeviceEnumeratorComObject { }

    static IAudioEndpointVolume GetVol() {
        var enumerator = new MMDeviceEnumeratorComObject() as IMMDeviceEnumerator;
        IMMDevice dev = null;
        enumerator.GetDefaultAudioEndpoint(0, 1, out dev);
        if (dev == null) return null;
        var iid = typeof(IAudioEndpointVolume).GUID;
        IAudioEndpointVolume vol = null;
        dev.Activate(ref iid, 23, 0, out vol);
        return vol;
    }

    public static float GetVolume() {
        var v = GetVol();
        if (v == null) return 0.5f;
        float f = 0; v.GetMasterVolumeLevelScalar(out f);
        return f;
    }

    public static void SetVolume(float level) {
        var v = GetVol();
        if (v == null) return;
        if (level < 0f) level = 0f;
        if (level > 1f) level = 1f;
        v.SetMasterVolumeLevelScalar(level, Guid.Empty);
    }

    public static bool GetMute() {
        var v = GetVol();
        if (v == null) return false;
        bool m = false; v.GetMute(out m);
        return m;
    }

    public static void SetMute(bool muted) {
        var v = GetVol();
        if (v == null) return;
        v.SetMute(muted, Guid.Empty);
    }
}
"@
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::WriteLine('{"type":"ready"}')
[Console]::Out.Flush()

while ($true) {
    $line = [Console]::ReadLine()
    if ($null -eq $line) { break }
    $line = $line.Trim()
    if (-not $line) { continue }
    try {
        $msg = $line | ConvertFrom-Json
        switch ($msg.cmd) {
            'vol_get' {
                $lvl = [math]::Round([RelayNative]::GetVolume() * 100)
                $mut = [RelayNative]::GetMute()
                [Console]::WriteLine((@{ type='vol'; level=$lvl; muted=$mut } | ConvertTo-Json -Compress))
                [Console]::Out.Flush()
            }
            'vol_set' {
                $target = [float]([double]$msg.level / 100.0)
                [RelayNative]::SetVolume($target)
                $lvl = [math]::Round([RelayNative]::GetVolume() * 100)
                $mut = [RelayNative]::GetMute()
                [Console]::WriteLine((@{ type='vol'; level=$lvl; muted=$mut } | ConvertTo-Json -Compress))
                [Console]::Out.Flush()
            }
            'vol_mute' {
                if ($null -ne $msg.muted) {
                    [RelayNative]::SetMute([bool]$msg.muted)
                } else {
                    $cur = [RelayNative]::GetMute()
                    [RelayNative]::SetMute((-not $cur))
                }
                $lvl = [math]::Round([RelayNative]::GetVolume() * 100)
                $mut = [RelayNative]::GetMute()
                [Console]::WriteLine((@{ type='vol'; level=$lvl; muted=$mut } | ConvertTo-Json -Compress))
                [Console]::Out.Flush()
            }
            'mouse_move' {
                $p = New-Object RelayNative+POINT
                [RelayNative]::GetCursorPos([ref]$p) | Out-Null
                [RelayNative]::SetCursorPos($p.X + [int]$msg.dx, $p.Y + [int]$msg.dy) | Out-Null
            }
            'mouse_click' {
                if ($msg.button -eq 'right') {
                    [RelayNative]::mouse_event([RelayNative]::RIGHTDOWN, 0, 0, 0, [UIntPtr]::Zero)
                    [RelayNative]::mouse_event([RelayNative]::RIGHTUP, 0, 0, 0, [UIntPtr]::Zero)
                } elseif ($msg.button -eq 'double') {
                    [RelayNative]::mouse_event([RelayNative]::LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero)
                    [RelayNative]::mouse_event([RelayNative]::LEFTUP, 0, 0, 0, [UIntPtr]::Zero)
                    Start-Sleep -Milliseconds 60
                    [RelayNative]::mouse_event([RelayNative]::LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero)
                    [RelayNative]::mouse_event([RelayNative]::LEFTUP, 0, 0, 0, [UIntPtr]::Zero)
                } else {
                    [RelayNative]::mouse_event([RelayNative]::LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero)
                    [RelayNative]::mouse_event([RelayNative]::LEFTUP, 0, 0, 0, [UIntPtr]::Zero)
                }
            }
            'mouse_scroll' {
                [RelayNative]::mouse_event([RelayNative]::WHEEL, 0, 0, [int]$msg.delta, [UIntPtr]::Zero)
            }
            'key_send' {
                if ($msg.keys) {
                    [System.Windows.Forms.SendKeys]::SendWait([string]$msg.keys)
                }
            }
            'wake_display' {
                [RelayNative]::PostMessage([IntPtr]0xffff, [RelayNative]::WM_SYSCOMMAND, [IntPtr][RelayNative]::SC_MONITORPOWER, [IntPtr](-1)) | Out-Null
                [RelayNative]::mouse_event([RelayNative]::MOVE, 0, 0, 0, [UIntPtr]::Zero)
            }
        }
    } catch { }
}
`.trim();
    }

    function ensureHelper() {
        if (!IS_WINDOWS) return false;
        if (helperProc && !helperProc.killed) return true;

        helperReady = false;
        try {
            const helperPath = writePs1('relay-helper.ps1', buildHelperScript());
            helperProc = spawn(
                'powershell.exe',
                ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helperPath],
                { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }
            );
        } catch (err) {
            console.error(`[WinHelper] failed to start: ${err.message}`);
            helperProc = null;
            return false;
        }

        if (helperProc.stderr) {
            helperProc.stderr.on('data', (chunk) => {
                const msg = chunk.toString().trim();
                if (msg) console.error(`[WinHelper] ${msg}`);
            });
        }

        const rl = readline.createInterface({ input: helperProc.stdout });
        rl.on('line', (line) => {
            try {
                const msg = JSON.parse(line.trim());
                if (msg.type === 'ready') {
                    helperReady = true;
                    while (pendingQueue.length > 0) {
                        const next = pendingQueue.shift();
                        helperProc.stdin.write(`${JSON.stringify(next)}\n`);
                    }
                    sendHelperCommand({ cmd: 'vol_get' });
                } else if (msg.type === 'vol') {
                    setVolumeState(msg.level, msg.muted);
                }
            } catch {
                // ignore malformed output lines
            }
        });

        helperProc.on('exit', () => {
            helperProc = null;
            helperReady = false;
        });

        return true;
    }

    function sendHelperCommand(payload) {
        if (!IS_WINDOWS) return false;
        if (!ensureHelper()) return false;
        if (!helperReady) {
            if (pendingQueue.length < 40) pendingQueue.push(payload);
            return true;
        }
        try {
            helperProc.stdin.write(`${JSON.stringify(payload)}\n`);
            return true;
        } catch {
            return false;
        }
    }

    function buildPrivacyOverlayScript() {
        // Minimalist Fliqlo-style 12-hour Flip Clock Privacy Lock overlay across all monitors.
        // Pure #000000 OLED background, two rounded dark charcoal flip cards with horizontal
        // split crease, bold condensed digits, AM/PM in the top-left of the hour card.
        // Low battery: 1 repaint/min (minute-aligned), Idle CPU priority, 2-min display sleep.
        // Emergency local exit: Ctrl + Alt + Shift + U
        return `
$ErrorActionPreference = 'Stop'
try {
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class RelayOverlayNative {
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
    public static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
    public const uint WM_SYSCOMMAND = 0x0112;
    public const int SC_MONITORPOWER = 0xF170;
    public const int SW_SHOWNORMAL = 1;
    public const uint SWP_FRAMECHANGED = 0x0020;
    public const uint SWP_SHOWWINDOW = 0x0040;
}
"@

[RelayOverlayNative]::SetProcessDPIAware() | Out-Null
[System.Windows.Forms.Application]::EnableVisualStyles()
[System.Windows.Forms.Cursor]::Hide()

$bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen
$primary = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$px = [float]($primary.Left - $bounds.Left)
$py = [float]($primary.Top - $bounds.Top)
$pw = [float]$primary.Width
$ph = [float]$primary.Height
$cx = [float]($px + ($pw / 2.0))
$cy = [float]($py + ($ph / 2.0))

# Card geometry matching classic Fliqlo flip-clock proportions
$cardW = [float][Math]::Min($pw * 0.375, $ph * 0.62)
$cardH = [float]($cardW * 1.03)
if ($cardH -gt ($ph * 0.72)) {
    $cardH = [float]($ph * 0.72)
    $cardW = [float]($cardH / 1.03)
}
$cardGap = [float]($cardW * 0.085)
$cardRadius = [float][Math]::Max(18.0, $cardW * 0.095)
$totalClockW = [float](($cardW * 2.0) + $cardGap)
$leftCardX = [float]($cx - ($totalClockW / 2.0))
$rightCardX = [float]($leftCardX + $cardW + $cardGap)
$cardY = [float]($cy - ($cardH / 2.0))
$splitY = [float]($cardY + ($cardH / 2.0))
$splitThickness = [float][Math]::Max(3.0, [Math]::Round($cardH * 0.011))

# Pick tall, clean, bold flip-clock font installed on Windows 10/11
$installed = (New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name }
$digitFamily = if ($installed -contains 'Bahnschrift SemiCondensed') { 'Bahnschrift SemiCondensed' }
    elseif ($installed -contains 'Franklin Gothic Demi Cond') { 'Franklin Gothic Demi Cond' }
    elseif ($installed -contains 'Arial Narrow') { 'Arial Narrow' }
    elseif ($installed -contains 'Bahnschrift') { 'Bahnschrift' }
    else { 'Segoe UI' }
$ampmFamily = if ($installed -contains 'Bahnschrift SemiCondensed') { 'Bahnschrift SemiCondensed' }
    elseif ($installed -contains 'Segoe UI Variable Text') { 'Segoe UI Variable Text' }
    else { 'Segoe UI' }

$digitStyle = [System.Drawing.FontStyle]::Bold
$digitPx = [float]($cardH * 0.64)
if ($digitFamily -eq 'Arial Narrow') { $digitPx = [float]($cardH * 0.72) }
if ($digitFamily -eq 'Segoe UI') { $digitPx = [float]($cardH * 0.56) }

$digitFont = New-Object System.Drawing.Font($digitFamily, $digitPx, $digitStyle, [System.Drawing.GraphicsUnit]::Pixel)
$ampmFont  = New-Object System.Drawing.Font($ampmFamily, [float][Math]::Max(14.0, $cardH * 0.088), [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$hintFont  = New-Object System.Drawing.Font('Segoe UI', [float][Math]::Max(11.0, $ph * 0.013), [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)

$brushCard  = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(11, 12, 13))
$brushDigit = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(204, 206, 208))
$brushSplit = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::Black)
$brushHint  = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(34, 37, 42))

$sfCenter = New-Object System.Drawing.StringFormat([System.Drawing.StringFormat]::GenericTypographic)
$sfCenter.Alignment = [System.Drawing.StringAlignment]::Center
$sfCenter.LineAlignment = [System.Drawing.StringAlignment]::Center
$sfTypo = [System.Drawing.StringFormat]::GenericTypographic.Clone()

function New-RoundedRectPath {
    param([float]$x, [float]$y, [float]$w, [float]$h, [float]$r)
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = [float]($r * 2.0)
    $path.AddArc([float]$x, [float]$y, $d, $d, [float]180, [float]90)
    $path.AddArc([float]($x + $w - $d), [float]$y, $d, $d, [float]270, [float]90)
    $path.AddArc([float]($x + $w - $d), [float]($y + $h - $d), $d, $d, [float]0, [float]90)
    $path.AddArc([float]$x, [float]($y + $h - $d), $d, $d, [float]90, [float]90)
    $path.CloseFigure()
    return $path
}

$leftCardPath = New-RoundedRectPath -x $leftCardX -y $cardY -w $cardW -h $cardH -r $cardRadius
$rightCardPath = New-RoundedRectPath -x $rightCardX -y $cardY -w $cardW -h $cardH -r $cardRadius

$invariant = [System.Globalization.CultureInfo]::InvariantCulture
$script:hourStr = ''
$script:minStr = ''
$script:ampmStr = ''
$script:displayResting = $false
$script:lastMouse = [System.Windows.Forms.Control]::MousePosition

$form = New-Object System.Windows.Forms.Form
try {
    $dbProp = [System.Windows.Forms.Control].GetProperty('DoubleBuffered', [System.Reflection.BindingFlags]'NonPublic,Instance')
    if ($dbProp) { $dbProp.SetValue($form, $true, $null) }
} catch { }
$form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
$form.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
$form.Location = New-Object System.Drawing.Point([int]$bounds.Left, [int]$bounds.Top)
$form.Size = New-Object System.Drawing.Size([int]$bounds.Width, [int]$bounds.Height)
$form.BackColor = [System.Drawing.Color]::Black
$form.TopMost = $true
$form.ShowInTaskbar = $false
$form.KeyPreview = $true

$form.Add_Paint({
    param($s, $e)
    $g = $e.Graphics
    $g.Clear([System.Drawing.Color]::Black)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit

    # Draw left & right charcoal flip cards
    $g.FillPath($brushCard, $leftCardPath)
    $g.FillPath($brushCard, $rightCardPath)

    # Slight optical nudge so bold numerals center perfectly across the flip crease
    $numOffsetY = [float]($cardH * 0.025)
    $leftRect = New-Object System.Drawing.RectangleF($leftCardX, [float]($cardY + $numOffsetY), $cardW, $cardH)
    $rightRect = New-Object System.Drawing.RectangleF($rightCardX, [float]($cardY + $numOffsetY), $cardW, $cardH)

    $g.DrawString($script:hourStr, $digitFont, $brushDigit, $leftRect, $sfCenter)
    $g.DrawString($script:minStr, $digitFont, $brushDigit, $rightRect, $sfCenter)

    # AM / PM tucked crisply in top-left corner of hour card
    $ampmX = [float]($leftCardX + ($cardW * 0.068))
    $ampmY = [float]($cardY + ($cardH * 0.095))
    $g.DrawString($script:ampmStr, $ampmFont, $brushDigit, $ampmX, $ampmY, $sfTypo)

    # Horizontal pure-black flip-clock split crease across both cards
    $creaseY = [float]($splitY - ($splitThickness / 2.0))
    $g.FillRectangle($brushSplit, $leftCardX, $creaseY, $totalClockW, $splitThickness)

    # Whisper-quiet bottom hint
    $hintRect = New-Object System.Drawing.RectangleF($px, [float]($py + $ph - ($ph * 0.055)), $pw, [float]($ph * 0.036))
    $g.DrawString('Unlock from Relay  ·  Ctrl + Alt + Shift + U', $hintFont, $brushHint, $hintRect, $sfCenter)
})

$clockTimer = New-Object System.Windows.Forms.Timer
$sleepTimer = New-Object System.Windows.Forms.Timer
$sleepTimer.Interval = 120000

function Update-Clock {
    $now = Get-Date
    $script:hourStr = $now.ToString('h', $invariant)
    $script:minStr = $now.ToString('mm', $invariant)
    $script:ampmStr = $now.ToString('tt', $invariant).ToUpperInvariant()

    $msToNext = ((60 - $now.Second) * 1000) - $now.Millisecond + 180
    if ($msToNext -lt 1000) { $msToNext = 60000 }
    $clockTimer.Interval = $msToNext
    $form.Invalidate()
}

function Show-OverlayWindow {
    $form.Location = New-Object System.Drawing.Point([int]$bounds.Left, [int]$bounds.Top)
    $form.Size = New-Object System.Drawing.Size([int]$bounds.Width, [int]$bounds.Height)
    $form.TopMost = $false
    $form.TopMost = $true
    # Force SW_SHOWNORMAL + SWP_SHOWWINDOW to override inherited SW_HIDE from run_hidden.vbs
    [RelayOverlayNative]::ShowWindow($form.Handle, [RelayOverlayNative]::SW_SHOWNORMAL) | Out-Null
    [RelayOverlayNative]::SetWindowPos(
        $form.Handle,
        [RelayOverlayNative]::HWND_TOPMOST,
        [int]$bounds.Left,
        [int]$bounds.Top,
        [int]$bounds.Width,
        [int]$bounds.Height,
        ([RelayOverlayNative]::SWP_FRAMECHANGED -bor [RelayOverlayNative]::SWP_SHOWWINDOW)
    ) | Out-Null
    [RelayOverlayNative]::SetForegroundWindow($form.Handle) | Out-Null
    $form.BringToFront()
    $form.Activate()
}

function Reset-DisplayRest {
    $sleepTimer.Stop()
    $script:displayResting = $false
    Update-Clock
    $clockTimer.Start()
    $sleepTimer.Start()
}

$clockTimer.Add_Tick({ Update-Clock })

$sleepTimer.Add_Tick({
    $sleepTimer.Stop()
    $clockTimer.Stop()
    $script:displayResting = $true
    [RelayOverlayNative]::PostMessage([IntPtr]0xffff, [RelayOverlayNative]::WM_SYSCOMMAND, [IntPtr][RelayOverlayNative]::SC_MONITORPOWER, [IntPtr]2) | Out-Null
})

$form.Add_KeyDown({
    param($s, $e)
    if ($e.Control -and $e.Alt -and $e.Shift -and $e.KeyCode -eq [System.Windows.Forms.Keys]::U) {
        $clockTimer.Stop()
        $sleepTimer.Stop()
        [System.Windows.Forms.Cursor]::Show()
        $form.Close()
    } else {
        $e.Handled = $true
        if ($script:displayResting) { Reset-DisplayRest }
    }
})

$form.Add_MouseMove({
    param($s, $e)
    $cur = [System.Windows.Forms.Control]::MousePosition
    if ([Math]::Abs($cur.X - $script:lastMouse.X) -gt 6 -or [Math]::Abs($cur.Y - $script:lastMouse.Y) -gt 6) {
        $script:lastMouse = $cur
        if ($script:displayResting) { Reset-DisplayRest }
    }
})

$form.Add_FormClosing({
    param($s, $e)
    $clockTimer.Stop()
    $sleepTimer.Stop()
    [System.Windows.Forms.Cursor]::Show()
    $digitFont.Dispose(); $ampmFont.Dispose(); $hintFont.Dispose()
    $brushCard.Dispose(); $brushDigit.Dispose(); $brushSplit.Dispose(); $brushHint.Dispose()
    $leftCardPath.Dispose(); $rightCardPath.Dispose()
    $sfCenter.Dispose(); $sfTypo.Dispose()
})

$ensureVisibleTimer = New-Object System.Windows.Forms.Timer
$ensureVisibleTimer.Interval = 120
$ensureVisibleTimer.Add_Tick({
    $ensureVisibleTimer.Stop()
    Show-OverlayWindow
    Update-Clock
    try {
        [System.Diagnostics.Process]::GetCurrentProcess().PriorityClass = [System.Diagnostics.ProcessPriorityClass]::Idle
    } catch { }
})

Update-Clock
$null = $form.Handle
$form.Show()
Show-OverlayWindow
$clockTimer.Start()
$sleepTimer.Start()
$ensureVisibleTimer.Start()
[System.Windows.Forms.Application]::Run($form)
} catch {
    [Console]::Error.WriteLine($_.Exception.ToString())
    exit 1
}
`.trim();
    }

    function lockPrivacy() {
        if (!IS_WINDOWS) {
            setPrivacyState(true);
            return { ok: true, locked: true, simulated: true };
        }
        if (privacyProc && !privacyProc.killed && privacyProc.exitCode === null) {
            setPrivacyState(true);
            return { ok: true, locked: true };
        }
        try {
            const scriptPath = writePs1('relay-privacy-lock.ps1', buildPrivacyOverlayScript());
            let lastStderr = '';
            const startedAt = Date.now();
            privacyProc = spawn(
                'powershell.exe',
                ['-STA', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
                { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true }
            );
            setPrivacyState(true);
            if (privacyProc.stderr) {
                privacyProc.stderr.on('data', (chunk) => {
                    const msg = chunk.toString().trim();
                    if (msg) {
                        lastStderr = `${lastStderr}\n${msg}`.trim().slice(-600);
                        console.error(`[PrivacyLock] ${msg}`);
                    }
                });
            }
            privacyProc.on('exit', (code) => {
                privacyProc = null;
                setPrivacyState(false);
                if (code && code !== 0) {
                    const detail = lastStderr.split('\n')[0] || `Exited with code ${code}`;
                    console.error(`[PrivacyLock] exited with code ${code}: ${detail}`);
                    try {
                        fs.writeFileSync(path.join(os.tmpdir(), 'relay-privacy-lock.log'), `${new Date().toISOString()} [${code}] ${lastStderr}\n`, 'utf8');
                    } catch { /* ignore */ }
                    if (Date.now() - startedAt < 10000 && typeof onPrivacyError === 'function') {
                        onPrivacyError(`Privacy Lock could not open (${detail})`);
                    }
                }
            });
            privacyProc.on('error', (err) => {
                console.error(`[PrivacyLock] spawn error: ${err.message}`);
                privacyProc = null;
                setPrivacyState(false);
                if (typeof onPrivacyError === 'function') {
                    onPrivacyError(`Privacy Lock failed: ${err.message}`);
                }
            });
            return { ok: true, locked: true };
        } catch (err) {
            console.error(`Privacy lock failed: ${err.message}`);
            return { ok: false, locked: false, error: 'Could not start Privacy Lock.' };
        }
    }

    function unlockPrivacy() {
        if (!IS_WINDOWS) {
            setPrivacyState(false);
            return { ok: true, locked: false, simulated: true };
        }
        // Wake monitor if it went into low-power rest mode during Privacy Lock
        sendHelperCommand({ cmd: 'wake_display' });
        if (privacyProc && !privacyProc.killed) {
            try {
                privacyProc.kill();
            } catch {
                // ignore
            }
        }
        privacyProc = null;
        setPrivacyState(false);
        return { ok: true, locked: false };
    }

    function getState() {
        return {
            privacyLocked,
            volume: volumeState.level,
            muted: volumeState.muted
        };
    }

    function refreshVolume() {
        if (IS_WINDOWS) sendHelperCommand({ cmd: 'vol_get' });
    }

    function setVolume(level) {
        const clamped = Math.max(0, Math.min(100, Math.round(Number(level) || 0)));
        if (!IS_WINDOWS) {
            setVolumeState(clamped, volumeState.muted);
            return;
        }
        volumeState.level = clamped;
        sendHelperCommand({ cmd: 'vol_set', level: clamped });
    }

    function setMute(muted) {
        const next = typeof muted === 'boolean' ? muted : !volumeState.muted;
        if (!IS_WINDOWS) {
            setVolumeState(volumeState.level, next);
            return;
        }
        volumeState.muted = next;
        sendHelperCommand({ cmd: 'vol_mute', muted: next });
    }

    function moveMouse(dx, dy) {
        const safeDx = Math.max(-250, Math.min(250, Math.round(Number(dx) || 0)));
        const safeDy = Math.max(-250, Math.min(250, Math.round(Number(dy) || 0)));
        if (safeDx === 0 && safeDy === 0) return;
        sendHelperCommand({ cmd: 'mouse_move', dx: safeDx, dy: safeDy });
    }

    function clickMouse(button) {
        const safeBtn = button === 'right' || button === 'double' ? button : 'left';
        sendHelperCommand({ cmd: 'mouse_click', button: safeBtn });
    }

    function scrollMouse(delta) {
        const safeDelta = Math.max(-480, Math.min(480, Math.round(Number(delta) || 0)));
        if (safeDelta === 0) return;
        sendHelperCommand({ cmd: 'mouse_scroll', delta: safeDelta });
    }

    function sendText(rawText) {
        const cleaned = String(rawText || '').slice(0, 500);
        if (!cleaned) return false;
        if (!IS_WINDOWS) return true;
        sendHelperCommand({ cmd: 'key_send', keys: escapeSendKeysText(cleaned) });
        return true;
    }

    function sendKey(keyName) {
        const code = SENDKEY_MAP[String(keyName || '').toLowerCase()];
        if (!code) return false;
        if (!IS_WINDOWS) return true;
        sendHelperCommand({ cmd: 'key_send', keys: code });
        return true;
    }

    function shutdown() {
        if (privacyProc && !privacyProc.killed) {
            try { privacyProc.kill(); } catch { /* ignore */ }
        }
        if (helperProc && !helperProc.killed) {
            try { helperProc.kill(); } catch { /* ignore */ }
        }
        privacyProc = null;
        helperProc = null;
    }

    return {
        getState,
        lockPrivacy,
        unlockPrivacy,
        refreshVolume,
        setVolume,
        setMute,
        moveMouse,
        clickMouse,
        scrollMouse,
        sendText,
        sendKey,
        shutdown
    };
}

module.exports = { createWindowsController };
