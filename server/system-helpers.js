// Pure validation, permission, and formatting helpers for Relay system features

const SLEEP_TIMER_ACTIONS = new Set(['sleep', 'lock', 'privacy_lock', 'display_off', 'restart', 'shutdown']);
const MEDIA_ACTIONS = new Set(['play_pause', 'next', 'prev']);
const SHORTCUT_NAMES = new Set(['desktop', 'alttab', 'taskview', 'paste', 'undo', 'screenshot']);
const PROTECTED_PROCESSES = new Set([
    'idle', 'system', 'registry', 'smss', 'csrss', 'wininit', 'services',
    'lsass', 'svchost', 'dwm', 'winlogon', 'fontdrvhost', 'explorer', 'node'
]);

function clampPercentage(value, fallback = 0) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.min(100, Math.round(n)));
}

function normalizeSleepTimerRequest(payload, permissions = {}) {
    if (!payload || typeof payload !== 'object') {
        return { ok: false, error: 'Invalid timer payload.' };
    }
    const rawMinutes = Number(payload.minutes);
    if (!Number.isFinite(rawMinutes)) {
        return { ok: false, error: 'Enter a valid number of minutes.' };
    }
    const minutes = Math.round(rawMinutes);
    if (minutes <= 0) {
        return { ok: true, cancel: true, minutes: 0, action: null };
    }
    if (minutes > 480) {
        return { ok: false, error: 'Maximum timer duration is 8 hours (480 minutes).' };
    }

    const rawAction = String(payload.action || 'sleep').toLowerCase();
    const action = rawAction === 'shut_down' ? 'shutdown' : rawAction;
    if (!SLEEP_TIMER_ACTIONS.has(action)) {
        return { ok: false, error: 'Unsupported timer action.' };
    }

    if (action === 'shutdown' || action === 'restart') {
        if (!permissions.canShutdown) {
            return { ok: false, denied: true, error: 'Your role does not have permission to schedule Shut Down or Restart.' };
        }
    } else if (!permissions.canLockSleep) {
        return { ok: false, denied: true, error: 'Your role does not have permission to schedule Sleep, Lock, Screen Off, or Privacy Lock.' };
    }

    return { ok: true, cancel: false, minutes, action };
}

function buildSleepTimerPayload(timerState, nowMs = Date.now()) {
    if (!timerState || !timerState.endsAtMs || !timerState.action) {
        return {
            active: false,
            endsAt: null,
            action: null,
            setBy: null,
            remainingSeconds: 0
        };
    }
    const remainingMs = timerState.endsAtMs - nowMs;
    if (remainingMs <= 0) {
        return {
            active: false,
            endsAt: null,
            action: null,
            setBy: null,
            remainingSeconds: 0
        };
    }
    return {
        active: true,
        endsAt: new Date(timerState.endsAtMs).toISOString(),
        action: timerState.action,
        setBy: timerState.setBy || null,
        remainingSeconds: Math.ceil(remainingMs / 1000)
    };
}

function sanitizeMediaAction(action) {
    const clean = String(action || '').trim().toLowerCase();
    return MEDIA_ACTIONS.has(clean) ? clean : null;
}

function sanitizeShortcutName(name) {
    const clean = String(name || '').trim().toLowerCase();
    return SHORTCUT_NAMES.has(clean) ? clean : null;
}

