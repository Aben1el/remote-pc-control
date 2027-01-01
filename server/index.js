// FILE PATH: server/index.js
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { createWindowsController } = require('./windows-control');
const {
    clampPercentage,
    normalizeSleepTimerRequest,
    buildSleepTimerPayload,
    sanitizeMediaAction,
    sanitizeShortcutName,
    normalizeSafeHttpUrl,
    isSafeLaunchTarget,
    isLocalAdminRequest,
    shouldPersistLastSeen,
    isValidAppPid
} = require('./system-helpers');

const app = express();
app.set('trust proxy', 1); // Accurate client IPs behind Cloudflare Tunnel, ngrok, etc.
const server = http.createServer(app);

function isTailscaleIp(ip) {
    return /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip || '');
}

function normalizePublicUrl(raw) {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim().replace(/\/+$/, '');
    if (!trimmed) return null;
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
        return parsed.origin;
    } catch {
        return null;
    }
}

function isAllowedOrigin(origin, reqHost, forwardedHost) {
    if (!origin) return true; // native mobile apps, curl, same-origin
    if (origin === 'null') return true; // file:// WebView
    try {
        const parsed = new URL(origin);
        const host = parsed.hostname.toLowerCase();
        const originHostPort = parsed.host.toLowerCase();

        // Same-origin check against Host and reverse-proxy X-Forwarded-Host
        const candidateHosts = [];
        if (reqHost) candidateHosts.push(String(reqHost).trim().toLowerCase());
        if (forwardedHost) {
            String(forwardedHost)
                .split(',')
                .map((h) => h.trim().toLowerCase())
                .filter(Boolean)
                .forEach((h) => candidateHosts.push(h));
        }
        if (candidateHosts.includes(originHostPort) || candidateHosts.includes(host)) {
            return true;
        }
        if (
            host === 'localhost' ||
            host === '127.0.0.1' ||
            host === '::1' ||
            host === 'appassets.androidplatform.net' ||
            host === os.hostname().toLowerCase() ||
            host.endsWith('.local') ||
            host.endsWith('.ts.net') ||
            parsed.protocol === 'capacitor:' ||
            parsed.protocol === 'ionic:'
        ) {
            return true;
        }
        // Allow private LAN IPv4 (Wi-Fi / Ethernet) and Tailscale 100.64.0.0/10
        if (/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(host) || isTailscaleIp(host)) {
            return true;
        }
        // Allow platform APP_URL if set (e.g. cloud preview / hosted tunnel)
        if (process.env.APP_URL) {
            const envNorm = normalizePublicUrl(process.env.APP_URL);
            if (envNorm && parsed.origin.toLowerCase() === envNorm.toLowerCase()) {
                return true;
            }
        }
        // Allow configured remote / tunnel publicUrl origin
        const cfg = fs.existsSync(configFile) ? readJsonSafe(configFile, null) : null;
        if (cfg && cfg.publicUrl) {
            const norm = normalizePublicUrl(cfg.publicUrl);
            if (norm && parsed.origin.toLowerCase() === norm.toLowerCase()) {
                return true;
            }
        }
        return false;
    } catch {
        return false;
    }
}

const io = new Server(server, {
    allowRequest: (req, callback) => {
        const origin = req.headers.origin;
        const allowed = isAllowedOrigin(origin, req.headers.host, req.headers['x-forwarded-host']);
        callback(null, allowed);
    },
    cors: {
        origin: true,
        methods: ['GET', 'POST']
    },
    pingTimeout: 20000,
    pingInterval: 10000
});

const PORT = Number(process.env.PORT) || 3000;
const IS_WINDOWS = process.platform === 'win32';
const isPackaged = typeof process.pkg !== 'undefined';
const baseDir = isPackaged ? path.dirname(process.execPath) : path.join(__dirname, '..');
const publicDir = path.join(baseDir, 'public');
const configFile = path.join(baseDir, 'config.json');
const pairedDevicesFile = path.join(baseDir, 'paired_devices.json');
const windowsBackupDir = IS_WINDOWS && process.env.APPDATA ? path.join(process.env.APPDATA, 'Relay') : null;
const pairedDevicesBackupFile = windowsBackupDir ? path.join(windowsBackupDir, 'paired_devices.json') : null;
const legacyWorkspacesFile = path.join(__dirname, 'workspaces.json');

const APP_VERSION = '2.0.0';
const MAX_ACTIVITY_LOG = 80;
const MAX_PAIR_ATTEMPTS = 5;
const PAIR_LOCKOUT_MS = 60 * 1000;
const ADMIN_SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const LAUNCH_COOLDOWN_MS = 1000;
const POWER_COOLDOWN_MS = 1500;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const VALID_ROLES = new Set(['owner', 'member', 'guest']);

const DEFAULT_SHARED_WORKSPACES = {
    WORK: [
        'https://github.com',
        'https://mail.google.com',
        'https://calendar.google.com'
    ],
    MEDIA: [
        'https://open.spotify.com',
        'https://www.youtube.com'
    ],
    GAMING: [
        'steam',
        'discord'
    ],
    FOCUS: [
        'notepad',
        'wt'
    ]
};

const ROLE_PRESETS = {
    owner: {
        canLockSleep: true,
        canShutdown: true,
        canEditOwnWorkspaces: true,
        canEditSharedWorkspaces: true,
        canViewShared: true
    },
    member: {
        canLockSleep: true,
        canShutdown: false,
        canEditOwnWorkspaces: true,
        canEditSharedWorkspaces: false,
        canViewShared: true
    },
    guest: {
        canLockSleep: false,
        canShutdown: false,
        canEditOwnWorkspaces: false,
        canEditSharedWorkspaces: false,
        canViewShared: true
    }
};

// Runtime state
let pairingCode = generatePairingCode();
const activeDeviceSockets = new Map(); // deviceId -> Set<socketId>
const adminSessions = new Map(); // sessionToken -> expiresAtMs
const pairAttemptsByIp = new Map(); // ip -> { count, lockedUntil }
const socketLastLaunch = new Map(); // socketId -> timestamp
const socketLastPower = new Map(); // socketId -> timestamp
const lastSeenSavedAt = new Map(); // token -> timestamp
const serverStartTime = Date.now();

// --- File & JSON Helpers ---
function writeJsonAtomic(filePath, data) {
    const tmpPath = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
}

function readJsonSafe(filePath, fallback) {
    if (!fs.existsSync(filePath)) return fallback;
    try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : fallback;
    } catch (error) {
        console.error(`Failed to read ${path.basename(filePath)}: ${error.message}`);
        return fallback;
    }
}

function loadLegacyWorkspaces() {
    const legacy = readJsonSafe(legacyWorkspacesFile, null);
    const cleaned = legacy ? sanitizeWorkspaces(legacy) : null;
    return cleaned && Object.keys(cleaned).length > 0 ? cleaned : cloneObj(DEFAULT_SHARED_WORKSPACES);
}

function cloneObj(value) {
    return JSON.parse(JSON.stringify(value));
}

function defaultConfig() {
    return {
        pcName: os.hostname() || 'Windows PC',
        defaultRole: 'member',
        pairingEnabled: true,
        rotateCodeOnPair: false,
        embedCodeInQr: true,
        autoStart: true,
        selectedIp: null,
        publicUrl: null,
        wolMac: null,
        adminPasswordHash: null,
        sharedWorkspaces: loadLegacyWorkspaces(),
        activityLog: []
    };
}

function loadConfig() {
    const defaults = defaultConfig();
    if (!fs.existsSync(configFile)) {
        writeJsonAtomic(configFile, defaults);
        return defaults;
    }
    const raw = readJsonSafe(configFile, defaults);
    return {
        pcName: typeof raw.pcName === 'string' && raw.pcName.trim() ? raw.pcName.trim().slice(0, 48) : defaults.pcName,
        defaultRole: VALID_ROLES.has(raw.defaultRole) ? raw.defaultRole : 'member',
        pairingEnabled: typeof raw.pairingEnabled === 'boolean' ? raw.pairingEnabled : true,
        rotateCodeOnPair: Boolean(raw.rotateCodeOnPair),
        embedCodeInQr: typeof raw.embedCodeInQr === 'boolean' ? raw.embedCodeInQr : true,
        autoStart: typeof raw.autoStart === 'boolean' ? raw.autoStart : defaults.autoStart,
        selectedIp: typeof raw.selectedIp === 'string' && raw.selectedIp.trim() ? raw.selectedIp.trim() : null,
        publicUrl: normalizePublicUrl(raw.publicUrl),
        wolMac: normalizeMac(raw.wolMac),
        adminPasswordHash: typeof raw.adminPasswordHash === 'string' && raw.adminPasswordHash.includes(':') ? raw.adminPasswordHash : null,
        sharedWorkspaces: sanitizeWorkspaces(raw.sharedWorkspaces) || cloneObj(DEFAULT_SHARED_WORKSPACES),
        activityLog: Array.isArray(raw.activityLog) ? raw.activityLog.slice(0, MAX_ACTIVITY_LOG) : []
    };
}

function saveConfig(cfg) {
    writeJsonAtomic(configFile, cfg);
}

function normalizePermissions(role, perms) {
    const base = ROLE_PRESETS[VALID_ROLES.has(role) ? role : 'member'];
    if (!perms || typeof perms !== 'object') return { ...base };
    return {
        canLockSleep: typeof perms.canLockSleep === 'boolean' ? perms.canLockSleep : base.canLockSleep,
        canShutdown: typeof perms.canShutdown === 'boolean' ? perms.canShutdown : base.canShutdown,
        canEditOwnWorkspaces: typeof perms.canEditOwnWorkspaces === 'boolean' ? perms.canEditOwnWorkspaces : base.canEditOwnWorkspaces,
        canEditSharedWorkspaces: typeof perms.canEditSharedWorkspaces === 'boolean' ? perms.canEditSharedWorkspaces : base.canEditSharedWorkspaces,
        canViewShared: typeof perms.canViewShared === 'boolean' ? perms.canViewShared : base.canViewShared
    };
}

function loadPairedDevices() {
    const localExists = fs.existsSync(pairedDevicesFile);
    let raw = localExists ? readJsonSafe(pairedDevicesFile, {}) : {};
    let mutated = !localExists;

    if (Object.keys(raw).length === 0 && pairedDevicesBackupFile && fs.existsSync(pairedDevicesBackupFile)) {
        const backupRaw = readJsonSafe(pairedDevicesBackupFile, {});
        if (Object.keys(backupRaw).length > 0) {
            raw = backupRaw;
            mutated = true;
        }
    }

    if (Object.keys(raw).length === 0) {
        if (!localExists) writeJsonAtomic(pairedDevicesFile, {});
        return {};
    }

    const normalized = {};

    for (const [token, info] of Object.entries(raw)) {
        if (!token || FORBIDDEN_KEYS.has(token) || !info || typeof info !== 'object') {
            mutated = true;
            continue;
        }
        const role = VALID_ROLES.has(info.role) ? info.role : 'member';
        const id = typeof info.id === 'string' && info.id.startsWith('dev_')
            ? info.id
            : `dev_${crypto.createHash('sha256').update(token).digest('hex').slice(0, 10)}`;
        if (!info.id || !info.role || !info.permissions || !info.name) {
            mutated = true;
        }
        normalized[token] = {
            id,
            name: typeof info.name === 'string' && info.name.trim() ? info.name.trim().slice(0, 40) : `Device ${id.slice(-4)}`,
            userAgent: typeof info.userAgent === 'string' ? info.userAgent.slice(0, 80) : 'Browser',
            role,
            permissions: normalizePermissions(role, info.permissions),
            connectedAt: info.connectedAt || new Date().toISOString(),
            lastSeen: info.lastSeen || info.connectedAt || new Date().toISOString(),
            workspaces: sanitizeWorkspaces(info.workspaces) || {}
        };
    }

    if (mutated) {
        savePairedDevices(normalized);
    }
    return normalized;
}

