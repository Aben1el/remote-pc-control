// Persistent Windows helper for Privacy Lock, CoreAudio Volume, and Touchpad/Keyboard input
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const {
    PROTECTED_PROCESSES,
    isProtectedProcessName,
    computeScreenTapCoords
} = require('./system-helpers');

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

function createWindowsController({ onVolumeChange, onPrivacyChange, onPrivacyError, onClipboardRead }) {
    let helperProc = null;
    let privacyProc = null;
    let privacyLocked = false;
    let volumeState = { level: 50, muted: false };
    let brightnessState = { level: null, supported: !IS_WINDOWS };
    let helperReady = false;
    const pendingQueue = [];
    let screenBusy = false;
    let statsInFlightPromise = null;
    let lastStatsResult = null;
    let lastStatsAt = 0;
    let appsBusy = false;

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

    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT lpPoint);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
    [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
    [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

    public const uint MOVE = 0x0001;
    public const uint LEFTDOWN = 0x0002;
    public const uint LEFTUP = 0x0004;
    public const uint RIGHTDOWN = 0x0008;
    public const uint RIGHTUP = 0x0010;
    public const uint WHEEL = 0x0800;
    public const uint KEYUP = 0x0002;
    public const uint WM_SYSCOMMAND = 0x0112;
    public const int SC_MONITORPOWER = 0xF170;

    public static void TapKey(byte vk) {
        keybd_event(vk, 0, 0, UIntPtr.Zero);
        keybd_event(vk, 0, KEYUP, UIntPtr.Zero);
    }

    public static void ComboKey(byte modVk, byte keyVk) {
        keybd_event(modVk, 0, 0, UIntPtr.Zero);
        keybd_event(keyVk, 0, 0, UIntPtr.Zero);
        keybd_event(keyVk, 0, KEYUP, UIntPtr.Zero);
        keybd_event(modVk, 0, KEYUP, UIntPtr.Zero);
    }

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
[RelayNative]::SetProcessDPIAware() | Out-Null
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
            'display_off' {
                Start-Sleep -Milliseconds 150
                [RelayNative]::PostMessage([IntPtr]0xffff, [RelayNative]::WM_SYSCOMMAND, [IntPtr][RelayNative]::SC_MONITORPOWER, [IntPtr]2) | Out-Null
            }
            'screen_tap' {
                $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
                $nx = [Math]::Max(0.0, [Math]::Min(1.0, [double]$msg.nx))
                $ny = [Math]::Max(0.0, [Math]::Min(1.0, [double]$msg.ny))
                $tx = $bounds.X + [int][Math]::Round($nx * [Math]::Max(0, $bounds.Width - 1))
                $ty = $bounds.Y + [int][Math]::Round($ny * [Math]::Max(0, $bounds.Height - 1))
                [RelayNative]::SetCursorPos($tx, $ty) | Out-Null
                Start-Sleep -Milliseconds 25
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
            'media_play_pause' { [RelayNative]::TapKey(0xB3) }
            'media_next' { [RelayNative]::TapKey(0xB0) }
            'media_prev' { [RelayNative]::TapKey(0xB1) }
            'win_shortcut' {
                switch ($msg.name) {
                    'desktop' { [RelayNative]::ComboKey(0x5B, 0x44) }
                    'alttab' { [RelayNative]::ComboKey(0x12, 0x09) }
                    'taskview' { [RelayNative]::ComboKey(0x5B, 0x09) }
                    'paste' { [RelayNative]::ComboKey(0x11, 0x56) }
                    'undo' { [RelayNative]::ComboKey(0x11, 0x5A) }
                    'screenshot' { [RelayNative]::TapKey(0x2C) }
                }
            }
            'clipboard_set' {
                if ($null -ne $msg.text -and ([string]$msg.text).Length -gt 0) {
                    [System.Windows.Forms.Clipboard]::SetText([string]$msg.text)
                    if ($msg.paste -eq $true) {
                        Start-Sleep -Milliseconds 60
                        [RelayNative]::ComboKey(0x11, 0x56)
                    }
                }
            }
            'clipboard_get' {
                $clipText = ''
                if ([System.Windows.Forms.Clipboard]::ContainsText()) {
                    $clipText = [System.Windows.Forms.Clipboard]::GetText()
                    if ($clipText.Length -gt 20000) { $clipText = $clipText.Substring(0, 20000) }
                }
                [Console]::WriteLine((@{ type='clipboard'; reqId=$msg.reqId; text=$clipText } | ConvertTo-Json -Compress))
                [Console]::Out.Flush()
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
                ['-STA', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helperPath],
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
                } else if (msg.type === 'clipboard') {
                    if (typeof onClipboardRead === 'function') {
                        onClipboardRead({ reqId: msg.reqId, text: typeof msg.text === 'string' ? msg.text : '' });
                    }
                }
            } catch {
                // ignore malformed output lines
            }
        });

        helperProc.on('exit', () => {
            try { rl.close(); } catch { /* ignore */ }
            helperProc = null;
            helperReady = false;
            for (const [reqId, cb] of pendingClipboardCallbacks.entries()) {
                pendingClipboardCallbacks.delete(reqId);
                try { cb(''); } catch { /* ignore */ }
            }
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

    function tapScreenNormalized(nx, ny, button = 'left') {
        const mapped = computeScreenTapCoords(nx, ny, 1920, 1080);
        if (!mapped) return false;
        const safeBtn = button === 'right' || button === 'double' ? button : 'left';
        if (!IS_WINDOWS) return true;
        return sendHelperCommand({ cmd: 'screen_tap', nx: mapped.nx, ny: mapped.ny, button: safeBtn });
    }

    function turnDisplayOff() {
        if (!IS_WINDOWS) return true;
        return sendHelperCommand({ cmd: 'display_off' });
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

    function sendMediaAction(action) {
        const map = {
            play_pause: 'media_play_pause',
            next: 'media_next',
            prev: 'media_prev'
        };
        const cmd = map[String(action || '').toLowerCase()];
        if (!cmd) return false;
        if (!IS_WINDOWS) return true;
        return sendHelperCommand({ cmd });
    }

    function sendShortcut(name) {
        const allowed = new Set(['desktop', 'alttab', 'taskview', 'paste', 'undo', 'screenshot']);
        const clean = String(name || '').toLowerCase();
        if (!allowed.has(clean)) return false;
        if (!IS_WINDOWS) return true;
        return sendHelperCommand({ cmd: 'win_shortcut', name: clean });
    }

    let simulatedClipboard = 'https://github.com';
    const pendingClipboardCallbacks = new Map();

    function setClipboard(text, pasteAfter = false) {
        const clean = String(text || '').slice(0, 20000);
        if (!clean) return false;
        if (!IS_WINDOWS) {
            simulatedClipboard = clean;
            return true;
        }
        return sendHelperCommand({ cmd: 'clipboard_set', text: clean, paste: Boolean(pasteAfter) });
    }

    function getClipboard() {
        if (!IS_WINDOWS) {
            return Promise.resolve({ ok: true, text: simulatedClipboard, simulated: true });
        }
        const reqId = `clip_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        return new Promise((resolve) => {
            const timer = setTimeout(() => {
                pendingClipboardCallbacks.delete(reqId);
                resolve({ ok: false, text: '', error: 'Timed out reading PC clipboard.' });
            }, 3500);
            pendingClipboardCallbacks.set(reqId, (text) => {
                clearTimeout(timer);
                resolve({ ok: true, text });
            });
            const sent = sendHelperCommand({ cmd: 'clipboard_get', reqId });
            if (!sent) {
                clearTimeout(timer);
                pendingClipboardCallbacks.delete(reqId);
                resolve({ ok: false, text: '', error: 'Helper unavailable.' });
            }
        });
    }

    function dispatchClipboardRead(payload) {
        if (!payload || !payload.reqId) return;
        const cb = pendingClipboardCallbacks.get(payload.reqId);
        if (cb) {
            pendingClipboardCallbacks.delete(payload.reqId);
            cb(payload.text || '');
        }
    }

    function setBrightness(level) {
        const clamped = Math.max(0, Math.min(100, Math.round(Number(level) || 0)));
        if (!IS_WINDOWS) {
            brightnessState = { level: clamped, supported: true };
            return Promise.resolve({ ok: true, ...brightnessState, simulated: true });
        }
        try {
            const ps = [
                "$ErrorActionPreference = 'Stop'",
                `$b = ${clamped}`,
                '$m = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | Select-Object -First 1',
                '$null = $m | Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{ Timeout = [uint32]1; Brightness = [byte]$b }',
                'Write-Output $b'
            ].join('\n');
            const scriptPath = writePs1('relay-brightness.ps1', ps);
            return new Promise((resolve) => {
                execFile(
                    'powershell.exe',
                    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
                    { timeout: 5000, windowsHide: true },
                    (err) => {
                        if (err) {
                            brightnessState = { level: null, supported: false };
                            resolve({ ok: false, supported: false, error: 'Display brightness control is not supported on this monitor.' });
                            return;
                        }
                        brightnessState = { level: clamped, supported: true };
                        resolve({ ok: true, ...brightnessState });
                    }
                );
            });
        } catch {
            return Promise.resolve({ ok: false, supported: false, error: 'Brightness update failed.' });
        }
    }

    function buildSimulatedPreviewDataUrl() {
        const now = new Date();
        const timeStr = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
            <defs>
                <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stop-color="#0b101b"/>
                    <stop offset="55%" stop-color="#111827"/>
                    <stop offset="100%" stop-color="#090d16"/>
                </linearGradient>
            </defs>
            <rect width="960" height="540" fill="url(#bg)"/>
            <rect x="44" y="40" width="872" height="420" rx="18" fill="#0f1522" stroke="#263145" stroke-width="1.5"/>
            <rect x="44" y="40" width="872" height="36" rx="18" fill="#151d2e"/>
            <circle cx="70" cy="58" r="5" fill="#475569"/>
            <circle cx="88" cy="58" r="5" fill="#475569"/>
            <circle cx="106" cy="58" r="5" fill="#475569"/>
            <text x="480" y="63" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="13" fill="#94a3b8">${os.hostname()} — Preview Screen</text>
            <text x="480" y="245" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="54" font-weight="700" fill="#f8fafc">${timeStr}</text>
            <text x="480" y="290" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="16" fill="#94a3b8">${privacyLocked ? 'Privacy Lock Active' : 'Live desktop snapshot preview (captures your real Windows display when run on PC)'}</text>
            <rect x="260" y="486" width="440" height="34" rx="10" fill="#111827" stroke="#1e293b"/>
            <circle cx="480" cy="503" r="6" fill="#4ade80"/>
        </svg>`;
        return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
    }

    function captureScreen() {
        if (!IS_WINDOWS) {
            return Promise.resolve({
                ok: true,
                imageDataUrl: buildSimulatedPreviewDataUrl(),
                capturedAt: new Date().toISOString(),
                simulated: true
            });
        }
        if (screenBusy) {
            return Promise.resolve({ ok: false, error: 'Capture already in progress.' });
        }
        screenBusy = true;
        const ps = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class RelayScreenNative {
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
"@
[RelayScreenNative]::SetProcessDPIAware() | Out-Null
$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = $null
$scaled = $null
$g = $null
$ms = $null
try {
    $bmp = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
    $g.Dispose()
    $g = $null

    $maxW = 1280
    $targetBmp = $bmp
    if ($bounds.Width -gt $maxW) {
        $newH = [int][Math]::Round($bounds.Height * ($maxW / [double]$bounds.Width))
        $scaled = New-Object System.Drawing.Bitmap($maxW, $newH)
        $g = [System.Drawing.Graphics]::FromImage($scaled)
        $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.DrawImage($bmp, 0, 0, $maxW, $newH)
        $g.Dispose()
        $g = $null
        $targetBmp = $scaled
    }

    $jpegCodec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1
    $encParams = New-Object System.Drawing.Imaging.EncoderParameters(1)
    $encParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]70)
    $ms = New-Object System.IO.MemoryStream
    $targetBmp.Save($ms, $jpegCodec, $encParams)
    [Console]::WriteLine([Convert]::ToBase64String($ms.ToArray()))
} finally {
    if ($g) { $g.Dispose() }
    if ($ms) { $ms.Dispose() }
    if ($scaled) { $scaled.Dispose() }
    if ($bmp) { $bmp.Dispose() }
}
`.trim();
        let scriptPath;
        try {
            scriptPath = writePs1('relay-screen.ps1', ps);
        } catch (e) {
            screenBusy = false;
            return Promise.resolve({ ok: false, error: `Could not prepare screen capture: ${e.message}` });
        }
        return new Promise((resolve) => {
            execFile(
                'powershell.exe',
                ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
                { timeout: 9000, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
                (err, stdout) => {
                    screenBusy = false;
                    if (err || !stdout || !stdout.trim()) {
                        resolve({ ok: false, error: 'Could not capture PC screen.' });
                        return;
                    }
                    const b64 = stdout.trim().split(/\r?\n/).pop().trim();
                    resolve({
                        ok: true,
                        imageDataUrl: `data:image/jpeg;base64,${b64}`,
                        capturedAt: new Date().toISOString()
                    });
                }
            );
        });
    }

    function getSystemStats() {
        const totalMemGb = Number((os.totalmem() / (1024 ** 3)).toFixed(1));
        const freeMemGb = Number((os.freemem() / (1024 ** 3)).toFixed(1));
        const usedMemGb = Number(Math.max(0, totalMemGb - freeMemGb).toFixed(1));
        const ramPct = totalMemGb > 0 ? Math.round((usedMemGb / totalMemGb) * 100) : 0;

        if (!IS_WINDOWS) {
            const cpus = os.cpus();
            const load = os.loadavg()[0] || 0;
            const cpuPct = cpus.length ? Math.min(100, Math.max(2, Math.round((load / cpus.length) * 100))) : 12;
            return Promise.resolve({
                ok: true,
                cpuPct,
                ramUsedGb: usedMemGb,
                ramTotalGb: totalMemGb,
                ramPct,
                diskFreeGb: null,
                diskTotalGb: null,
                batteryPct: null,
                batteryCharging: false,
                brightness: brightnessState.level ?? 75,
                brightnessSupported: true,
                uptimeSeconds: Math.floor(os.uptime()),
                simulated: true
            });
        }

        const now = Date.now();
        if (lastStatsResult && (now - lastStatsAt) < 2500) {
            return Promise.resolve({
                ...lastStatsResult,
                ramUsedGb: usedMemGb,
                ramTotalGb: totalMemGb,
                ramPct,
                uptimeSeconds: Math.floor(os.uptime())
            });
        }
        if (statsInFlightPromise) {
            return statsInFlightPromise;
        }

        const ps = `
$ErrorActionPreference = 'SilentlyContinue'
$cpu = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average
$disk = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'" | Select-Object -First 1 FreeSpace, Size
$bat = Get-CimInstance Win32_Battery | Select-Object -First 1 EstimatedChargeRemaining, BatteryStatus
$br = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness | Select-Object -First 1 CurrentBrightness
$obj = @{
    cpuPct = if ($null -ne $cpu) { [math]::Round([double]$cpu) } else { $null }
    diskFreeGb = if ($disk -and $disk.FreeSpace) { [math]::Round($disk.FreeSpace / 1GB, 1) } else { $null }
    diskTotalGb = if ($disk -and $disk.Size) { [math]::Round($disk.Size / 1GB, 0) } else { $null }
    batteryPct = if ($bat -and $null -ne $bat.EstimatedChargeRemaining) { [int]$bat.EstimatedChargeRemaining } else { $null }
    batteryCharging = if ($bat -and ($bat.BatteryStatus -eq 2 -or $bat.BatteryStatus -eq 6 -or $bat.BatteryStatus -eq 7 -or $bat.BatteryStatus -eq 8)) { $true } else { $false }
    brightness = if ($br -and $null -ne $br.CurrentBrightness) { [int]$br.CurrentBrightness } else { $null }
}
$obj | ConvertTo-Json -Compress
`.trim();
        let scriptPath;
        try {
            scriptPath = writePs1('relay-sysinfo.ps1', ps);
        } catch {
            return Promise.resolve({
                ok: true,
                cpuPct: null,
                ramUsedGb: usedMemGb,
                ramTotalGb: totalMemGb,
                ramPct,
                diskFreeGb: null,
                diskTotalGb: null,
                batteryPct: null,
                batteryCharging: false,
                brightness: brightnessState.level,
                brightnessSupported: false,
                uptimeSeconds: Math.floor(os.uptime())
            });
        }

        statsInFlightPromise = new Promise((resolve) => {
            execFile(
                'powershell.exe',
                ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
                { timeout: 6000, windowsHide: true },
                (err, stdout) => {
                    statsInFlightPromise = null;
                    let parsed = {};
                    try {
                        if (stdout && stdout.trim()) parsed = JSON.parse(stdout.trim());
                    } catch { /* ignore */ }
                    const bVal = typeof parsed.brightness === 'number' ? parsed.brightness : null;
                    brightnessState = { level: bVal, supported: bVal !== null };
                    const result = {
                        ok: true,
                        cpuPct: typeof parsed.cpuPct === 'number' ? Math.max(0, Math.min(100, parsed.cpuPct)) : null,
                        ramUsedGb: usedMemGb,
                        ramTotalGb: totalMemGb,
                        ramPct,
                        diskFreeGb: typeof parsed.diskFreeGb === 'number' ? parsed.diskFreeGb : null,
                        diskTotalGb: typeof parsed.diskTotalGb === 'number' ? parsed.diskTotalGb : null,
                        batteryPct: typeof parsed.batteryPct === 'number' ? parsed.batteryPct : null,
                        batteryCharging: Boolean(parsed.batteryCharging),
                        brightness: bVal,
                        brightnessSupported: bVal !== null,
                        uptimeSeconds: Math.floor(os.uptime())
                    };
                    lastStatsResult = result;
                    lastStatsAt = Date.now();
                    resolve(result);
                }
            );
        });
        return statsInFlightPromise;
    }

    let simulatedApps = [
        { pid: 4102, name: 'chrome', title: 'YouTube — Google Chrome' },
        { pid: 5218, name: 'Spotify', title: 'Spotify Premium' },
        { pid: 6390, name: 'Code', title: 'relay — Visual Studio Code' }
    ];

    function getRunningApps() {
        if (!IS_WINDOWS) {
            return Promise.resolve({ ok: true, apps: simulatedApps, simulated: true });
        }
        if (appsBusy) {
            return Promise.resolve({ ok: false, apps: [], error: 'Refreshing app list…' });
        }
        appsBusy = true;
        const ps = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$list = @(Get-Process | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero -and $_.MainWindowTitle } |
    Select-Object @{n='pid';e={$_.Id}}, @{n='name';e={$_.ProcessName}}, @{n='title';e={$_.MainWindowTitle}})
if ($list.Count -eq 0) { '[]' } else { $list | ConvertTo-Json -Compress }
`.trim();
        let scriptPath;
        try {
            scriptPath = writePs1('relay-running-apps.ps1', ps);
        } catch {
            appsBusy = false;
            return Promise.resolve({ ok: false, apps: [], error: 'Could not read running apps.' });
        }
        return new Promise((resolve) => {
            execFile(
                'powershell.exe',
                ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
                { timeout: 6000, maxBuffer: 2 * 1024 * 1024, windowsHide: true },
                (err, stdout) => {
                    appsBusy = false;
                    if (err && !stdout) {
                        resolve({ ok: false, apps: [], error: 'Could not list running apps.' });
                        return;
                    }
                    let arr = [];
                    try {
                        const raw = String(stdout || '').trim();
                        if (raw) {
                            const data = JSON.parse(raw);
                            arr = Array.isArray(data) ? data : [data];
                        }
                    } catch { /* ignore */ }
                    const apps = arr
                        .filter((a) => a && Number.isInteger(Number(a.pid)) && a.title && !PROTECTED_PROCESSES.has(String(a.name || '').toLowerCase()))
                        .map((a) => ({
                            pid: Number(a.pid),
                            name: String(a.name || '').slice(0, 48),
                            title: String(a.title || '').slice(0, 120)
                        }));
                    resolve({ ok: true, apps });
                }
            );
        });
    }

    function manageRunningApp(pid, action) {
        const cleanPid = Number(pid);
        if (!Number.isInteger(cleanPid) || cleanPid <= 4) {
            return Promise.resolve({ ok: false, error: 'Invalid process ID.' });
        }
        if (action !== 'focus' && action !== 'close') {
            return Promise.resolve({ ok: false, error: 'Invalid app action.' });
        }
        if (!IS_WINDOWS) {
            const target = simulatedApps.find((a) => a.pid === cleanPid);
            if (!target) return Promise.resolve({ ok: false, error: 'App no longer open.' });
            if (isProtectedProcessName(target.name)) {
                return Promise.resolve({ ok: false, error: 'Protected system process cannot be closed.' });
            }
            if (action === 'close') {
                simulatedApps = simulatedApps.filter((a) => a.pid !== cleanPid);
            }
            return Promise.resolve({ ok: true, name: target.name, title: target.title, simulated: true });
        }
        const protectedListPs = Array.from(PROTECTED_PROCESSES).map((p) => `'${p}'`).join(', ');
        const ps = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class RelayWinFocus {
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
}
"@
$p = Get-Process -Id ${cleanPid} -ErrorAction Stop
if ($p.MainWindowHandle -eq [IntPtr]::Zero) { throw 'No window' }
$name = [string]$p.ProcessName
$title = [string]$p.MainWindowTitle
$protected = @(${protectedListPs})
if ('${action}' -eq 'close' -and ($protected -contains $name.ToLowerInvariant())) {
    Write-Output (@{ ok=$false; protected=$true; error='Protected system process cannot be closed.' } | ConvertTo-Json -Compress)
    exit 0
}
if ('${action}' -eq 'focus') {
    [RelayWinFocus]::ShowWindow($p.MainWindowHandle, 9) | Out-Null
    [RelayWinFocus]::SetForegroundWindow($p.MainWindowHandle) | Out-Null
} else {
    if (-not $p.CloseMainWindow()) {
        $p.Kill()
    }
}
Write-Output (@{ ok=$true; name=$name; title=$title } | ConvertTo-Json -Compress)
`.trim();
        let scriptPath;
        try {
            scriptPath = writePs1('relay-manage-app.ps1', ps);
        } catch {
            return Promise.resolve({ ok: false, error: 'Could not run app action.' });
        }
        return new Promise((resolve) => {
            execFile(
                'powershell.exe',
                ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
                { timeout: 5000, windowsHide: true },
                (err, stdout) => {
                    if (err) {
                        resolve({ ok: false, error: 'Could not update that window.' });
                        return;
                    }
                    try {
                        const parsed = JSON.parse(String(stdout || '').trim());
                        if (parsed && parsed.ok === false) {
                            resolve({ ok: false, error: parsed.error || 'Protected system process cannot be closed.' });
                            return;
                        }
                        resolve({ ok: true, name: parsed.name || 'App', title: parsed.title || '' });
                    } catch {
                        resolve({ ok: true, name: 'App', title: '' });
                    }
                }
            );
        });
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
        tapScreenNormalized,
        turnDisplayOff,
        sendText,
        sendKey,
        sendMediaAction,
        sendShortcut,
        setClipboard,
        getClipboard,
        dispatchClipboardRead,
        setBrightness,
        captureScreen,
        getSystemStats,
        getRunningApps,
        manageRunningApp,
        shutdown
    };
}

module.exports = { createWindowsController };