const DANGEROUS_SHELL_CHARS = /[&|;^<>"'`$%\r\n]/;

function normalizeSafeHttpUrl(rawInput) {
    const trimmed = String(rawInput || '').trim();
    if (!trimmed || trimmed.length > 1000 || /\s/.test(trimmed) || /[\r\n\0"'`<>]/.test(trimmed)) return null;

    let candidate = trimmed;
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
        if (!candidate.includes('.') && !/^localhost(:\d+)?(\/|$)/i.test(candidate)) {
            return null;
        }
        candidate = `https://${candidate}`;
    }

    try {
        const parsed = new URL(candidate);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return null;
        }
        if (!parsed.hostname) return null;
        return parsed.toString();
    } catch {
        return null;
    }
}

function isSafeLaunchTarget(target) {
    if (typeof target !== 'string') return false;
    const trimmed = target.trim();
    if (!trimmed || trimmed.length > 320 || /[\r\n\0]/.test(trimmed)) return false;

    // Explicit HTTP/HTTPS URLs: validate via URL parser (allows '&' and '=' in query strings)
    if (/^https?:\/\//i.test(trimmed)) {
        if (/\s/.test(trimmed) || /["'`<>]/.test(trimmed)) return false;
        try {
            const url = new URL(trimmed);
            return (url.protocol === 'http:' || url.protocol === 'https:') && Boolean(url.hostname);
        } catch {
            return false;
        }
    }

    if (DANGEROUS_SHELL_CHARS.test(trimmed)) return false;

    // Allow Microsoft Store / Start Menu AppsFolder launch URIs
    if (/^shell:AppsFolder\\[a-zA-Z0-9._\-!{}:\\/ ()]+$/i.test(trimmed)) {
        return true;
    }
    // Reject unsafe URI schemes (only allow http/https, shell:AppsFolder, ms-settings, and drive paths like C:\)
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !/^[a-zA-Z]:[\\/]/.test(trimmed) && !/^ms-settings:/i.test(trimmed)) {
        return false;
    }
    return /^[a-zA-Z0-9._\-:\\/ ()+']+$/i.test(trimmed);
}

function isLoopbackIp(ip) {
    if (typeof ip !== 'string') return false;
    const clean = ip.trim().toLowerCase().replace(/^::ffff:/, '');
    return clean === '127.0.0.1' || clean === '::1' || clean === 'localhost';
}

function isLocalAdminRequest({ remoteAddress, forwardedFor } = {}) {
    if (forwardedFor && String(forwardedFor).trim()) {
        return false;
    }
    return isLoopbackIp(remoteAddress);
}

function shouldPersistLastSeen(lastSavedMs, nowMs = Date.now(), intervalMs = 30000) {
    const prev = Number(lastSavedMs) || 0;
    return !prev || (nowMs - prev) >= intervalMs;
}

function computeScreenTapCoords(nx, ny, width, height, offsetX = 0, offsetY = 0) {
    const w = Math.max(1, Number(width) || 0);
    const h = Math.max(1, Number(height) || 0);
    const cx = Math.max(0, Math.min(1, Number(nx)));
    const cy = Math.max(0, Math.min(1, Number(ny)));
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) return null;
    const x = Math.round(offsetX + cx * Math.max(0, w - 1));
    const y = Math.round(offsetY + cy * Math.max(0, h - 1));
    return { x, y, nx: cx, ny: cy };
}

function isProtectedProcessName(name) {
    return PROTECTED_PROCESSES.has(String(name || '').trim().toLowerCase());
}

function isValidAppPid(pid) {
    const n = Number(pid);
    return Number.isInteger(n) && n > 4;
}

function formatCountdown(totalSeconds) {
    const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    const pad = (n) => String(n).padStart(2, '0');
    if (hrs > 0) return `${hrs}:${pad(mins)}:${pad(secs)}`;
    return `${mins}:${pad(secs)}`;
}

function formatUptimeShort(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (d > 0) return `${d}d ${h}h`;
    if (h > 0) return `${h}h ${m}m`;
    if (m > 0) return `${m}m`;
    return `${s}s`;
}

function formatSystemVitalsParts(stats) {
    if (!stats || !stats.ok) return [];
    const parts = [];
    if (typeof stats.cpuPct === 'number') parts.push(`CPU ${stats.cpuPct}%`);
    if (typeof stats.ramUsedGb === 'number' && typeof stats.ramTotalGb === 'number') {
        parts.push(`RAM ${stats.ramUsedGb}/${stats.ramTotalGb} GB`);
    }
    if (typeof stats.diskFreeGb === 'number') parts.push(`C: ${stats.diskFreeGb} GB free`);
    if (typeof stats.batteryPct === 'number') {
        parts.push(`Bat ${stats.batteryPct}%${stats.batteryCharging ? ' +' : ''}`);
    }
    if (typeof stats.uptimeSeconds === 'number') {
        parts.push(`Up ${formatUptimeShort(stats.uptimeSeconds)}`);
    }
    return parts;
}

module.exports = {
    PROTECTED_PROCESSES,
    clampPercentage,
    normalizeSleepTimerRequest,
    buildSleepTimerPayload,
    sanitizeMediaAction,
    sanitizeShortcutName,
    normalizeSafeHttpUrl,
    isSafeLaunchTarget,
    isLoopbackIp,
    isLocalAdminRequest,
    shouldPersistLastSeen,
    computeScreenTapCoords,
    isProtectedProcessName,
    isValidAppPid,
    formatCountdown,
    formatUptimeShort,
    formatSystemVitalsParts
};