function savePairedDevices(devices) {
    writeJsonAtomic(pairedDevicesFile, devices);
    if (pairedDevicesBackupFile && windowsBackupDir) {
        try {
            if (!fs.existsSync(windowsBackupDir)) {
                fs.mkdirSync(windowsBackupDir, { recursive: true });
            }
            writeJsonAtomic(pairedDevicesBackupFile, devices);
        } catch {
            // Non-fatal backup write
        }
    }
}

function findDeviceById(devices, deviceId) {
    for (const [token, info] of Object.entries(devices)) {
        if (info.id === deviceId) return { token, info };
    }
    return null;
}

// --- Security & Crypto Helpers ---
function generatePairingCode() {
    return String(crypto.randomInt(100000, 1000000));
}

function generateDeviceToken() {
    return `token_${crypto.randomBytes(24).toString('hex')}`;
}

function generateDeviceId() {
    return `dev_${crypto.randomBytes(5).toString('hex')}`;
}

function safeEqualString(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string') return false;
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
    if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
    const parts = storedHash.split(':');
    if (parts.length !== 2) return false;
    const [salt, keyHex] = parts;
    if (!salt || !keyHex) return false;
    try {
        const derived = crypto.scryptSync(password, salt, 64);
        const keyBuf = Buffer.from(keyHex, 'hex');
        if (derived.length !== keyBuf.length) return false;
        return crypto.timingSafeEqual(derived, keyBuf);
    } catch {
        return false;
    }
}

function createAdminSession() {
    const token = `adm_${crypto.randomBytes(24).toString('hex')}`;
    adminSessions.set(token, Date.now() + ADMIN_SESSION_TTL_MS);
    return token;
}

function isValidAdminSession(sessionToken) {
    const cfg = loadConfig();
    if (!cfg.adminPasswordHash) return true; // No password set -> open local admin
    if (typeof sessionToken !== 'string' || !sessionToken) return false;
    const exp = adminSessions.get(sessionToken);
    if (!exp || Date.now() > exp) {
        adminSessions.delete(sessionToken);
        return false;
    }
    return true;
}

