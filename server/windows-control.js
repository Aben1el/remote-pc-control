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
const POWERSHELL_EXE = (() => {
    if (!IS_WINDOWS) return 'powershell.exe';
    const candidate = path.join(
        process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows',
        'System32',
        'WindowsPowerShell',
        'v1.0',
        'powershell.exe'
    );
    return fs.existsSync(candidate) ? candidate : 'powershell.exe';
})();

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
    let privacyLocked = false;
    let volumeState = { level: 50, muted: false };
    let brightnessState = { level: null, supported: !IS_WINDOWS };
    let helperReady = false;
    const pendingQueue = [];
    let screenBusy = false;
    const pendingScreenCallbacks = new Map();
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
        // Pure PowerShell + inline C# for zero-dependency CoreAudio, Win32 input, Screen Capture, and Privacy Lock
        return `
$ErrorActionPreference = 'Stop'
try {
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @"
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

public static class RelayNative {
    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int X; public int Y; }

    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT lpPoint);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
    [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
    [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

    public static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
    public const uint MOVE = 0x0001;
    public const uint LEFTDOWN = 0x0002;
    public const uint LEFTUP = 0x0004;
    public const uint RIGHTDOWN = 0x0008;
    public const uint RIGHTUP = 0x0010;
    public const uint WHEEL = 0x0800;
    public const uint KEYUP = 0x0002;
    public const uint WM_SYSCOMMAND = 0x0112;
    public const int SC_MONITORPOWER = 0xF170;
    public const int SW_SHOW = 5;
    public const uint SWP_FRAMECHANGED = 0x0020;
    public const uint SWP_SHOWWINDOW = 0x0040;

    private static readonly object StdoutLock = new object();

    public static void EmitJson(string json) {
        lock (StdoutLock) {
            Console.WriteLine(json);
            Console.Out.Flush();
        }
    }

    public static string JsonEscape(string s) {
        if (string.IsNullOrEmpty(s)) return "";
        StringBuilder sb = new StringBuilder(s.Length + 8);
        for (int i = 0; i < s.Length; i++) {
            char c = s[i];
            if (c == (char)92) { sb.Append((char)92); sb.Append((char)92); }
            else if (c == (char)34) { sb.Append((char)92); sb.Append((char)34); }
            else if (c == (char)13) continue;
            else if (c == (char)10) { sb.Append((char)92); sb.Append('n'); }
            else if (c == (char)9) { sb.Append((char)92); sb.Append('t'); }
            else if (c < (char)32) continue;
            else sb.Append(c);
        }
        return sb.ToString();
    }

    public static void WakeDisplay() {
        PostMessage((IntPtr)0xffff, WM_SYSCOMMAND, (IntPtr)SC_MONITORPOWER, (IntPtr)(-1));
        mouse_event(MOVE, 0, 0, 0, UIntPtr.Zero);
    }

    public static void DisplayOff() {
        Thread.Sleep(150);
        PostMessage((IntPtr)0xffff, WM_SYSCOMMAND, (IntPtr)SC_MONITORPOWER, (IntPtr)2);
    }

    public static string CapturePrimaryScreenBase64(out string errorMsg) {
        errorMsg = null;
        try {
            SetProcessDPIAware();
            Rectangle bounds = Screen.PrimaryScreen != null
                ? Screen.PrimaryScreen.Bounds
                : SystemInformation.VirtualScreen;
            if (bounds.Width <= 0 || bounds.Height <= 0) {
                errorMsg = "PC display is unavailable or asleep.";
                return null;
            }
            using (Bitmap bmp = new Bitmap(bounds.Width, bounds.Height, PixelFormat.Format24bppRgb)) {
                using (Graphics g = Graphics.FromImage(bmp)) {
                    g.CopyFromScreen(bounds.Left, bounds.Top, 0, 0, bounds.Size, CopyPixelOperation.SourceCopy);
                }
                int maxW = 1280;
                Bitmap targetBmp = bmp;
                Bitmap scaled = null;
                try {
                    if (bounds.Width > maxW) {
                        int newH = Math.Max(1, (int)Math.Round(bounds.Height * (maxW / (double)bounds.Width)));
                        scaled = new Bitmap(maxW, newH, PixelFormat.Format24bppRgb);
                        using (Graphics gs = Graphics.FromImage(scaled)) {
                            gs.InterpolationMode = InterpolationMode.HighQualityBicubic;
                            gs.DrawImage(bmp, 0, 0, maxW, newH);
                        }
                        targetBmp = scaled;
                    }
                    ImageCodecInfo jpegCodec = null;
                    foreach (ImageCodecInfo codec in ImageCodecInfo.GetImageEncoders()) {
                        if (string.Equals(codec.MimeType, "image/jpeg", StringComparison.OrdinalIgnoreCase)) {
                            jpegCodec = codec;
                            break;
                        }
                    }
                    using (MemoryStream ms = new MemoryStream()) {
                        if (jpegCodec != null) {
                            using (EncoderParameters encParams = new EncoderParameters(1))
                            using (EncoderParameter ep = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 70L)) {
                                encParams.Param[0] = ep;
                                targetBmp.Save(ms, jpegCodec, encParams);
                            }
                        } else {
                            targetBmp.Save(ms, ImageFormat.Png);
                        }
                        return Convert.ToBase64String(ms.ToArray());
                    }
                } finally {
                    if (scaled != null) scaled.Dispose();
                }
            }
        } catch (Exception ex) {
            string raw = ex.Message ?? "Screen capture failed.";
            if (raw.IndexOf("handle is invalid", StringComparison.OrdinalIgnoreCase) >= 0) {
                errorMsg = "Windows lock screen or sleeping display blocks capture. Unlock Windows or wake the screen first.";
            } else {
                errorMsg = raw;
            }
            return null;
        }
    }

    public static void EmitScreenCapture(string reqId) {
        string errMsg = null;
        string b64 = CapturePrimaryScreenBase64(out errMsg);
        string escReq = JsonEscape(reqId ?? "");
        if (!string.IsNullOrEmpty(b64)) {
            EmitJson("{\\"type\\":\\"screen\\",\\"reqId\\":\\"" + escReq + "\\",\\"ok\\":true,\\"b64\\":\\"" + b64 + "\\"}");
        } else {
            EmitJson("{\\"type\\":\\"screen\\",\\"reqId\\":\\"" + escReq + "\\",\\"ok\\":false,\\"error\\":\\"" + JsonEscape(errMsg ?? "Could not capture PC screen.") + "\\"}");
        }
    }

    public static void EmitClipboard(string reqId, string text) {
        EmitJson("{\\"type\\":\\"clipboard\\",\\"reqId\\":\\"" + JsonEscape(reqId ?? "") + "\\",\\"text\\":\\"" + JsonEscape(text ?? "") + "\\"}");
    }

    private static readonly object PrivacyLockObj = new object();
    private static RelayPrivacyForm ActivePrivacyForm = null;
    private static bool PrivacyCancelRequested = false;

    public static void OpenPrivacyLock() {
        lock (PrivacyLockObj) {
            PrivacyCancelRequested = false;
            if (ActivePrivacyForm != null && !ActivePrivacyForm.IsDisposed) {
                try {
                    ActivePrivacyForm.BeginInvoke((Action)(() => ActivePrivacyForm.ForceFront()));
                    EmitJson("{\\"type\\":\\"privacy\\",\\"locked\\":true}");
                    return;
                } catch {
                    ActivePrivacyForm = null;
                }
            }
        }
        Thread t = new Thread(() => {
            try {
                SetProcessDPIAware();
                Application.EnableVisualStyles();
                using (RelayPrivacyForm form = new RelayPrivacyForm()) {
                    lock (PrivacyLockObj) {
                        if (PrivacyCancelRequested) {
                            return;
                        }
                        ActivePrivacyForm = form;
                    }
                    Application.Run(form);
                }
            } catch (Exception ex) {
                EmitJson("{\\"type\\":\\"privacy\\",\\"locked\\":false,\\"error\\":\\"" + JsonEscape(ex.Message) + "\\"}");
            } finally {
                lock (PrivacyLockObj) { ActivePrivacyForm = null; }
                EmitJson("{\\"type\\":\\"privacy\\",\\"locked\\":false}");
            }
        });
        t.SetApartmentState(ApartmentState.STA);
        t.IsBackground = true;
        t.Start();
    }

    public static void ClosePrivacyLock() {
        WakeDisplay();
        RelayPrivacyForm target = null;
        lock (PrivacyLockObj) {
            PrivacyCancelRequested = true;
            if (ActivePrivacyForm != null && !ActivePrivacyForm.IsDisposed) {
                target = ActivePrivacyForm;
            }
        }
        if (target != null) {
            try {
                target.BeginInvoke((Action)(() => target.UnlockAndClose()));
                return;
            } catch {
                // fall through
            }
        }
        EmitJson("{\\"type\\":\\"privacy\\",\\"locked\\":false}");
    }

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

public sealed class RelayPrivacyForm : Form {
    private readonly Rectangle _bounds;
    private readonly float _px, _py, _pw, _ph;
    private readonly float _cardW, _cardH, _leftCardX, _rightCardX, _cardY, _splitY, _splitThickness, _totalClockW;
    private readonly GraphicsPath _leftCardPath, _rightCardPath;
    private readonly Font _digitFont, _ampmFont, _hintFont;
    private readonly SolidBrush _brushCard, _brushDigit, _brushSplit, _brushHint;
    private readonly StringFormat _sfCenter, _sfTypo;
    private readonly System.Windows.Forms.Timer _clockTimer;
    private readonly System.Windows.Forms.Timer _sleepTimer;
    private readonly System.Windows.Forms.Timer _ensureVisibleTimer;
    private string _hourStr = "";
    private string _minStr = "";
    private string _ampmStr = "";
    private bool _displayResting = false;
    private bool _cursorHidden = false;
    private Point _lastMouse;

    public RelayPrivacyForm() {
        _bounds = SystemInformation.VirtualScreen;
        Rectangle primary = Screen.PrimaryScreen != null ? Screen.PrimaryScreen.Bounds : _bounds;
        _px = primary.Left - _bounds.Left;
        _py = primary.Top - _bounds.Top;
        _pw = Math.Max(320f, primary.Width);
        _ph = Math.Max(240f, primary.Height);
        float cx = _px + (_pw / 2f);
        float cy = _py + (_ph / 2f);

        _cardW = (float)Math.Min(_pw * 0.375, _ph * 0.62);
        _cardH = _cardW * 1.03f;
        if (_cardH > (_ph * 0.72f)) {
            _cardH = _ph * 0.72f;
            _cardW = _cardH / 1.03f;
        }
        float cardGap = _cardW * 0.085f;
        float cardRadius = Math.Max(18f, _cardW * 0.095f);
        _totalClockW = (_cardW * 2f) + cardGap;
        _leftCardX = cx - (_totalClockW / 2f);
        _rightCardX = _leftCardX + _cardW + cardGap;
        _cardY = cy - (_cardH / 2f);
        _splitY = _cardY + (_cardH / 2f);
        _splitThickness = Math.Max(3f, (float)Math.Round(_cardH * 0.011));

        _leftCardPath = CreateRoundedRect(_leftCardX, _cardY, _cardW, _cardH, cardRadius);
        _rightCardPath = CreateRoundedRect(_rightCardX, _cardY, _cardW, _cardH, cardRadius);

        _digitFont = SafePickFont(new string[] { "Bahnschrift", "Franklin Gothic Demi Cond", "Arial Narrow", "Segoe UI", "Arial" }, _cardH * 0.62f, FontStyle.Bold);
        _ampmFont = SafePickFont(new string[] { "Bahnschrift", "Segoe UI", "Arial" }, Math.Max(14f, _cardH * 0.088f), FontStyle.Bold);
        _hintFont = SafePickFont(new string[] { "Segoe UI", "Arial" }, Math.Max(11f, _ph * 0.013f), FontStyle.Regular);

        _brushCard = new SolidBrush(Color.FromArgb(11, 12, 13));
        _brushDigit = new SolidBrush(Color.FromArgb(204, 206, 208));
        _brushSplit = new SolidBrush(Color.Black);
        _brushHint = new SolidBrush(Color.FromArgb(46, 50, 58));

        _sfCenter = new StringFormat(StringFormat.GenericTypographic);
        _sfCenter.Alignment = StringAlignment.Center;
        _sfCenter.LineAlignment = StringAlignment.Center;
        _sfTypo = (StringFormat)StringFormat.GenericTypographic.Clone();

        this.DoubleBuffered = true;
        this.FormBorderStyle = FormBorderStyle.None;
        this.StartPosition = FormStartPosition.Manual;
        this.Location = new Point(_bounds.Left, _bounds.Top);
        this.Size = new Size(_bounds.Width, _bounds.Height);
        this.BackColor = Color.Black;
        this.TopMost = true;
        this.ShowInTaskbar = false;
        this.KeyPreview = true;
        _lastMouse = Control.MousePosition;

        _clockTimer = new System.Windows.Forms.Timer();
        _clockTimer.Tick += (s, e) => UpdateClock();

        _sleepTimer = new System.Windows.Forms.Timer();
        _sleepTimer.Interval = 120000;
        _sleepTimer.Tick += (s, e) => {
            _sleepTimer.Stop();
            _clockTimer.Stop();
            _displayResting = true;
            RelayNative.PostMessage((IntPtr)0xffff, RelayNative.WM_SYSCOMMAND, (IntPtr)RelayNative.SC_MONITORPOWER, (IntPtr)2);
        };

        _ensureVisibleTimer = new System.Windows.Forms.Timer();
        _ensureVisibleTimer.Interval = 140;
        _ensureVisibleTimer.Tick += (s, e) => {
            _ensureVisibleTimer.Stop();
            ForceFront();
            UpdateClock();
        };

        UpdateClock();
    }

    private static Font SafePickFont(string[] candidates, float sizePx, FontStyle preferredStyle) {
        try {
            using (InstalledFontCollection ifc = new InstalledFontCollection()) {
                foreach (string name in candidates) {
                    foreach (FontFamily fam in ifc.Families) {
                        if (!string.Equals(fam.Name, name, StringComparison.OrdinalIgnoreCase)) continue;
                        float adjusted = sizePx;
                        if (string.Equals(name, "Arial Narrow", StringComparison.OrdinalIgnoreCase)) adjusted *= 1.12f;
                        else if (string.Equals(name, "Segoe UI", StringComparison.OrdinalIgnoreCase)) adjusted *= 0.90f;
                        try {
                            if (fam.IsStyleAvailable(preferredStyle)) {
                                return new Font(fam, adjusted, preferredStyle, GraphicsUnit.Pixel);
                            }
                            if (fam.IsStyleAvailable(FontStyle.Regular)) {
                                return new Font(fam, adjusted, FontStyle.Regular, GraphicsUnit.Pixel);
                            }
                        } catch {
                            // try next candidate
                        }
                    }
                }
            }
        } catch {
            // fallback below
        }
        try {
            return new Font(FontFamily.GenericSansSerif, sizePx * 0.90f, FontStyle.Regular, GraphicsUnit.Pixel);
        } catch {
            return (Font)SystemFonts.DefaultFont.Clone();
        }
    }

    private static GraphicsPath CreateRoundedRect(float x, float y, float w, float h, float r) {
        GraphicsPath path = new GraphicsPath();
        float d = r * 2f;
        path.AddArc(x, y, d, d, 180f, 90f);
        path.AddArc(x + w - d, y, d, d, 270f, 90f);
        path.AddArc(x + w - d, y + h - d, d, d, 0f, 90f);
        path.AddArc(x, y + h - d, d, d, 90f, 90f);
        path.CloseFigure();
        return path;
    }

    private void UpdateClock() {
        DateTime now = DateTime.Now;
        _hourStr = now.ToString("h", CultureInfo.InvariantCulture);
        _minStr = now.ToString("mm", CultureInfo.InvariantCulture);
        _ampmStr = now.ToString("tt", CultureInfo.InvariantCulture).ToUpperInvariant();
        int msToNext = ((60 - now.Second) * 1000) - now.Millisecond + 180;
        if (msToNext < 1000) msToNext = 60000;
        _clockTimer.Interval = msToNext;
        this.Invalidate();
    }

    private void ResetDisplayRest() {
        _sleepTimer.Stop();
        _displayResting = false;
        RelayNative.WakeDisplay();
        UpdateClock();
        _clockTimer.Start();
        _sleepTimer.Start();
    }

    public void ForceFront() {
        if (this.IsDisposed) return;
        this.WindowState = FormWindowState.Normal;
        this.Location = new Point(_bounds.Left, _bounds.Top);
        this.Size = new Size(_bounds.Width, _bounds.Height);
        this.TopMost = false;
        this.TopMost = true;
        RelayNative.ShowWindow(this.Handle, RelayNative.SW_SHOW);
        RelayNative.SetWindowPos(
            this.Handle,
            RelayNative.HWND_TOPMOST,
            _bounds.Left,
            _bounds.Top,
            _bounds.Width,
            _bounds.Height,
            RelayNative.SWP_FRAMECHANGED | RelayNative.SWP_SHOWWINDOW
        );
        RelayNative.SetForegroundWindow(this.Handle);
        this.BringToFront();
        this.Activate();
    }

    public void UnlockAndClose() {
        _clockTimer.Stop();
        _sleepTimer.Stop();
        _ensureVisibleTimer.Stop();
        if (_cursorHidden) {
            try { Cursor.Show(); } catch { }
            _cursorHidden = false;
        }
        this.Close();
    }

    protected override void OnShown(EventArgs e) {
        base.OnShown(e);
        if (!_cursorHidden) {
            try { Cursor.Hide(); _cursorHidden = true; } catch { }
        }
        ForceFront();
        _clockTimer.Start();
        _sleepTimer.Start();
        _ensureVisibleTimer.Start();
        RelayNative.EmitJson("{\\"type\\":\\"privacy\\",\\"locked\\":true}");
    }

    protected override void OnPaint(PaintEventArgs e) {
        Graphics g = e.Graphics;
        g.Clear(Color.Black);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;

        g.FillPath(_brushCard, _leftCardPath);
        g.FillPath(_brushCard, _rightCardPath);

        float numOffsetY = _cardH * 0.025f;
        RectangleF leftRect = new RectangleF(_leftCardX, _cardY + numOffsetY, _cardW, _cardH);
        RectangleF rightRect = new RectangleF(_rightCardX, _cardY + numOffsetY, _cardW, _cardH);

        g.DrawString(_hourStr, _digitFont, _brushDigit, leftRect, _sfCenter);
        g.DrawString(_minStr, _digitFont, _brushDigit, rightRect, _sfCenter);

        float ampmX = _leftCardX + (_cardW * 0.068f);
        float ampmY = _cardY + (_cardH * 0.095f);
        g.DrawString(_ampmStr, _ampmFont, _brushDigit, ampmX, ampmY, _sfTypo);

        float creaseY = _splitY - (_splitThickness / 2f);
        g.FillRectangle(_brushSplit, _leftCardX, creaseY, _totalClockW, _splitThickness);

        RectangleF hintRect = new RectangleF(_px, _py + _ph - (_ph * 0.055f), _pw, _ph * 0.036f);
        g.DrawString("Unlock from Relay  |  Ctrl + Alt + Shift + U", _hintFont, _brushHint, hintRect, _sfCenter);
    }

    protected override void OnKeyDown(KeyEventArgs e) {
        if (e.Control && e.Alt && e.Shift && e.KeyCode == Keys.U) {
            UnlockAndClose();
            return;
        }
        e.Handled = true;
        if (_displayResting) ResetDisplayRest();
    }

    protected override void OnMouseMove(MouseEventArgs e) {
        Point cur = Control.MousePosition;
        if (Math.Abs(cur.X - _lastMouse.X) > 6 || Math.Abs(cur.Y - _lastMouse.Y) > 6) {
            _lastMouse = cur;
            if (_displayResting) ResetDisplayRest();
        }
    }

    protected override void OnFormClosing(FormClosingEventArgs e) {
        _clockTimer.Stop();
        _sleepTimer.Stop();
        _ensureVisibleTimer.Stop();
        if (_cursorHidden) {
            try { Cursor.Show(); } catch { }
            _cursorHidden = false;
        }
        _digitFont.Dispose(); _ampmFont.Dispose(); _hintFont.Dispose();
        _brushCard.Dispose(); _brushDigit.Dispose(); _brushSplit.Dispose(); _brushHint.Dispose();
        _leftCardPath.Dispose(); _rightCardPath.Dispose();
        _sfCenter.Dispose(); _sfTypo.Dispose();
        base.OnFormClosing(e);
    }
}
"@
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
$ErrorActionPreference = 'SilentlyContinue'
[RelayNative]::SetProcessDPIAware() | Out-Null
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[RelayNative]::EmitJson('{"type":"ready"}')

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
                [RelayNative]::EmitJson((@{ type='vol'; level=$lvl; muted=$mut } | ConvertTo-Json -Compress))
            }
            'vol_set' {
                $target = [float]([double]$msg.level / 100.0)
                [RelayNative]::SetVolume($target)
                $lvl = [math]::Round([RelayNative]::GetVolume() * 100)
                $mut = [RelayNative]::GetMute()
                [RelayNative]::EmitJson((@{ type='vol'; level=$lvl; muted=$mut } | ConvertTo-Json -Compress))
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
                [RelayNative]::EmitJson((@{ type='vol'; level=$lvl; muted=$mut } | ConvertTo-Json -Compress))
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
                [RelayNative]::WakeDisplay()
            }
            'display_off' {
                [RelayNative]::DisplayOff()
            }
            'privacy_lock' {
                [RelayNative]::OpenPrivacyLock()
            }
            'privacy_unlock' {
                [RelayNative]::ClosePrivacyLock()
            }
            'screen_capture' {
                [RelayNative]::EmitScreenCapture([string]$msg.reqId)
            }
            'screen_tap' {
                $bounds = if ([System.Windows.Forms.Screen]::PrimaryScreen) { [System.Windows.Forms.Screen]::PrimaryScreen.Bounds } else { [System.Windows.Forms.SystemInformation]::VirtualScreen }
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
                [RelayNative]::EmitClipboard([string]$msg.reqId, $clipText)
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
                POWERSHELL_EXE,
                ['-STA', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helperPath],
                { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }
            );
        } catch (err) {
            console.error(`[WinHelper] failed to start: ${err.message}`);
            helperProc = null;
            return false;
        }

        let lastHelperError = '';
        if (helperProc.stderr) {
            helperProc.stderr.on('data', (chunk) => {
                const msg = chunk.toString().trim();
                if (msg) {
                    lastHelperError = msg.split(/\r?\n/)[0].slice(0, 180);
                    console.error(`[WinHelper] ${msg}`);
                }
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
                } else if (msg.type === 'privacy') {
                    setPrivacyState(Boolean(msg.locked));
                    if (msg.error && typeof onPrivacyError === 'function') {
                        onPrivacyError(`Privacy Lock could not open (${msg.error})`);
                    }
                } else if (msg.type === 'screen') {
                    const cb = msg.reqId ? pendingScreenCallbacks.get(msg.reqId) : null;
                    if (cb) {
                        pendingScreenCallbacks.delete(msg.reqId);
                        cb(msg);
                    }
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
            const hadPrivacyPending = privacyLocked || pendingQueue.some((q) => q && q.cmd === 'privacy_lock');
            pendingQueue.length = 0;
            helperProc = null;
            helperReady = false;
            screenBusy = false;
            setPrivacyState(false);
            if (hadPrivacyPending && lastHelperError && typeof onPrivacyError === 'function') {
                onPrivacyError(`Privacy Lock failed (${lastHelperError})`);
            }
            for (const [reqId, cb] of pendingClipboardCallbacks.entries()) {
                pendingClipboardCallbacks.delete(reqId);
                try { cb(''); } catch { /* ignore */ }
            }
            const exitReason = lastHelperError
                ? `Windows helper error: ${lastHelperError}`
                : 'Windows helper exited — tap Refresh to try again.';
            for (const [reqId, cb] of pendingScreenCallbacks.entries()) {
                pendingScreenCallbacks.delete(reqId);
                try { cb({ ok: false, error: exitReason }); } catch { /* ignore */ }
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

    function lockPrivacy() {
        if (!IS_WINDOWS) {
            setPrivacyState(true);
            return { ok: true, locked: true, simulated: true };
        }
        const ok = sendHelperCommand({ cmd: 'privacy_lock' });
        if (!ok) {
            return { ok: false, locked: false, error: 'Windows helper is unavailable.' };
        }
        setPrivacyState(true);
        return { ok: true, locked: true };
    }

    function unlockPrivacy() {
        if (!IS_WINDOWS) {
            setPrivacyState(false);
            return { ok: true, locked: false, simulated: true };
        }
        const ok = sendHelperCommand({ cmd: 'privacy_unlock' });
        if (!ok) {
            sendHelperCommand({ cmd: 'wake_display' });
        }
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
                    POWERSHELL_EXE,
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
        const reqId = `scr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        return new Promise((resolve) => {
            const timer = setTimeout(() => {
                pendingScreenCallbacks.delete(reqId);
                screenBusy = false;
                resolve({ ok: false, error: 'PC screen capture timed out — try again.' });
            }, 14000);
            pendingScreenCallbacks.set(reqId, (msg) => {
                clearTimeout(timer);
                screenBusy = false;
                if (msg && msg.ok && msg.b64) {
                    resolve({
                        ok: true,
                        imageDataUrl: `data:image/jpeg;base64,${msg.b64}`,
                        capturedAt: new Date().toISOString()
                    });
                } else {
                    resolve({
                        ok: false,
                        error: (msg && msg.error) ? msg.error : 'Could not capture PC screen.'
                    });
                }
            });
            const sent = sendHelperCommand({ cmd: 'screen_capture', reqId });
            if (!sent) {
                clearTimeout(timer);
                pendingScreenCallbacks.delete(reqId);
                screenBusy = false;
                resolve({ ok: false, error: 'Windows helper is unavailable.' });
            }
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
                POWERSHELL_EXE,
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
                POWERSHELL_EXE,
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
                POWERSHELL_EXE,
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
        if (helperProc && !helperProc.killed) {
            try { helperProc.kill(); } catch { /* ignore */ }
        }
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
