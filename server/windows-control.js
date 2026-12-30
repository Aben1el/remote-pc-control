// Persistent Windows helper for Privacy Lock, CoreAudio Volume, and Touchpad/Keyboard input
const { spawn } = require('child_process');
const readline = require('readline');

const IS_WINDOWS = process.platform === 'win32';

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

function createWindowsController({ onVolumeChange, onPrivacyChange }) {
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

    public const uint LEFTDOWN = 0x0002;
    public const uint LEFTUP = 0x0004;
    public const uint RIGHTDOWN = 0x0008;
    public const uint RIGHTUP = 0x0010;
    public const uint WHEEL = 0x0800;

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
            helperProc = spawn(
                'powershell.exe',
                ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-Command', buildHelperScript()],
                { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }
            );
        } catch (err) {
            console.error(`Windows helper failed to start: ${err.message}`);
            helperProc = null;
            return false;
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
        // Full-screen borderless obsidian privacy lock across all monitors with local escape Ctrl+Alt+Shift+U
        return `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
[System.Windows.Forms.Cursor]::Hide()

$bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen
$form = New-Object System.Windows.Forms.Form
$form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
$form.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
$form.Location = New-Object System.Drawing.Point($bounds.Left, $bounds.Top)
$form.Size = New-Object System.Drawing.Size($bounds.Width, $bounds.Height)
$form.BackColor = [System.Drawing.Color]::FromArgb(5, 6, 8)
$form.TopMost = $true
$form.ShowInTaskbar = $false
$form.KeyPreview = $true

$primary = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$cx = ($primary.Left - $bounds.Left) + [int]($primary.Width / 2)
$cy = ($primary.Top - $bounds.Top) + [int]($primary.Height / 2)

$clock = New-Object System.Windows.Forms.Label
$clock.Font = New-Object System.Drawing.Font('Segoe UI', 56, [System.Drawing.FontStyle]::Regular)
$clock.ForeColor = [System.Drawing.Color]::FromArgb(245, 247, 250)
$clock.AutoSize = $false
$clock.TextAlign = [System.Drawing.ContentAlignment]::MiddleCenter
$clock.Size = New-Object System.Drawing.Size(520, 100)
$clock.Location = New-Object System.Drawing.Point(($cx - 260), ($cy - 88))
$clock.Text = (Get-Date).ToString('HH:mm')
$form.Controls.Add($clock)

$title = New-Object System.Windows.Forms.Label
$title.Font = New-Object System.Drawing.Font('Segoe UI', 14, [System.Drawing.FontStyle]::Regular)
$title.ForeColor = [System.Drawing.Color]::FromArgb(148, 163, 184)
$title.AutoSize = $false
$title.TextAlign = [System.Drawing.ContentAlignment]::MiddleCenter
$title.Size = New-Object System.Drawing.Size(420, 34)
$title.Location = New-Object System.Drawing.Point(($cx - 210), ($cy + 16))
$title.Text = 'Locked with Relay'
$form.Controls.Add($title)

$hint = New-Object System.Windows.Forms.Label
$hint.Font = New-Object System.Drawing.Font('Segoe UI', 10, [System.Drawing.FontStyle]::Regular)
$hint.ForeColor = [System.Drawing.Color]::FromArgb(71, 85, 105)
$hint.AutoSize = $false
$hint.TextAlign = [System.Drawing.ContentAlignment]::MiddleCenter
$hint.Size = New-Object System.Drawing.Size(520, 28)
$hint.Location = New-Object System.Drawing.Point(($cx - 260), (($primary.Top - $bounds.Top) + $primary.Height - 54))
$hint.Text = 'Unlock from your phone  ·  Emergency exit: Ctrl + Alt + Shift + U'
$form.Controls.Add($hint)

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 5000
$timer.Add_Tick({
    $clock.Text = (Get-Date).ToString('HH:mm')
    $form.TopMost = $true
    $form.Activate()
})
$timer.Start()

$form.Add_KeyDown({
    param($s, $e)
    if ($e.Control -and $e.Alt -and $e.Shift -and $e.KeyCode -eq [System.Windows.Forms.Keys]::U) {
        $timer.Stop()
        [System.Windows.Forms.Cursor]::Show()
        $form.Close()
    } else {
        $e.Handled = $true
    }
})

$form.Add_FormClosing({
    param($s, $e)
    $timer.Stop()
    [System.Windows.Forms.Cursor]::Show()
})

$form.Add_Shown({
    $form.Activate()
})

[void]$form.ShowDialog()
`.trim();
    }

    function lockPrivacy() {
        if (!IS_WINDOWS) {
            setPrivacyState(true);
            return { ok: true, locked: true, simulated: true };
        }
        if (privacyProc && !privacyProc.killed) {
            setPrivacyState(true);
            return { ok: true, locked: true };
        }
        try {
            privacyProc = spawn(
                'powershell.exe',
                ['-STA', '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-Command', buildPrivacyOverlayScript()],
                { stdio: 'ignore', windowsHide: true }
            );
            setPrivacyState(true);
            privacyProc.on('exit', () => {
                privacyProc = null;
                setPrivacyState(false);
            });
            privacyProc.on('error', () => {
                privacyProc = null;
                setPrivacyState(false);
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