function summarizeUserAgent(ua) {
    if (typeof ua !== 'string' || !ua) return 'Unknown device';
    let osName = 'Device';
    if (/iPhone/i.test(ua)) osName = 'iPhone';
    else if (/iPad/i.test(ua)) osName = 'iPad';
    else if (/Android/i.test(ua)) osName = 'Android';
    else if (/Windows/i.test(ua)) osName = 'Windows';
    else if (/Mac OS X/i.test(ua)) osName = 'Mac';
    else if (/Linux/i.test(ua)) osName = 'Linux';

    let browser = '';
    if (/Edg\//i.test(ua)) browser = 'Edge';
    else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
    else if (/Firefox\//i.test(ua)) browser = 'Firefox';
    else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

    return browser ? `${osName} · ${browser}` : osName;
}

function isUnreachableIp(ip) {
    return !ip || ip.startsWith('127.') || ip.startsWith('169.254.') || ip === '0.0.0.0';
}

function getExternalOriginFromHeaders(headers) {
    if (headers && typeof headers === 'object') {
        const fHost = headers['x-forwarded-host']
            ? String(headers['x-forwarded-host']).split(',')[0].trim()
            : '';
        const host = fHost || (headers.host ? String(headers.host).trim() : '');
        const proto = headers['x-forwarded-proto']
            ? String(headers['x-forwarded-proto']).split(',')[0].trim()
            : 'https';
        if (host) {
            const hostOnly = host.split(':')[0].toLowerCase();
            if (
                hostOnly &&
                hostOnly !== 'localhost' &&
                !isUnreachableIp(hostOnly) &&
                !/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(hostOnly) &&
                !isTailscaleIp(hostOnly)
            ) {
                const candidate = normalizePublicUrl(`${proto}://${host}`);
                if (candidate) return candidate;
            }
        }
        if (headers.origin) {
            const parsedOrigin = normalizePublicUrl(headers.origin);
            if (parsedOrigin) {
                try {
                    const h = new URL(parsedOrigin).hostname.toLowerCase();
                    if (
                        h !== 'localhost' &&
                        !isUnreachableIp(h) &&
                        !/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(h) &&
                        !isTailscaleIp(h)
                    ) {
                        return parsedOrigin;
                    }
                } catch {
                    // ignore
                }
            }
        }
    }
    if (process.env.APP_URL) {
        return normalizePublicUrl(process.env.APP_URL);
    }
    return null;
}

function normalizeMac(raw) {
    if (typeof raw !== 'string') return null;
    const hex = raw.trim().replace(/[^a-fA-F0-9]/g, '').toUpperCase();
    if (hex.length !== 12) return null;
    if (hex === '000000000000' || hex === 'FFFFFFFFFFFF') return null;
    return hex.match(/.{2}/g).join(':');
}

function computeBroadcastIp(ip, netmask) {
    if (typeof ip !== 'string' || typeof netmask !== 'string') return '255.255.255.255';
    const ipParts = ip.split('.').map(Number);
    const maskParts = netmask.split('.').map(Number);
    if (ipParts.length !== 4 || maskParts.length !== 4) return '255.255.255.255';
    if (ipParts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return '255.255.255.255';
    if (maskParts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return '255.255.255.255';
    return ipParts.map((octet, idx) => (octet | (~maskParts[idx] & 255))).join('.');
}

const VIRTUAL_ADAPTER_RE = /vethernet|wsl|hyper-v|virtual|vmware|vbox|docker|loopback|tailscale|npcap|bluetooth|pseudo|tunnel|tap-|tun/i;

function getNetworkInterfaces() {
    const list = [];
    const interfaces = os.networkInterfaces();
    for (const [name, addrs] of Object.entries(interfaces)) {
        const isVirtual = VIRTUAL_ADAPTER_RE.test(name);
        for (const iface of addrs || []) {
            if (iface.family === 'IPv4' && !iface.internal) {
                const isTs = isTailscaleIp(iface.address);
                const isLinkLocal = iface.address.startsWith('169.254.');
                list.push({
                    name: isTs ? `Tailscale · ${name}` : isLinkLocal ? `Internal · ${name}` : name,
                    rawName: name,
                    address: iface.address,
                    mac: normalizeMac(iface.mac),
                    broadcast: isTs ? null : computeBroadcastIp(iface.address, iface.netmask),
                    isTailscale: isTs,
                    isVirtual: isVirtual || isTs || isLinkLocal
                });
            }
        }
    }
    if (list.length === 0) {
        list.push({
            name: 'Localhost',
            rawName: 'Localhost',
            address: '127.0.0.1',
            mac: null,
            broadcast: '255.255.255.255',
            isTailscale: false,
            isVirtual: true
        });
    }
    return list;
}

function getActiveIp(cfg) {
    const interfaces = getNetworkInterfaces();
    if (cfg && cfg.selectedIp) {
        const match = interfaces.find((i) => i.address === cfg.selectedIp);
        if (match) return match.address;
    }
    // Prefer real physical LAN adapters (192.168.*, 10.*, 172.16-31.*), then any LAN, then Tailscale
    const physicalLan = interfaces.find((i) =>
        !i.isVirtual && /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(i.address)
    );
    const privateLan = interfaces.find((i) =>
        /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(i.address)
    );
    const tailscale = interfaces.find((i) => i.isTailscale);
    return (physicalLan || privateLan || tailscale || interfaces[0]).address;
}

function getWolInfo(cfg) {
    const interfaces = getNetworkInterfaces();
    const activeIp = getActiveIp(cfg);
    const activeIface = interfaces.find((i) => i.address === activeIp);

    // Prefer physical Ethernet first, then physical Wi-Fi, then active interface with a real MAC
    const physicalWithMac = interfaces.filter((i) => !i.isVirtual && i.mac);
    const ethernetIface = physicalWithMac.find((i) => /ethernet|^eth|^en\d|\blan\b/i.test(i.rawName));
    const wifiIface = physicalWithMac.find((i) => /wi-?fi|wlan|wireless/i.test(i.rawName));
    const bestIface =
        (activeIface && !activeIface.isVirtual && activeIface.mac ? activeIface : null) ||
        ethernetIface ||
        wifiIface ||
        physicalWithMac[0] ||
        activeIface;

    const detectedMac = bestIface ? bestIface.mac : null;
    const broadcastIp = (bestIface && bestIface.broadcast) || '255.255.255.255';
    const lastKnownIp = bestIface && !isUnreachableIp(bestIface.address) && !bestIface.isTailscale
        ? bestIface.address
        : null;
    const adapterName = bestIface ? bestIface.rawName : null;
    const manualMac = normalizeMac(cfg && cfg.wolMac);

    return {
        macAddress: manualMac || detectedMac,
        detectedMac,
        broadcastIp,
        lastKnownIp,
        adapterName,
        macIsManual: Boolean(manualMac)
    };
}

function getPairingUrl(cfg, customOrigin) {
    const activeIp = getActiveIp(cfg);
    let baseUrl = cfg.publicUrl || null;
    if (!baseUrl) {
        if (customOrigin && isUnreachableIp(activeIp)) {
            baseUrl = customOrigin;
        } else if (customOrigin && /^https:\/\//i.test(customOrigin) && !IS_WINDOWS) {
            baseUrl = customOrigin;
        } else if (customOrigin && /^https:\/\//i.test(customOrigin) && !cfg.selectedIp) {
            baseUrl = customOrigin;
        } else {
            baseUrl = `http://${activeIp}:${PORT}`;
        }
    }
    baseUrl = baseUrl.replace(/\/+$/, '');
    if (cfg.embedCodeInQr && cfg.pairingEnabled) {
        return `${baseUrl}/?code=${pairingCode}`;
    }
    return baseUrl;
}

async function generateQrDataUrl(url) {
    try {
        return await QRCode.toDataURL(url, {
            margin: 1,
            width: 240,
            errorCorrectionLevel: 'M',
            color: { dark: '#000000', light: '#ffffff' }
        });
    } catch (error) {
        console.error(`QR generation failed: ${error.message}`);
        return null;
    }
}

// --- Activity Log ---
function addActivity(actor, type, message) {
    const cfg = loadConfig();
    const entry = {
        id: crypto.randomBytes(4).toString('hex'),
        time: new Date().toISOString(),
        actor: String(actor || 'System').slice(0, 40),
        type: String(type || 'info'),
        message: String(message || '').slice(0, 140)
    };
    cfg.activityLog = [entry, ...(cfg.activityLog || [])].slice(0, MAX_ACTIVITY_LOG);
    saveConfig(cfg);
    return entry;
}

// --- Validation & Command Execution ---
function sanitizeWorkspaces(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        return null;
    }
    const clean = {};
    for (const [key, value] of Object.entries(input)) {
        const trimmedKey = String(key).trim().slice(0, 36);
        if (!trimmedKey || FORBIDDEN_KEYS.has(trimmedKey) || !Array.isArray(value)) {
            continue;
        }
        clean[trimmedKey] = value
            .filter((item) => typeof item === 'string')
            .map((item) => item.trim().slice(0, 300))
            .filter(Boolean)
            .slice(0, 20);
    }
    return clean;
}

// --- Installed PC Apps Scanner (Cached) ---
const APP_SCAN_CACHE_MS = 5 * 60 * 1000;
const APP_NOISE_RE = /\b(uninstall|unins\d+|remove|repair|readme|release notes|license|documentation|manual|help|guide|website|homepage|check for updates|updater|debug|diagnostic|command prompt.*x86|developer command prompt|native tools)\b/i;
let installedAppsCache = { apps: [], scannedAt: 0, promise: null };

// Installed PC Apps Scanner & Launch Validation (see system-helpers.js for isSafeLaunchTarget)

function runWindowsCommand(file, args, description) {
    if (!IS_WINDOWS) {
        console.log(`[Simulated on ${process.platform}] ${description}`);
        return;
    }
    execFile(file, args, { shell: false, windowsHide: true }, (error) => {
        if (error) console.error(`Command error: ${error.message}`);
    });
}

const PROJECT_ROOT = path.resolve(__dirname, '..');

function getWindowsStartupShortcutPath() {
    const appData = process.env.APPDATA || '';
    if (!appData) return null;
    return path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Relay.lnk');
}

function getAutostartActive(cfg) {
    if (!IS_WINDOWS) return Boolean(cfg && cfg.autoStart !== false);
    const lnkPath = getWindowsStartupShortcutPath();
    return Boolean(lnkPath && fs.existsSync(lnkPath));
}

function syncWindowsAutostart(enabled) {
    if (!IS_WINDOWS) {
        return Promise.resolve({ ok: true, enabled: Boolean(enabled), simulated: true });
    }

    // Cache exact node.exe path so run_hidden.vbs always finds it at Windows boot
    try {
        if (process.execPath && /node\.exe$/i.test(process.execPath)) {
            fs.writeFileSync(path.join(PROJECT_ROOT, '.node-path'), `${process.execPath}\n`, 'utf8');
        }
    } catch {
        // non-fatal
    }

    const lnkPath = getWindowsStartupShortcutPath();
    const launcherPath = path.join(PROJECT_ROOT, 'run_hidden.vbs');
    if (!lnkPath || !fs.existsSync(launcherPath)) {
        return Promise.resolve({ ok: false, enabled: false });
    }

    const escapedLnk = lnkPath.replace(/'/g, "''");
    const escapedLauncher = launcherPath.replace(/'/g, "''");
    const escapedRoot = PROJECT_ROOT.replace(/'/g, "''");

    const psLines = enabled
        ? [
            "$ErrorActionPreference = 'Stop'",
            `$lnk = '${escapedLnk}'`,
            '$dir = Split-Path -Parent $lnk',
            'if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }',
            '$sh = New-Object -ComObject WScript.Shell',
            '$sc = $sh.CreateShortcut($lnk)',
            "$sc.TargetPath = 'wscript.exe'",
            `$sc.Arguments = '"${escapedLauncher}"'`,
            `$sc.WorkingDirectory = '${escapedRoot}'`,
            '$sc.WindowStyle = 7',
            "$sc.Description = 'Start Relay silently when PC turns on'",
            '$sc.Save()'
        ]
        : [
            "$ErrorActionPreference = 'SilentlyContinue'",
            `$lnk = '${escapedLnk}'`,
            'if (Test-Path -LiteralPath $lnk) { Remove-Item -LiteralPath $lnk -Force }'
        ];

    const scriptPath = path.join(os.tmpdir(), 'relay-autostart.ps1');
    try {
        fs.writeFileSync(scriptPath, `\uFEFF${psLines.join('\n')}`, 'utf8');
    } catch (err) {
        console.error(`Autostart script write failed: ${err.message}`);
        return Promise.resolve({ ok: false, enabled: Boolean(enabled) });
    }

    return new Promise((resolve) => {
        execFile(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
            { timeout: 8000, windowsHide: true },
            (error) => {
                if (error) {
                    console.error(`Autostart update failed: ${error.message}`);
                    resolve({ ok: false, enabled: Boolean(enabled) });
                    return;
                }
                resolve({ ok: true, enabled: Boolean(enabled) });
            }
        );
    });
}

function launchWindowsTarget(target) {
    const trimmed = target.trim();
    if (!IS_WINDOWS) {
        console.log(`[Simulated on ${process.platform}] launch ${trimmed}`);
        return;
    }
    if (/^shell:AppsFolder\\/i.test(trimmed)) {
        runWindowsCommand('explorer.exe', [trimmed], `launch app ${trimmed}`);
        return;
    }
    if (/^[a-zA-Z]:\\.*\.exe$/i.test(trimmed)) {
        try {
            const child = spawn(trimmed, [], {
                detached: true,
                stdio: 'ignore',
                shell: false,
                cwd: path.dirname(trimmed)
            });
            child.on('error', () => {
                runWindowsCommand('explorer.exe', [trimmed], `launch exe fallback ${trimmed}`);
            });
            child.unref();
            return;
        } catch {
            runWindowsCommand('explorer.exe', [trimmed], `launch exe fallback ${trimmed}`);
            return;
        }
    }
    if (/^[a-zA-Z]:\\.*\.lnk$/i.test(trimmed)) {
        runWindowsCommand('explorer.exe', [trimmed], `launch shortcut ${trimmed}`);
        return;
    }
    if (/^https?:\/\//i.test(trimmed) || /^ms-settings:/i.test(trimmed)) {
        runWindowsCommand('explorer.exe', [trimmed], `open ${trimmed}`);
        return;
    }
    runWindowsCommand('cmd.exe', ['/c', 'start', '', trimmed], `launch ${trimmed}`);
}

function scanInstalledApps(forceRefresh = false) {
    const now = Date.now();
    if (!IS_WINDOWS) {
        return Promise.resolve({
            apps: [],
            isWindows: false,
            scannedAt: new Date(now).toISOString()
        });
    }
    if (!forceRefresh && installedAppsCache.apps.length > 0 && now - installedAppsCache.scannedAt < APP_SCAN_CACHE_MS) {
        return Promise.resolve({
            apps: installedAppsCache.apps,
            isWindows: true,
            scannedAt: new Date(installedAppsCache.scannedAt).toISOString()
        });
    }
    if (installedAppsCache.promise) {
        return installedAppsCache.promise;
    }

    const psScript = [
        "$ErrorActionPreference = 'SilentlyContinue'",
        '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
        '$items = New-Object System.Collections.Generic.List[object]',
        // 1. Start Menu & Microsoft Store apps (reliable on Win10/11)
        '$startApps = Get-StartApps',
        'foreach ($a in $startApps) {',
        '  $name = [string]$a.Name',
        '  $id = [string]$a.AppID',
        '  if ($name -and $id) {',
        '    $kind = if ($id -match "!") { "Store App" } else { "Start Menu" }',
        '    $items.Add([PSCustomObject]@{ label = $name.Trim(); value = ("shell:AppsFolder\\" + $id.Trim()); source = $kind })',
        '  }',
        '}',
        // 2. Desktop shortcuts (.lnk -> target .exe)
        '$shell = New-Object -ComObject WScript.Shell',
        '$dirs = @(',
        '  [Environment]::GetFolderPath("Desktop"),',
        '  [Environment]::GetFolderPath("CommonDesktopDirectory")',
        ') | Where-Object { $_ -and (Test-Path $_) }',
        'foreach ($dir in $dirs) {',
        '  Get-ChildItem -LiteralPath $dir -Filter *.lnk | ForEach-Object {',
        '    $sc = $shell.CreateShortcut($_.FullName)',
        '    $target = [string]$sc.TargetPath',
        '    if ($target -and $target.ToLower().EndsWith(".exe") -and (Test-Path -LiteralPath $target)) {',
        '      $items.Add([PSCustomObject]@{ label = $_.BaseName.Trim(); value = $target; source = "Desktop" })',
        '    }',
        '  }',
        '}',
        '$items | ConvertTo-Json -Compress -Depth 3'
    ].join('\n');

    const scanScriptPath = path.join(os.tmpdir(), 'relay-scan-apps.ps1');
    try {
        fs.writeFileSync(scanScriptPath, `\uFEFF${psScript}`, 'utf8');
    } catch (writeErr) {
        return Promise.resolve({
            apps: installedAppsCache.apps,
            isWindows: true,
            scannedAt: installedAppsCache.scannedAt ? new Date(installedAppsCache.scannedAt).toISOString() : null,
            error: `Could not write app scanner script: ${writeErr.message}`
        });
    }

    installedAppsCache.promise = new Promise((resolve) => {
        execFile(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scanScriptPath],
            { timeout: 14000, maxBuffer: 6 * 1024 * 1024, windowsHide: true },
            (error, stdout) => {
                installedAppsCache.promise = null;
                if (error && !stdout) {
                    console.error(`App scan failed: ${error.message}`);
                    resolve({
                        apps: installedAppsCache.apps,
                        isWindows: true,
                        scannedAt: installedAppsCache.scannedAt ? new Date(installedAppsCache.scannedAt).toISOString() : null,
                        error: 'Could not scan installed Windows apps.'
                    });
                    return;
                }
                let parsed = [];
                try {
                    const rawText = String(stdout || '').trim();
                    if (rawText) {
                        const data = JSON.parse(rawText);
                        parsed = Array.isArray(data) ? data : [data];
                    }
                } catch (e) {
                    console.error(`App scan JSON parse error: ${e.message}`);
                }

                const byName = new Map();
                for (const item of parsed) {
                    const label = String(item?.label || '').trim().slice(0, 80);
                    const value = String(item?.value || '').trim().slice(0, 320);
                    const source = String(item?.source || 'PC App').trim();
                    if (!label || !value) continue;
                    if (APP_NOISE_RE.test(label) || APP_NOISE_RE.test(value)) continue;
                    if (!isSafeLaunchTarget(value)) continue;

                    const key = label.toLowerCase();
                    if (!byName.has(key)) {
                        byName.set(key, { label, value, source, category: 'installed' });
                    }
                }

                const apps = Array.from(byName.values())
                    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }))
                    .slice(0, 350);

                installedAppsCache.apps = apps;
                installedAppsCache.scannedAt = Date.now();
                resolve({
                    apps,
                    isWindows: true,
                    scannedAt: new Date(installedAppsCache.scannedAt).toISOString()
                });
            }
        );
    });
    return installedAppsCache.promise;
}

function buildPublicDeviceList(devices) {
    return Object.values(devices)
        .map((d) => ({
            id: d.id,
            name: d.name,
            userAgent: d.userAgent,
            role: d.role,
            permissions: d.permissions,
            connectedAt: d.connectedAt,
            lastSeen: d.lastSeen,
            online: (activeDeviceSockets.get(d.id)?.size || 0) > 0,
            workspaceCount: Object.keys(d.workspaces || {}).length
        }))
        .sort((a, b) => Number(b.online) - Number(a.online) || new Date(b.lastSeen) - new Date(a.lastSeen));
}

async function buildAdminPayload(customOrigin) {
    const cfg = loadConfig();
    const devices = loadPairedDevices();
    const interfaces = getNetworkInterfaces();
    const activeIp = getActiveIp(cfg);
    const pairUrl = getPairingUrl(cfg, customOrigin);
    const qrDataUrl = await generateQrDataUrl(pairUrl);
    const wol = getWolInfo(cfg);

    return {
        pcName: cfg.pcName,
        version: APP_VERSION,
        hostname: os.hostname(),
        platform: process.platform,
        isWindows: IS_WINDOWS,
        uptimeSeconds: Math.floor((Date.now() - serverStartTime) / 1000),
        port: PORT,
        code: pairingCode,
        ip: activeIp,
        selectedIp: cfg.selectedIp,
        publicUrl: cfg.publicUrl,
        wol,
        interfaces,
        pairUrl,
        qrDataUrl,
        pairingEnabled: cfg.pairingEnabled,
        rotateCodeOnPair: cfg.rotateCodeOnPair,
        embedCodeInQr: cfg.embedCodeInQr,
        autoStart: cfg.autoStart !== false,
        autostartActive: getAutostartActive(cfg),
        defaultRole: cfg.defaultRole,
        hasAdminPassword: Boolean(cfg.adminPasswordHash),
        sleepTimer: getSleepTimerPayload(),
        devices: buildPublicDeviceList(devices),
        sharedWorkspaces: cfg.sharedWorkspaces,
        activityLog: cfg.activityLog
    };
}

async function emitAdminUpdate() {
    for (const [, s] of io.sockets.sockets) {
        if (s.data && s.data.isAdmin) {
            const origin = getExternalOriginFromHeaders(s.handshake?.headers);
            s.emit('admin_data_update', await buildAdminPayload(origin));
        }
    }
}

function broadcastToAuthedDevices(eventName, data) {
    for (const [, s] of io.sockets.sockets) {
        if (s.data && s.data.deviceId) {
            s.emit(eventName, data);
        }
    }
}

const winCtrl = createWindowsController({
    onVolumeChange: (vol) => broadcastToAuthedDevices('volume_state', vol),
    onPrivacyChange: (locked) => broadcastToAuthedDevices('privacy_state', { locked }),
    onPrivacyError: (message) => broadcastToAuthedDevices('command_status', { success: false, message }),
    onClipboardRead: (payload) => winCtrl.dispatchClipboardRead(payload)
});

let sleepTimer = null;

function getSleepTimerPayload() {
    return buildSleepTimerPayload(sleepTimer);
}

function clearActiveSleepTimer() {
    if (sleepTimer && sleepTimer.timeoutId) {
        clearTimeout(sleepTimer.timeoutId);
    }
    sleepTimer = null;
}

function executePowerAction(normalizedAction) {
    switch (normalizedAction) {
        case 'sleep':
            // Use .NET SetSuspendState('Suspend', $false, $false) so Windows truly Sleeps
            // instead of Hibernating/shutting down and keeps Wake-on-LAN wake events enabled.
            runWindowsCommand(
                'powershell.exe',
                [
                    '-NoProfile',
                    '-NonInteractive',
                    '-WindowStyle', 'Hidden',
                    '-Command',
                    "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false) | Out-Null"
                ],
                'sleep (Suspend, wake events enabled)'
            );
            return true;
        case 'shutdown':
            runWindowsCommand('shutdown', ['/s', '/t', '0'], 'shutdown');
            return true;
        case 'restart':
            runWindowsCommand('shutdown', ['/r', '/t', '0'], 'restart');
            return true;
        case 'lock':
            runWindowsCommand('rundll32.exe', ['user32.dll,LockWorkStation'], 'lock');
            return true;
        case 'privacy_lock': {
            const res = winCtrl.lockPrivacy();
            return Boolean(res && res.ok);
        }
        case 'display_off':
            return Boolean(winCtrl.turnDisplayOff());
        default:
            return false;
    }
}

function scheduleSleepTimer({ minutes, action, setBy }) {
    clearActiveSleepTimer();
    const delayMs = minutes * 60 * 1000;
    const endsAtMs = Date.now() + delayMs;
    const timeoutId = setTimeout(async () => {
        const triggeredAction = action;
        const triggerActor = setBy || 'Timer';
        sleepTimer = null;
        executePowerAction(triggeredAction);
        addActivity(triggerActor, 'power', `Timer executed ${triggeredAction}${IS_WINDOWS ? '' : ' (simulated)'}`);
        const payload = getSleepTimerPayload();
        broadcastToAuthedDevices('sleep_timer_update', payload);
        broadcastToAuthedDevices('command_status', {
            success: true,
            message: `Scheduled timer ran: ${triggeredAction.replace('_', ' ')}`
        });
        await emitAdminUpdate();
    }, delayMs);
    if (typeof timeoutId.unref === 'function') timeoutId.unref();
    sleepTimer = { timeoutId, endsAtMs, action, setBy, durationMinutes: minutes };
    return getSleepTimerPayload();
}

function buildDeviceStatePayload(info, cfg) {
    const canWake = Boolean(info.permissions.canLockSleep || info.permissions.canShutdown);
    const wol = canWake ? getWolInfo(cfg) : null;
    const ctrlState = winCtrl.getState();
    return {
        pcName: cfg.pcName,
        device: {
            id: info.id,
            name: info.name,
            role: info.role,
            permissions: info.permissions
        },
        wol: wol ? {
            macAddress: wol.macAddress,
            broadcastIp: wol.broadcastIp,
            lastKnownIp: wol.lastKnownIp,
            adapterName: wol.adapterName
        } : null,
        privacyLocked: ctrlState.privacyLocked,
        volume: ctrlState.volume,
        muted: ctrlState.muted,
        sleepTimer: getSleepTimerPayload(),
        sharedWorkspaces: info.permissions.canViewShared ? cfg.sharedWorkspaces : {},
        personalWorkspaces: info.workspaces || {}
    };
}

function notifyDeviceUpdate(deviceId) {
    const devices = loadPairedDevices();
    const found = findDeviceById(devices, deviceId);
    if (!found) return;
    const cfg = loadConfig();
    const payload = buildDeviceStatePayload(found.info, cfg);
    for (const sid of activeDeviceSockets.get(deviceId) || []) {
        const s = io.sockets.sockets.get(sid);
        if (s) s.emit('device_state_update', payload);
    }
}

function broadcastSharedWorkspaces() {
    const cfg = loadConfig();
    const devices = loadPairedDevices();
    for (const [deviceId, sids] of activeDeviceSockets.entries()) {
        const found = findDeviceById(devices, deviceId);
        if (!found) continue;
        const shared = found.info.permissions.canViewShared ? cfg.sharedWorkspaces : {};
        for (const sid of sids) {
            const s = io.sockets.sockets.get(sid);
            if (s) s.emit('shared_workspaces_update', shared);
        }
    }
}

function revokeDeviceSockets(deviceId, reason) {
    const sids = activeDeviceSockets.get(deviceId);
    if (!sids) return;
    for (const sid of sids) {
        const s = io.sockets.sockets.get(sid);
        if (s) {
            s.data.deviceToken = null;
            s.data.deviceId = null;
            s.emit('device_unpaired', { reason: reason || 'This device was unpaired from the PC.' });
        }
    }
    activeDeviceSockets.delete(deviceId);
}

function markSocketOnline(deviceId, socketId) {
    if (!activeDeviceSockets.has(deviceId)) {
        activeDeviceSockets.set(deviceId, new Set());
    }
    activeDeviceSockets.get(deviceId).add(socketId);
}

function markSocketOffline(deviceId, socketId) {
    if (!deviceId) return;
    const set = activeDeviceSockets.get(deviceId);
    if (!set) return;
    set.delete(socketId);
    if (set.size === 0) activeDeviceSockets.delete(deviceId);
}

function getClientIp(socket) {
    const forwarded = socket.handshake.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
        return forwarded.split(',')[0].trim();
    }
    return socket.handshake.address || socket.id;
}

// --- HTTP Routes ---
app.use(express.json({ limit: '100kb' }));

// CORS for Android / mobile companion discovery endpoints
app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && isAllowedOrigin(origin, req.headers.host, req.headers['x-forwarded-host'])) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
    }
    next();
});

app.get('/api/health', (req, res) => {
    const cfg = loadConfig();
    res.setHeader('Cache-Control', 'no-store').json({
        ok: true,
        app: 'pc-command-center',
        pcName: cfg.pcName,
        version: APP_VERSION,
        pairingEnabled: cfg.pairingEnabled,
        uptimeSeconds: Math.floor((Date.now() - serverStartTime) / 1000)
    });
});

app.get('/api/info', (req, res) => {
    const cfg = loadConfig();
    res.setHeader('Cache-Control', 'no-store').json({
        app: 'pc-command-center',
        pcName: cfg.pcName,
        version: APP_VERSION,
        pairingEnabled: cfg.pairingEnabled
    });
});

app.get('/api/qr', async (req, res) => {
    const cfg = loadConfig();
    const isLocalReq = isLocalAdminRequest({
        remoteAddress: req.socket?.remoteAddress,
        forwardedFor: req.headers['x-forwarded-for']
    });
    const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    const sessionTok = typeof req.query?.session === 'string' ? req.query.session.trim() : bearer;
    const authorized = cfg.adminPasswordHash
        ? isValidAdminSession(sessionTok)
        : isLocalReq;
    if (!authorized) {
        res.status(403).setHeader('Cache-Control', 'no-store').json({ error: 'Admin authorization required' });
        return;
    }
    const url = getPairingUrl(cfg, getExternalOriginFromHeaders(req.headers));
    const dataUrl = await generateQrDataUrl(url);
    if (!dataUrl) {
        res.status(500).json({ error: 'QR generation failed' });
        return;
    }
    const base64 = dataUrl.split(',')[1];
    res.type('png').setHeader('Cache-Control', 'no-store').send(Buffer.from(base64, 'base64'));
});

app.get('/admin', (req, res) => {
    const adminPath = path.join(publicDir, 'admin.html');
    if (!fs.existsSync(adminPath)) {
        res.status(404).send('admin.html not found');
        return;
    }
    const cfg = loadConfig();
    const html = fs.readFileSync(adminPath, 'utf8')
        .replace(/__CODE__/g, '------')
        .replace(/__IP__/g, getActiveIp(cfg))
        .replace(/__PORT__/g, String(PORT));
    res.type('html')
        .setHeader('Cache-Control', 'no-cache, must-revalidate')
        .send(html);
});

app.use(express.static(publicDir, {
    etag: true,
    setHeaders: (res, filePath) => {
        if (path.basename(filePath) === 'sw.js') {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Service-Worker-Allowed', '/');
        } else if (/\.(html|js|css)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        }
    }
}));

// --- Socket.IO ---
io.on('connection', (socket) => {
    const clientIp = getClientIp(socket);
    const userAgentSummary = summarizeUserAgent(socket.handshake.headers['user-agent'] || '');
    socket.data = {
        deviceToken: null,
        deviceId: null,
        isAdmin: false,
        adminSessionToken: null
    };

    // Send initial host metadata so pairing screen shows PC name & status immediately
    const initialCfg = loadConfig();
    socket.emit('host_info', {
        pcName: initialCfg.pcName,
        pairingEnabled: initialCfg.pairingEnabled,
        suggestedDeviceName: userAgentSummary
    });

    function isSocketLocalAdmin() {
        return isLocalAdminRequest({
            remoteAddress: socket.handshake?.address,
            forwardedFor: socket.handshake?.headers?.['x-forwarded-for']
        });
    }

    function requireAdmin(ack) {
        const cfg = loadConfig();
        if (!cfg.adminPasswordHash) {
            if (isSocketLocalAdmin()) {
                socket.data.isAdmin = true;
                return true;
            }
            socket.data.isAdmin = false;
            socket.emit('admin_auth_required', {
                remoteLocked: true,
                message: 'Set an Admin Password from the PC (localhost) before opening Admin remotely.'
            });
            if (typeof ack === 'function') ack({ ok: false, error: 'Unauthorized' });
            return false;
        }
        if (isValidAdminSession(socket.data.adminSessionToken)) {
            socket.data.isAdmin = true;
            return true;
        }
        socket.data.isAdmin = false;
        socket.emit('admin_auth_required', { message: 'Admin password required' });
        if (typeof ack === 'function') ack({ ok: false, error: 'Unauthorized' });
        return false;
    }

    function getAuthDevice() {
        const token = socket.data.deviceToken;
        if (!token) return null;
        const devices = loadPairedDevices();
        if (!Object.prototype.hasOwnProperty.call(devices, token)) {
            socket.data.deviceToken = null;
            socket.data.deviceId = null;
            return null;
        }
        return { token, info: devices[token], devices };
    }

    function touchDeviceLastSeen(token) {
        const now = Date.now();
        if (!shouldPersistLastSeen(lastSeenSavedAt.get(token) || 0, now, 30000)) {
            return;
        }
        const devices = loadPairedDevices();
        if (Object.prototype.hasOwnProperty.call(devices, token)) {
            lastSeenSavedAt.set(token, now);
            devices[token].lastSeen = new Date(now).toISOString();
            savePairedDevices(devices);
        }
    }

    // =========================================================
    // ADMIN EVENTS
    // =========================================================
    socket.on('admin_connect', async (sessionToken) => {
        const cfg = loadConfig();
        const origin = getExternalOriginFromHeaders(socket.handshake?.headers);
        if (cfg.adminPasswordHash) {
            if (isValidAdminSession(sessionToken)) {
                socket.data.adminSessionToken = sessionToken;
                socket.data.isAdmin = true;
                socket.emit('admin_auth_ok', { sessionToken });
                socket.emit('admin_data_update', await buildAdminPayload(origin));
            } else {
                socket.data.isAdmin = false;
                socket.emit('admin_auth_required', { message: '' });
            }
            return;
        }
        if (!isSocketLocalAdmin()) {
            socket.data.isAdmin = false;
            socket.emit('admin_auth_required', {
                remoteLocked: true,
                message: 'Set an Admin Password from the PC (localhost) before opening Admin remotely.'
            });
            return;
        }
        socket.data.isAdmin = true;
        socket.emit('admin_auth_ok', { sessionToken: null });
        socket.emit('admin_data_update', await buildAdminPayload(origin));
    });

    socket.on('admin_login', async (password) => {
        const cfg = loadConfig();
        const origin = getExternalOriginFromHeaders(socket.handshake?.headers);
        if (!cfg.adminPasswordHash) {
            if (!isSocketLocalAdmin()) {
                socket.data.isAdmin = false;
                socket.emit('admin_auth_required', {
                    remoteLocked: true,
                    message: 'Set an Admin Password from the PC (localhost) before opening Admin remotely.'
                });
                return;
            }
            socket.data.isAdmin = true;
            socket.emit('admin_auth_ok', { sessionToken: null });
            socket.emit('admin_data_update', await buildAdminPayload(origin));
            return;
        }
        if (!verifyPassword(String(password || ''), cfg.adminPasswordHash)) {
            addActivity('Admin login', 'warning', `Failed admin password attempt (${clientIp})`);
            socket.emit('admin_auth_required', { message: 'Incorrect password. Try again.' });
            return;
        }
        const sessionToken = createAdminSession();
        socket.data.adminSessionToken = sessionToken;
        socket.data.isAdmin = true;
        addActivity('Admin', 'auth', 'Admin dashboard unlocked');
        socket.emit('admin_auth_ok', { sessionToken });
        socket.emit('admin_data_update', await buildAdminPayload(origin));
    });

    socket.on('admin_logout', () => {
        if (socket.data.adminSessionToken) {
            adminSessions.delete(socket.data.adminSessionToken);
        }
        socket.data.adminSessionToken = null;
        socket.data.isAdmin = false;
        const cfg = loadConfig();
        if (cfg.adminPasswordHash) {
            socket.emit('admin_auth_required', { message: 'Signed out.' });
        }
    });

    socket.on('admin_get_data', async () => {
        if (!requireAdmin()) return;
        const origin = getExternalOriginFromHeaders(socket.handshake?.headers);
        socket.emit('admin_data_update', await buildAdminPayload(origin));
    });

    socket.on('admin_regenerate_code', async () => {
        if (!requireAdmin()) return;
        pairingCode = generatePairingCode();
        addActivity('Admin', 'pair', 'Generated a new 6-digit pairing code');
        await emitAdminUpdate();
    });

    socket.on('admin_update_settings', async (patch) => {
        if (!requireAdmin()) return;
        if (!patch || typeof patch !== 'object') return;
        const cfg = loadConfig();
        let changedSummary = [];

        if (typeof patch.pcName === 'string' && patch.pcName.trim()) {
            cfg.pcName = patch.pcName.trim().slice(0, 48);
            changedSummary.push(`PC name → "${cfg.pcName}"`);
        }
        if (VALID_ROLES.has(patch.defaultRole)) {
            cfg.defaultRole = patch.defaultRole;
            changedSummary.push(`Default role → ${cfg.defaultRole}`);
        }
        if (typeof patch.pairingEnabled === 'boolean') {
            cfg.pairingEnabled = patch.pairingEnabled;
            changedSummary.push(patch.pairingEnabled ? 'Pairing enabled' : 'Pairing paused');
        }
        if (typeof patch.rotateCodeOnPair === 'boolean') {
            cfg.rotateCodeOnPair = patch.rotateCodeOnPair;
            changedSummary.push(`Auto-rotate code → ${cfg.rotateCodeOnPair ? 'ON' : 'OFF'}`);
        }
        if (typeof patch.embedCodeInQr === 'boolean') {
            cfg.embedCodeInQr = patch.embedCodeInQr;
        }
        let autostartChanged = false;
        if (typeof patch.autoStart === 'boolean') {
            cfg.autoStart = patch.autoStart;
            autostartChanged = true;
            changedSummary.push(`Auto-start on PC boot → ${cfg.autoStart ? 'ON' : 'OFF'}`);
        }
        if (patch.selectedIp === null || typeof patch.selectedIp === 'string') {
            cfg.selectedIp = patch.selectedIp || null;
        }
        if (patch.publicUrl !== undefined) {
            if (patch.publicUrl === null || String(patch.publicUrl).trim() === '') {
                cfg.publicUrl = null;
                changedSummary.push('Remote URL cleared (using adapter IP)');
            } else {
                const normalized = normalizePublicUrl(patch.publicUrl);
                if (!normalized) {
                    socket.emit('admin_toast', {
                        success: false,
                        message: 'Invalid URL — include http:// or https://'
                    });
                    return;
                }
                cfg.publicUrl = normalized;
                changedSummary.push(`Remote URL → ${normalized}`);
            }
        }

        if (patch.wolMac !== undefined) {
            if (patch.wolMac === null || String(patch.wolMac).trim() === '') {
                cfg.wolMac = null;
                changedSummary.push('Wake-on-LAN MAC reset to auto-detect');
            } else {
                const cleanedMac = normalizeMac(patch.wolMac);
                if (!cleanedMac) {
                    socket.emit('admin_toast', {
                        success: false,
                        message: 'Invalid MAC address (use format AA:BB:CC:DD:EE:FF)'
                    });
                    return;
                }
                cfg.wolMac = cleanedMac;
                changedSummary.push(`Wake-on-LAN MAC → ${cleanedMac}`);
            }
        }

        saveConfig(cfg);
        if (autostartChanged) {
            await syncWindowsAutostart(cfg.autoStart);
        }
        if (changedSummary.length > 0) {
            addActivity('Admin', 'settings', changedSummary.join(', '));
        }

        // Push updated PC name / pairing state to all connected sockets
        io.emit('host_info', {
            pcName: cfg.pcName,
            pairingEnabled: cfg.pairingEnabled
        });
        for (const deviceId of activeDeviceSockets.keys()) {
            notifyDeviceUpdate(deviceId);
        }
        await emitAdminUpdate();
        socket.emit('admin_toast', { success: true, message: 'Settings saved' });
    });

    socket.on('admin_set_password', async (payload) => {
        if (!requireAdmin()) return;
        const newPassword = typeof payload?.newPassword === 'string' ? payload.newPassword : '';
        const remove = Boolean(payload?.remove);
        const cfg = loadConfig();

        if (remove) {
            cfg.adminPasswordHash = null;
            adminSessions.clear();
            saveConfig(cfg);
            addActivity('Admin', 'security', 'Admin dashboard password removed');
            socket.emit('admin_toast', { success: true, message: 'Admin password removed' });
            await emitAdminUpdate();
            return;
        }

        if (newPassword.length < 4) {
            socket.emit('admin_toast', { success: false, message: 'Password must be at least 4 characters' });
            return;
        }

        cfg.adminPasswordHash = hashPassword(newPassword);
        adminSessions.clear();
        const sessionToken = createAdminSession();
        socket.data.adminSessionToken = sessionToken;
        socket.data.isAdmin = true;
        saveConfig(cfg);
        addActivity('Admin', 'security', 'Admin dashboard password updated');
        socket.emit('admin_auth_ok', { sessionToken });
        socket.emit('admin_toast', { success: true, message: 'Admin password updated' });
        await emitAdminUpdate();
    });

    socket.on('admin_update_device', async (payload) => {
        if (!requireAdmin()) return;
        const deviceId = typeof payload?.id === 'string' ? payload.id : '';
        const devices = loadPairedDevices();
        const found = findDeviceById(devices, deviceId);
        if (!found) {
            socket.emit('admin_toast', { success: false, message: 'Device not found' });
            return;
        }

        const { info } = found;
        if (typeof payload.name === 'string' && payload.name.trim()) {
            info.name = payload.name.trim().slice(0, 40);
        }
        if (VALID_ROLES.has(payload.role)) {
            info.role = payload.role;
            info.permissions = normalizePermissions(payload.role, payload.permissions || ROLE_PRESETS[payload.role]);
        } else if (payload.permissions && typeof payload.permissions === 'object') {
            info.permissions = normalizePermissions(info.role, { ...info.permissions, ...payload.permissions });
        }

        savePairedDevices(devices);
        addActivity('Admin', 'device', `Updated "${info.name}" (${info.role})`);
        notifyDeviceUpdate(info.id);
        await emitAdminUpdate();
        socket.emit('admin_toast', { success: true, message: `Updated ${info.name}` });
    });

    socket.on('admin_unpair_device', async (deviceId) => {
        if (!requireAdmin()) return;
        if (typeof deviceId !== 'string') return;
        const devices = loadPairedDevices();
        const found = findDeviceById(devices, deviceId);
        if (!found) return;
        const removedName = found.info.name;
        delete devices[found.token];
        savePairedDevices(devices);
        revokeDeviceSockets(deviceId, 'This device was unpaired by the PC owner.');
        addActivity('Admin', 'pair', `Unpaired "${removedName}"`);
        await emitAdminUpdate();
        socket.emit('admin_toast', { success: true, message: `Unpaired ${removedName}` });
    });

    socket.on('admin_unpair_all', async () => {
        if (!requireAdmin()) return;
        const devices = loadPairedDevices();
        const ids = Object.values(devices).map((d) => d.id);
        savePairedDevices({});
        ids.forEach((id) => revokeDeviceSockets(id, 'All devices were unpaired by the PC owner.'));
        addActivity('Admin', 'pair', `Unpaired all devices (${ids.length})`);
        await emitAdminUpdate();
        socket.emit('admin_toast', { success: true, message: 'All devices unpaired' });
    });

    socket.on('admin_save_shared_workspaces', async (newWorkspaces) => {
        if (!requireAdmin()) return;
        const clean = sanitizeWorkspaces(newWorkspaces);
        if (!clean) {
            socket.emit('admin_toast', { success: false, message: 'Invalid workspaces data' });
            return;
        }
        const cfg = loadConfig();
        cfg.sharedWorkspaces = clean;
        saveConfig(cfg);
        addActivity('Admin', 'workspace', `Updated shared workspaces (${Object.keys(clean).length})`);
        broadcastSharedWorkspaces();
        await emitAdminUpdate();
        socket.emit('admin_toast', { success: true, message: 'Shared workspaces saved & synced!' });
    });

    socket.on('admin_clear_log', async () => {
        if (!requireAdmin()) return;
        const cfg = loadConfig();
        cfg.activityLog = [];
        saveConfig(cfg);
        await emitAdminUpdate();
    });

    socket.on('admin_get_system_stats', async (ack) => {
        if (!requireAdmin(ack)) return;
        const stats = await winCtrl.getSystemStats();
        if (typeof ack === 'function') ack(stats);
    });

    socket.on('admin_cancel_sleep_timer', async () => {
        if (!requireAdmin()) return;
        if (sleepTimer) {
            clearActiveSleepTimer();
            addActivity('Admin', 'power', 'Cancelled scheduled sleep timer');
            broadcastToAuthedDevices('sleep_timer_update', getSleepTimerPayload());
            await emitAdminUpdate();
            socket.emit('admin_toast', { success: true, message: 'Sleep timer cancelled' });
        }
    });

    socket.on('admin_set_sleep_timer', async (payload, ack) => {
        if (!requireAdmin(ack)) return;
        const check = normalizeSleepTimerRequest(payload, { canLockSleep: true, canShutdown: true });
        if (!check.ok) {
            socket.emit('admin_toast', { success: false, message: check.error });
            if (typeof ack === 'function') ack({ ok: false, error: check.error });
            return;
        }
        if (check.cancel) {
            clearActiveSleepTimer();
            const timerPayload = getSleepTimerPayload();
            addActivity('Admin', 'power', 'Cancelled scheduled sleep timer');
            broadcastToAuthedDevices('sleep_timer_update', timerPayload);
            await emitAdminUpdate();
            socket.emit('admin_toast', { success: true, message: 'Sleep timer cancelled' });
            if (typeof ack === 'function') ack({ ok: true, timer: timerPayload });
            return;
        }
        const timerPayload = scheduleSleepTimer({
            minutes: check.minutes,
            action: check.action,
            setBy: 'Admin'
        });
        const labelMap = { sleep: 'Sleep', lock: 'Lock', privacy_lock: 'Privacy Lock', display_off: 'Screen Off', restart: 'Restart', shutdown: 'Shut Down' };
        const actionLabel = labelMap[check.action] || check.action;
        addActivity('Admin', 'power', `Scheduled ${actionLabel} in ${check.minutes}m`);
        broadcastToAuthedDevices('sleep_timer_update', timerPayload);
        await emitAdminUpdate();
        socket.emit('admin_toast', { success: true, message: `${actionLabel} scheduled in ${check.minutes}m` });
        if (typeof ack === 'function') ack({ ok: true, timer: timerPayload });
    });

    // =========================================================
    // MOBILE PAIRING EVENTS
    // =========================================================
    socket.on('request_pair', async (payload) => {
        const cfg = loadConfig();
        if (!cfg.pairingEnabled) {
            socket.emit('pair_failed', { message: 'Pairing is currently paused on the PC.' });
            return;
        }

        // Brute-force cooldown check
        const attempt = pairAttemptsByIp.get(clientIp) || { count: 0, lockedUntil: 0 };
        if (attempt.lockedUntil > Date.now()) {
            const retryAfterSeconds = Math.ceil((attempt.lockedUntil - Date.now()) / 1000);
            socket.emit('pair_failed', {
                message: `Too many attempts. Try again in ${retryAfterSeconds}s.`,
                retryAfterSeconds
            });
            return;
        }

        const rawCode = typeof payload === 'string' ? payload : payload?.code;
        const rawName = typeof payload === 'object' && typeof payload?.deviceName === 'string'
            ? payload.deviceName.trim()
            : '';
        const cleanCode = String(rawCode || '').replace(/\D/g, '').trim();

        if (cleanCode.length !== 6 || !safeEqualString(cleanCode, pairingCode)) {
            attempt.count += 1;
            if (attempt.count >= MAX_PAIR_ATTEMPTS) {
                attempt.lockedUntil = Date.now() + PAIR_LOCKOUT_MS;
                attempt.count = 0;
                addActivity(userAgentSummary, 'warning', `Pairing locked for 60s after repeated failures (${clientIp})`);
                pairAttemptsByIp.set(clientIp, attempt);
                socket.emit('pair_failed', {
                    message: 'Too many invalid attempts. Wait 60 seconds and try again.',
                    retryAfterSeconds: 60
                });
                await emitAdminUpdate();
                return;
            }
            pairAttemptsByIp.set(clientIp, attempt);
            const remaining = MAX_PAIR_ATTEMPTS - attempt.count;
            socket.emit('pair_failed', {
                message: `Invalid code. ${remaining} attempt${remaining === 1 ? '' : 's'} left.`
            });
            return;
        }

        // Pairing succeeded — reset rate limit
        pairAttemptsByIp.delete(clientIp);

        const role = VALID_ROLES.has(cfg.defaultRole) ? cfg.defaultRole : 'member';
        const token = generateDeviceToken();
        const deviceId = generateDeviceId();
        const deviceName = (rawName || userAgentSummary || 'Mobile Device').slice(0, 40);
        const now = new Date().toISOString();

        const devices = loadPairedDevices();
        devices[token] = {
            id: deviceId,
            name: deviceName,
            userAgent: userAgentSummary,
            role,
            permissions: { ...ROLE_PRESETS[role] },
            connectedAt: now,
            lastSeen: now,
            workspaces: {}
        };
        savePairedDevices(devices);

        socket.data.deviceToken = token;
        socket.data.deviceId = deviceId;
        markSocketOnline(deviceId, socket.id);

        if (cfg.rotateCodeOnPair) {
            pairingCode = generatePairingCode();
        }

        addActivity(deviceName, 'pair', `Paired as ${role}`);
        await emitAdminUpdate();

        socket.emit('pair_success', {
            token,
            ...buildDeviceStatePayload(devices[token], loadConfig())
        });
    });

    socket.on('verify_token', async (token) => {
        if (typeof token !== 'string' || !token) {
            socket.emit('verify_failed');
            return;
        }
        const devices = loadPairedDevices();
        if (!Object.prototype.hasOwnProperty.call(devices, token)) {
            socket.data.deviceToken = null;
            socket.data.deviceId = null;
            socket.emit('verify_failed');
            return;
        }
        const info = devices[token];
        info.lastSeen = new Date().toISOString();
        info.userAgent = userAgentSummary;
        savePairedDevices(devices);

        if (socket.data.deviceId && socket.data.deviceId !== info.id) {
            markSocketOffline(socket.data.deviceId, socket.id);
        }
        socket.data.deviceToken = token;
        socket.data.deviceId = info.id;
        markSocketOnline(info.id, socket.id);

        const cfg = loadConfig();
        socket.emit('verify_success', buildDeviceStatePayload(info, cfg));
        await emitAdminUpdate();
    });

    socket.on('rename_self', async (newName) => {
        const auth = getAuthDevice();
        if (!auth) {
            socket.emit('auth_required');
            return;
        }
        const cleaned = typeof newName === 'string' ? newName.trim().slice(0, 40) : '';
        if (!cleaned) {
            socket.emit('command_status', { success: false, message: 'Device name cannot be empty' });
            return;
        }
        const oldName = auth.info.name;
        auth.info.name = cleaned;
        auth.info.lastSeen = new Date().toISOString();
        savePairedDevices(auth.devices);
        addActivity(cleaned, 'device', `Renamed from "${oldName}"`);
        notifyDeviceUpdate(auth.info.id);
        await emitAdminUpdate();
        socket.emit('command_status', { success: true, message: `Renamed to ${cleaned}` });
    });

    socket.on('unpair_self', async () => {
        const auth = getAuthDevice();
        if (!auth) {
            socket.emit('device_unpaired', { reason: 'Device unlinked.' });
            return;
        }
        const { token, info, devices } = auth;
        delete devices[token];
        savePairedDevices(devices);
        markSocketOffline(info.id, socket.id);
        socket.data.deviceToken = null;
        socket.data.deviceId = null;
        addActivity(info.name, 'pair', 'Unlinked from mobile device');
        await emitAdminUpdate();
        socket.emit('device_unpaired', { reason: 'Device unlinked.' });
    });

    // =========================================================
    // AUTHENTICATED MOBILE CONTROLS (RBAC ENFORCED)
    // =========================================================
    socket.on('power_action', async (action) => {
        const auth = getAuthDevice();
        if (!auth) {
            socket.emit('auth_required');
            return;
        }
        const now = Date.now();
        if (now - (socketLastPower.get(socket.id) || 0) < POWER_COOLDOWN_MS) {
            socket.emit('command_status', { success: false, message: 'Please wait a moment before sending another power command.' });
            return;
        }
        if (typeof action !== 'string') return;
        const normalizedAction = action === 'shut_down' ? 'shutdown' : action;
        const perms = auth.info.permissions;

        if ((normalizedAction === 'sleep' || normalizedAction === 'lock' || normalizedAction === 'privacy_lock' || normalizedAction === 'display_off') && !perms.canLockSleep) {
            addActivity(auth.info.name, 'denied', `Blocked "${normalizedAction}" (permission denied)`);
            await emitAdminUpdate();
            socket.emit('command_status', { success: false, message: 'Your role does not have permission for Lock/Sleep.' });
            return;
        }
        if ((normalizedAction === 'shutdown' || normalizedAction === 'restart') && !perms.canShutdown) {
            addActivity(auth.info.name, 'denied', `Blocked "${normalizedAction}" (permission denied)`);
            await emitAdminUpdate();
            socket.emit('command_status', { success: false, message: 'Your role does not have permission for Shut Down/Restart.' });
            return;
        }

        socketLastPower.set(socket.id, now);
        touchDeviceLastSeen(auth.token);

        if (!executePowerAction(normalizedAction)) {
            socket.emit('command_status', { success: false, message: 'Unknown power action' });
            return;
        }

        addActivity(auth.info.name, 'power', `Triggered ${normalizedAction}${IS_WINDOWS ? '' : ' (simulated)'}`);
        await emitAdminUpdate();
        socket.emit('command_status', {
            success: true,
            message: IS_WINDOWS ? `Executed ${normalizedAction}` : `Simulated ${normalizedAction} (non-Windows preview)`
        });
    });

    socket.on('launch_workspace', async (payload) => {
        const auth = getAuthDevice();
        if (!auth) {
            socket.emit('auth_required');
            return;
        }
        const now = Date.now();
        if (now - (socketLastLaunch.get(socket.id) || 0) < LAUNCH_COOLDOWN_MS) {
            socket.emit('command_status', { success: false, message: 'Launching too fast — please wait a second.' });
            return;
        }

        const scope = typeof payload === 'object' && payload?.scope === 'shared' ? 'shared' : 'personal';
        const workspaceName = typeof payload === 'string' ? payload : payload?.name;
        if (typeof workspaceName !== 'string' || !workspaceName) {
            socket.emit('command_status', { success: false, message: 'Invalid workspace name' });
            return;
        }

        const cfg = loadConfig();
        let source = null;
        if (scope === 'shared') {
            if (!auth.info.permissions.canViewShared) {
                socket.emit('command_status', { success: false, message: 'Shared workspaces are disabled for your role.' });
                return;
            }
            source = cfg.sharedWorkspaces;
        } else {
            // Backward compatibility: if string-only emit couldn't find personal, fall back to shared
            source = Object.prototype.hasOwnProperty.call(auth.info.workspaces, workspaceName)
                ? auth.info.workspaces
                : (auth.info.permissions.canViewShared ? cfg.sharedWorkspaces : {});
        }

        const items = Object.prototype.hasOwnProperty.call(source, workspaceName) ? source[workspaceName] : null;
        if (!items || !Array.isArray(items)) {
            socket.emit('command_status', { success: false, message: 'Workspace not found' });
            return;
        }

        socketLastLaunch.set(socket.id, now);
        touchDeviceLastSeen(auth.token);

        const validItems = items.filter(isSafeLaunchTarget);
        validItems.forEach((item, index) => {
            setTimeout(() => {
                launchWindowsTarget(item);
            }, 700 * index);
        });

        addActivity(auth.info.name, 'workspace', `Launched ${scope} workspace "${workspaceName}" (${validItems.length} item${validItems.length === 1 ? '' : 's'})`);
        await emitAdminUpdate();
        socket.emit('command_status', {
            success: true,
            message: IS_WINDOWS ? `Launching ${workspaceName}…` : `Simulated launch of ${workspaceName} (${validItems.length} items)`
        });
    });

    socket.on('save_workspaces', async (payload) => {
        const auth = getAuthDevice();
        if (!auth) {
            socket.emit('auth_required');
            return;
        }

        const scope = payload && payload.scope === 'shared' ? 'shared' : 'personal';
        const rawWorkspaces = payload && payload.workspaces && typeof payload.workspaces === 'object'
            ? payload.workspaces
            : payload;

        const clean = sanitizeWorkspaces(rawWorkspaces);
        if (!clean) {
            socket.emit('command_status', { success: false, message: 'Invalid workspaces data' });
            return;
        }

        if (scope === 'shared') {
            if (!auth.info.permissions.canEditSharedWorkspaces) {
                addActivity(auth.info.name, 'denied', 'Blocked editing shared workspaces (permission denied)');
                await emitAdminUpdate();
                socket.emit('command_status', { success: false, message: 'Your role cannot edit shared workspaces.' });
                return;
            }
            const cfg = loadConfig();
            cfg.sharedWorkspaces = clean;
            saveConfig(cfg);
            addActivity(auth.info.name, 'workspace', `Saved shared workspaces (${Object.keys(clean).length})`);
            broadcastSharedWorkspaces();
            await emitAdminUpdate();
            socket.emit('command_status', { success: true, scope: 'shared', message: 'Shared workspaces saved!' });
            return;
        }

        if (!auth.info.permissions.canEditOwnWorkspaces) {
            addActivity(auth.info.name, 'denied', 'Blocked editing personal workspaces (permission denied)');
            await emitAdminUpdate();
            socket.emit('command_status', { success: false, message: 'Your role cannot edit personal workspaces.' });
            return;
        }

        auth.info.workspaces = clean;
        auth.info.lastSeen = new Date().toISOString();
        savePairedDevices(auth.devices);
        addActivity(auth.info.name, 'workspace', `Saved personal workspaces (${Object.keys(clean).length})`);
        notifyDeviceUpdate(auth.info.id);
        await emitAdminUpdate();
        socket.emit('command_status', { success: true, scope: 'personal', message: 'Personal workspaces saved!' });
    });

    socket.on('get_pc_apps', async (payload, ack) => {
        const cb = typeof payload === 'function' ? payload : ack;
        if (typeof cb !== 'function') return;

        const isAuthedDevice = Boolean(getAuthDevice());
        const cfg = loadConfig();
        const isAuthedAdmin = (!cfg.adminPasswordHash && isSocketLocalAdmin()) || isValidAdminSession(socket.data.adminSessionToken);
        if (!isAuthedDevice && !isAuthedAdmin) {
            cb({ ok: false, error: 'Unauthorized', apps: [] });
            return;
        }

        const forceRefresh = Boolean(payload && typeof payload === 'object' && payload.refresh);
        const result = await scanInstalledApps(forceRefresh);
        cb({
            ok: true,
            apps: result.apps,
            isWindows: result.isWindows,
            scannedAt: result.scannedAt,
            error: result.error || null
        });
    });

    socket.on('privacy_lock', async (ack) => {
        const auth = getAuthDevice();
        if (!auth) {
            socket.emit('auth_required');
            if (typeof ack === 'function') ack({ ok: false, error: 'Unauthorized' });
            return;
        }
        if (!auth.info.permissions.canLockSleep) {
            addActivity(auth.info.name, 'denied', 'Blocked Privacy Lock (permission denied)');
            await emitAdminUpdate();
            const msg = 'Your role does not allow locking this PC.';
            socket.emit('command_status', { success: false, message: msg });
            if (typeof ack === 'function') ack({ ok: false, error: msg });
            return;
        }
        const res = winCtrl.lockPrivacy();
        if (!res.ok) {
            const msg = res.error || 'Could not enable Privacy Lock.';
            socket.emit('command_status', { success: false, message: msg });
            if (typeof ack === 'function') ack({ ok: false, error: msg });
            return;
        }
        addActivity(auth.info.name, 'power', 'Enabled Privacy Lock');
        await emitAdminUpdate();
        const msg = IS_WINDOWS ? 'Privacy Lock enabled' : 'Privacy Lock enabled (preview)';
        socket.emit('command_status', { success: true, message: msg });
        if (typeof ack === 'function') ack({ ok: true, message: msg });
    });

    socket.on('privacy_unlock', async (ack) => {
        const auth = getAuthDevice();
        if (!auth) {
            socket.emit('auth_required');
            if (typeof ack === 'function') ack({ ok: false, error: 'Unauthorized' });
            return;
        }
        if (!auth.info.permissions.canLockSleep) {
            const msg = 'Your role does not allow unlocking this PC.';
            socket.emit('command_status', { success: false, message: msg });
            if (typeof ack === 'function') ack({ ok: false, error: msg });
            return;
        }
        winCtrl.unlockPrivacy();
        addActivity(auth.info.name, 'power', 'Unlocked Privacy Lock');
        await emitAdminUpdate();
        const msg = IS_WINDOWS ? 'PC unlocked!' : 'PC unlocked (preview)';
        socket.emit('command_status', { success: true, message: msg });
        if (typeof ack === 'function') ack({ ok: true, message: msg });
    });

    socket.on('volume_set', (payload) => {
        const auth = getAuthDevice();
        if (!auth) return;
        const level = typeof payload === 'object' ? payload?.level : payload;
        winCtrl.setVolume(level);
    });

    socket.on('volume_mute', (payload) => {
        const auth = getAuthDevice();
        if (!auth) { socket.emit('auth_required'); return; }
        const muted = typeof payload === 'object' && typeof payload?.muted === 'boolean' ? payload.muted : undefined;
        winCtrl.setMute(muted);
    });

    socket.on('volume_refresh', () => {
        const auth = getAuthDevice();
        if (!auth) { socket.emit('auth_required'); return; }
        winCtrl.refreshVolume();
        const st = winCtrl.getState();
        socket.emit('volume_state', { level: st.volume, muted: st.muted });
    });

    socket.on('mouse_move', (payload) => {
        const auth = getAuthDevice();
        if (!auth || !payload) return;
        winCtrl.moveMouse(payload.dx, payload.dy);
    });

    socket.on('mouse_click', (payload) => {
        const auth = getAuthDevice();
        if (!auth) { socket.emit('auth_required'); return; }
        winCtrl.clickMouse(payload?.button || 'left');
    });

    socket.on('mouse_scroll', (payload) => {
        const auth = getAuthDevice();
        if (!auth || !payload) return;
        winCtrl.scrollMouse(payload.delta);
    });

    socket.on('keyboard_text', (payload) => {
        const auth = getAuthDevice();
        if (!auth) { socket.emit('auth_required'); return; }
        if (!payload) return;
        const ok = winCtrl.sendText(payload.text);
        if (ok) {
            socket.emit('command_status', {
                success: true,
                message: IS_WINDOWS ? 'Typed on PC' : 'Simulated typing on PC'
            });
        }
    });

    socket.on('keyboard_key', (payload) => {
        const auth = getAuthDevice();
        if (!auth) { socket.emit('auth_required'); return; }
        if (!payload) return;
        winCtrl.sendKey(payload.key);
    });

    socket.on('media_action', (payload) => {
        const auth = getAuthDevice();
        if (!auth) { socket.emit('auth_required'); return; }
        const raw = typeof payload === 'string' ? payload : payload?.action;
        const action = sanitizeMediaAction(raw);
        if (!action) {
            socket.emit('command_status', { success: false, message: 'Unknown media action' });
            return;
        }
        winCtrl.sendMediaAction(action);
    });

    socket.on('brightness_set', async (payload, ack) => {
        const cb = typeof payload === 'function' ? payload : ack;
        const auth = getAuthDevice();
        if (!auth) {
            socket.emit('auth_required');
            if (typeof cb === 'function') cb({ ok: false, error: 'Unauthorized' });
            return;
        }
        const rawLevel = typeof payload === 'object' ? payload?.level : payload;
        const clamped = clampPercentage(rawLevel, 50);
        const res = await winCtrl.setBrightness(clamped);
        if (res.ok) {
            broadcastToAuthedDevices('brightness_state', { level: res.level, supported: res.supported });
        } else if (res.error) {
            socket.emit('command_status', { success: false, message: res.error });
        }
        if (typeof cb === 'function') cb(res);
    });

    socket.on('system_shortcut', async (payload) => {
        const auth = getAuthDevice();
        if (!auth) { socket.emit('auth_required'); return; }
        if (!auth.info.permissions.canLockSleep) {
            socket.emit('command_status', { success: false, message: 'Restricted by PC owner.' });
            return;
        }
        const raw = typeof payload === 'string' ? payload : payload?.name;
        const name = sanitizeShortcutName(raw);
        if (!name) {
            socket.emit('command_status', { success: false, message: 'Unknown shortcut' });
            return;
        }
        winCtrl.sendShortcut(name);
    });

    socket.on('clipboard_set', async (payload, ack) => {
        const cb = typeof payload === 'function' ? payload : ack;
        const auth = getAuthDevice();
        if (!auth) {
            socket.emit('auth_required');
            if (typeof cb === 'function') cb({ ok: false, error: 'Unauthorized' });
            return;
        }
        if (!auth.info.permissions.canLockSleep) {
            const msg = 'Your role does not allow editing the PC clipboard.';
            socket.emit('command_status', { success: false, message: msg });
            if (typeof cb === 'function') cb({ ok: false, error: msg });
            return;
        }
        const text = typeof payload?.text === 'string' ? payload.text : '';
        if (!text.trim()) {
            if (typeof cb === 'function') cb({ ok: false, error: 'Enter text to copy first.' });
            return;
        }
        const paste = Boolean(payload?.paste);
        const sent = winCtrl.setClipboard(text, paste);
        const msg = sent
            ? (paste ? (IS_WINDOWS ? 'Sent & pasted on PC' : 'Simulated paste on PC') : (IS_WINDOWS ? 'Copied to PC clipboard' : 'Copied to preview clipboard'))
            : 'Could not update PC clipboard';
        socket.emit('command_status', { success: Boolean(sent), message: msg });
        if (typeof cb === 'function') cb({ ok: Boolean(sent), message: msg });
    });

    socket.on('clipboard_get', async (ack) => {
        const auth = getAuthDevice();
        if (!auth) {
            socket.emit('auth_required');
            if (typeof ack === 'function') ack({ ok: false, error: 'Unauthorized' });
            return;
        }
        if (!auth.info.permissions.canLockSleep) {
            const msg = 'Your role does not allow reading the PC clipboard.';
            socket.emit('command_status', { success: false, message: msg });
            if (typeof ack === 'function') ack({ ok: false, error: msg });
            return;
        }
        const res = await winCtrl.getClipboard();
        if (typeof ack === 'function') ack(res);
        else socket.emit('clipboard_data', res);
    });

    socket.on('screen_capture', async (ack) => {
        const auth = getAuthDevice();
        if (!auth) {
            socket.emit('auth_required');
            if (typeof ack === 'function') ack({ ok: false, error: 'Unauthorized' });
            return;
        }
        if (!auth.info.permissions.canLockSleep) {
            if (typeof ack === 'function') ack({ ok: false, error: 'Your role does not allow viewing the PC screen.' });
            return;
        }
        touchDeviceLastSeen(auth.token);
        const res = await winCtrl.captureScreen();
        if (typeof ack === 'function') ack(res);
    });

    socket.on('screen_tap', async (payload, ack) => {
        const cb = typeof payload === 'function' ? payload : ack;
        const auth = getAuthDevice();
        if (!auth) {
            socket.emit('auth_required');
            if (typeof cb === 'function') cb({ ok: false, error: 'Unauthorized' });
            return;
        }
        if (!auth.info.permissions.canLockSleep) {
            const msg = 'Your role does not allow remote screen control.';
            socket.emit('command_status', { success: false, message: msg });
            if (typeof cb === 'function') cb({ ok: false, error: msg });
            return;
        }
        const nx = Number(payload?.nx);
        const ny = Number(payload?.ny);
        const button = payload?.button === 'right' ? 'right' : payload?.button === 'double' ? 'double' : 'left';
        const ok = winCtrl.tapScreenNormalized(nx, ny, button);
        if (!ok) {
            if (typeof cb === 'function') cb({ ok: false, error: 'Invalid screen tap coordinates.' });
            return;
        }
        touchDeviceLastSeen(auth.token);
        if (typeof cb === 'function') cb({ ok: true, simulated: !IS_WINDOWS });
    });

    socket.on('open_url_on_pc', async (payload, ack) => {
        const cb = typeof payload === 'function' ? payload : ack;
        const auth = getAuthDevice();
        if (!auth) {
            socket.emit('auth_required');
            if (typeof cb === 'function') cb({ ok: false, error: 'Unauthorized' });
            return;
        }
        if (!auth.info.permissions.canLockSleep) {
            const msg = 'Your role does not allow opening links on this PC.';
            socket.emit('command_status', { success: false, message: msg });
            if (typeof cb === 'function') cb({ ok: false, error: msg });
            return;
        }
        const safeUrl = normalizeSafeHttpUrl(payload?.url);
        if (!safeUrl) {
            const msg = 'Enter a valid website link (e.g. youtube.com)';
            socket.emit('command_status', { success: false, message: msg });
            if (typeof cb === 'function') cb({ ok: false, error: msg });
            return;
        }
        touchDeviceLastSeen(auth.token);
        launchWindowsTarget(safeUrl);
        addActivity(auth.info.name, 'workspace', `Opened URL "${safeUrl}"`);
        await emitAdminUpdate();
        const msg = IS_WINDOWS ? 'Opened link on PC' : `Simulated opening ${safeUrl}`;
        socket.emit('command_status', { success: true, message: msg });
        if (typeof cb === 'function') cb({ ok: true, url: safeUrl, message: msg });
    });

    socket.on('system_stats_get', async (ack) => {
        const auth = getAuthDevice();
        if (!auth) {
            socket.emit('auth_required');
            if (typeof ack === 'function') ack({ ok: false, error: 'Unauthorized' });
            return;
        }
        const stats = await winCtrl.getSystemStats();
        if (typeof ack === 'function') ack(stats);
    });

    socket.on('running_apps_get', async (ack) => {
        const auth = getAuthDevice();
        if (!auth) {
            socket.emit('auth_required');
            if (typeof ack === 'function') ack({ ok: false, apps: [], error: 'Unauthorized' });
            return;
        }
        if (!auth.info.permissions.canLockSleep) {
            if (typeof ack === 'function') ack({ ok: false, apps: [], error: 'Restricted by PC owner.' });
            return;
        }
        const res = await winCtrl.getRunningApps();
        if (typeof ack === 'function') ack(res);
    });

    socket.on('running_app_action', async (payload, ack) => {
        const auth = getAuthDevice();
        if (!auth) {
            socket.emit('auth_required');
            if (typeof ack === 'function') ack({ ok: false, error: 'Unauthorized' });
            return;
        }
        if (!auth.info.permissions.canLockSleep) {
            const msg = 'Your role does not allow managing PC windows.';
            socket.emit('command_status', { success: false, message: msg });
            if (typeof ack === 'function') ack({ ok: false, error: msg });
            return;
        }
        const pid = Number(payload?.pid);
        const action = payload?.action === 'close' ? 'close' : payload?.action === 'focus' ? 'focus' : null;
        if (!isValidAppPid(pid) || !action) {
            if (typeof ack === 'function') ack({ ok: false, error: 'Invalid window request.' });
            return;
        }
        const res = await winCtrl.manageRunningApp(pid, action);
        if (res.ok) {
            const verb = action === 'focus' ? 'Focused' : 'Closed';
            addActivity(auth.info.name, 'workspace', `${verb} PC window "${res.name || res.title || pid}"`);
            await emitAdminUpdate();
            socket.emit('command_status', {
                success: true,
                message: `${verb} ${res.name || 'window'}`
            });
        } else {
            socket.emit('command_status', { success: false, message: res.error || 'Could not update window' });
        }
        if (typeof ack === 'function') ack(res);
    });

    socket.on('sleep_timer_set', async (payload, ack) => {
        const cb = typeof payload === 'function' ? payload : ack;
        const auth = getAuthDevice();
        if (!auth) {
            socket.emit('auth_required');
            if (typeof cb === 'function') cb({ ok: false, error: 'Unauthorized' });
            return;
        }
        const check = normalizeSleepTimerRequest(payload, auth.info.permissions);
        if (!check.ok) {
            if (check.denied) {
                addActivity(auth.info.name, 'denied', `Blocked timer "${payload?.action}" (permission denied)`);
                await emitAdminUpdate();
            }
            socket.emit('command_status', { success: false, message: check.error });
            if (typeof cb === 'function') cb({ ok: false, error: check.error });
            return;
        }

        if (check.cancel) {
            clearActiveSleepTimer();
            const timerPayload = getSleepTimerPayload();
            addActivity(auth.info.name, 'power', 'Cancelled sleep timer');
            broadcastToAuthedDevices('sleep_timer_update', timerPayload);
            await emitAdminUpdate();
            socket.emit('command_status', { success: true, message: 'Sleep timer cancelled' });
            if (typeof cb === 'function') cb({ ok: true, timer: timerPayload });
            return;
        }

        const timerPayload = scheduleSleepTimer({
            minutes: check.minutes,
            action: check.action,
            setBy: auth.info.name
        });
        const labelMap = { sleep: 'Sleep', lock: 'Lock', privacy_lock: 'Privacy Lock', display_off: 'Screen Off', restart: 'Restart', shutdown: 'Shut Down' };
        const actionLabel = labelMap[check.action] || check.action;
        addActivity(auth.info.name, 'power', `Scheduled ${actionLabel} in ${check.minutes}m`);
        broadcastToAuthedDevices('sleep_timer_update', timerPayload);
        await emitAdminUpdate();
        socket.emit('command_status', {
            success: true,
            message: `${actionLabel} scheduled in ${check.minutes}m`
        });
        if (typeof cb === 'function') cb({ ok: true, timer: timerPayload });
    });

    socket.on('disconnect', async () => {
        socketLastLaunch.delete(socket.id);
        socketLastPower.delete(socket.id);
        if (socket.data.deviceId) {
            markSocketOffline(socket.data.deviceId, socket.id);
            await emitAdminUpdate();
        }
    });
});

process.on('SIGINT', () => { clearActiveSleepTimer(); winCtrl.shutdown(); process.exit(0); });
process.on('SIGTERM', () => { clearActiveSleepTimer(); winCtrl.shutdown(); process.exit(0); });

// Clean up expired admin sessions & stale rate limits hourly
setInterval(() => {
    const now = Date.now();
    for (const [tok, exp] of adminSessions.entries()) {
        if (now > exp) adminSessions.delete(tok);
    }
    for (const [ip, rec] of pairAttemptsByIp.entries()) {
        if (rec.lockedUntil && now > rec.lockedUntil + PAIR_LOCKOUT_MS) {
            pairAttemptsByIp.delete(ip);
        }
    }
}, 60 * 60 * 1000).unref();

server.on('error', (err) => {
    if (err && err.code === 'EADDRINUSE') {
        console.log(`Relay is already running on port ${PORT}.`);
        process.exit(0);
    }
    console.error(`Server error: ${err.message}`);
    process.exit(1);
});

server.listen(PORT, '0.0.0.0', () => {
    const cfg = loadConfig();
    console.log(`Relay v${APP_VERSION}`);
    console.log(`  PC Name:      ${cfg.pcName}`);
    console.log(`  Mobile URL:   http://${getActiveIp(cfg)}:${PORT}`);
    console.log(`  Admin Panel:  http://localhost:${PORT}/admin`);
    console.log(`  Pairing Code: ${pairingCode}`);
    // Ensure Windows auto-start is active automatically unless explicitly turned off in Admin
    if (IS_WINDOWS && cfg.autoStart !== false) {
        syncWindowsAutostart(true).catch(() => {});
    }
});