document.addEventListener('DOMContentLoaded', () => {
    // Pairing screen elements
    const pairingScreen = document.getElementById('pairing-screen');
    const pairTitle = document.getElementById('pair-title');
    const pairSubtitle = document.getElementById('pair-subtitle');
    const deviceNameInput = document.getElementById('device-name-input');
    const pairInput = document.getElementById('pair-code-input');
    const pairBtn = document.getElementById('pair-btn');
    const pairError = document.getElementById('pair-error');
    const pairingPausedNote = document.getElementById('pairing-paused-note');
    const connStatus = document.getElementById('conn-status');
    const connStatusText = document.getElementById('conn-status-text');
    const retryConnBtn = document.getElementById('retry-conn-btn');
    const switchServerPairBtn = document.getElementById('switch-server-pair-btn');

    // Dashboard elements
    const mainDashboard = document.getElementById('main-dashboard');
    const offlineBanner = document.getElementById('offline-banner');
    const bannerWakeBtn = document.getElementById('banner-wake-btn');
    const bannerReconnectBtn = document.getElementById('banner-reconnect-btn');
    const wakePcBtn = document.getElementById('wake-pc-btn');
    const switchServerBtn = document.getElementById('switch-server-btn');
    const switchServerSep = document.getElementById('switch-server-sep');
    const pcNameTitle = document.getElementById('pc-name-title');
    const deviceNameLabel = document.getElementById('device-name-label');
    const deviceRoleLabel = document.getElementById('device-role-label');
    const statusIndicator = document.getElementById('status-indicator');
    const statusText = document.getElementById('status-text');
    const powerHint = document.getElementById('power-hint');
    const workspaceContainer = document.getElementById('workspace-buttons');
    const tabShared = document.getElementById('tab-shared');
    const tabPersonal = document.getElementById('tab-personal');
    const editBtn = document.getElementById('edit-btn');
    const renameBtn = document.getElementById('rename-btn');
    const unlinkBtn = document.getElementById('unlink-btn');
    const toastEl = document.getElementById('toast');

    // Workspace editor modal
    const modal = document.getElementById('editor-modal');
    const editorTitle = document.getElementById('editor-title');
    const editorScopeNote = document.getElementById('editor-scope-note');
    const editorContainer = document.getElementById('workspace-editor-container');

    // App picker modal
    const appPickerModal = document.getElementById('app-picker-modal');
    const appPickerTitle = document.getElementById('app-picker-title');
    const appPickerSearch = document.getElementById('app-picker-search');
    const appPickerTabs = document.getElementById('app-picker-tabs');
    const appPickerStatus = document.getElementById('app-picker-status');
    const appPickerRescan = document.getElementById('app-picker-rescan');
    const appPickerList = document.getElementById('app-picker-list');
    const appPickerSummary = document.getElementById('app-picker-summary');
    const appPickerDone = document.getElementById('app-picker-done');
    const appPickerClose = document.getElementById('close-app-picker');

    // Rename modal
    const renameModal = document.getElementById('rename-modal');
    const renameInput = document.getElementById('rename-input');
    const renameSave = document.getElementById('rename-save');
    const renameCancel = document.getElementById('rename-cancel');
    const renameClose = document.getElementById('rename-close');

    // Confirm modal
    const confirmModal = document.getElementById('confirm-modal');
    const confirmTitle = document.getElementById('confirm-title');
    const confirmMessage = document.getElementById('confirm-message');
    const confirmOk = document.getElementById('confirm-ok');
    const confirmCancel = document.getElementById('confirm-cancel');
    const confirmClose = document.getElementById('confirm-close');
    const confirmScheduleBtn = document.getElementById('confirm-schedule-btn');

    const QUICK_APPS = [
        { label: 'Spotify', value: 'https://open.spotify.com' },
        { label: 'YouTube', value: 'https://www.youtube.com' },
        { label: 'GitHub', value: 'https://github.com' },
        { label: 'Gmail', value: 'https://mail.google.com' },
        { label: 'Calendar', value: 'https://calendar.google.com' },
        { label: 'Notion', value: 'https://www.notion.so' },
        { label: 'Discord', value: 'discord' },
        { label: 'Slack', value: 'slack' },
        { label: 'Telegram', value: 'telegram' },
        { label: 'Steam', value: 'steam' },
        { label: 'VS Code', value: 'code' },
        { label: 'Chrome', value: 'chrome' },
        { label: 'Edge', value: 'msedge' },
        { label: 'Explorer', value: 'explorer' },
        { label: 'Notepad', value: 'notepad' },
        { label: 'Terminal', value: 'wt' },
        { label: 'Calculator', value: 'calc' },
        { label: 'Settings', value: 'ms-settings:' }
    ];

    const ROLE_LABELS = {
        owner: 'Owner',
        member: 'Member',
        guest: 'Guest'
    };

    let state = {
        pcName: 'Relay',
        pairingEnabled: true,
        device: null,
        sharedWorkspaces: {},
        personalWorkspaces: {},
        privacyLocked: false,
        volume: 50,
        muted: false,
        brightness: 75,
        brightnessSupported: true,
        sleepTimer: { active: false, endsAt: null, action: null, setBy: null, remainingSeconds: 0 },
        systemStats: null,
        pulledClipboard: '',
        activeScope: 'shared', // 'shared' | 'personal'
        draftWorkspaces: {}
    };
    let selectedTimerAction = 'sleep';

    // Privacy Lock, Volume, Media, Brightness & Trackpad elements
    const privacyLockBtn = document.getElementById('privacy-lock-btn');
    const privacyLockSub = privacyLockBtn ? privacyLockBtn.querySelector('.privacy-sublabel') : null;
    const unlockPcBtn = document.getElementById('unlock-pc-btn');
    const unlockPcSub = document.getElementById('unlock-pc-sub');
    const displayOffBtn = document.getElementById('display-off-btn');
    const volumeSlider = document.getElementById('volume-slider');
    const volumeLevelLabel = document.getElementById('volume-level-label');
    const volumeMuteBtn = document.getElementById('volume-mute-btn');
    const volumeIconOn = document.getElementById('volume-icon-on');
    const volumeIconOff = document.getElementById('volume-icon-off');
    const volumeDownBtn = document.getElementById('volume-down-btn');
    const volumeUpBtn = document.getElementById('volume-up-btn');
    const brightnessControlsRow = document.getElementById('brightness-controls-row');
    const brightnessSlider = document.getElementById('brightness-slider');
    const brightnessLevelLabel = document.getElementById('brightness-level-label');
    const trackpadModal = document.getElementById('trackpad-modal');
    const expandTrackpadBtn = document.getElementById('expand-trackpad-btn');
    const closeTrackpadModal = document.getElementById('close-trackpad-modal');
    const inlineTrackpad = document.getElementById('inline-trackpad');
    const modalTrackpad = document.getElementById('modal-trackpad');
    const remoteKbInput = document.getElementById('remote-kb-input');
    const remoteKbSend = document.getElementById('remote-kb-send');
    const modalKbInput = document.getElementById('modal-kb-input');
    const modalKbSend = document.getElementById('modal-kb-send');

    // System, Clipboard, Screen Peek, Sleep Timer, Running Apps elements
    const openScreenBtn = document.getElementById('open-screen-btn');
    const openTimerBtn = document.getElementById('open-timer-btn');
    const sleepTimerBanner = document.getElementById('sleep-timer-banner');
    const sleepTimerBannerText = document.getElementById('sleep-timer-banner-text');
    const bannerCancelTimerBtn = document.getElementById('banner-cancel-timer-btn');
    const openAppsBtn = document.getElementById('open-apps-btn');
    const refreshStatsBtn = document.getElementById('refresh-stats-btn');
    const systemVitalsLine = document.getElementById('system-vitals-line');
    const clipboardInput = document.getElementById('clipboard-input');
    const clipboardSendBtn = document.getElementById('clipboard-send-btn');
    const clipboardPasteBtn = document.getElementById('clipboard-paste-btn');
    const clipboardOpenUrlBtn = document.getElementById('clipboard-open-url-btn');
    const clipboardPullBtn = document.getElementById('clipboard-pull-btn');
    const clipboardPreviewRow = document.getElementById('clipboard-preview-row');
    const clipboardPreviewText = document.getElementById('clipboard-preview-text');
    const clipboardCopyLocalBtn = document.getElementById('clipboard-copy-local-btn');

    const sleepTimerModal = document.getElementById('sleep-timer-modal');
    const closeTimerModal = document.getElementById('close-timer-modal');
    const timerModalActive = document.getElementById('timer-modal-active');
    const timerModalCountdown = document.getElementById('timer-modal-countdown');
    const timerModalStatus = document.getElementById('timer-modal-status');
    const timerCancelBtn = document.getElementById('timer-cancel-btn');
    const timerCustomMinutes = document.getElementById('timer-custom-minutes');
    const timerStartBtn = document.getElementById('timer-start-btn');
    const timerCloseBtn = document.getElementById('timer-close-btn');

    const screenModal = document.getElementById('screen-modal');
    const closeScreenModal = document.getElementById('close-screen-modal');
    const screenPreviewFrame = document.getElementById('screen-preview-frame');
    const screenPreviewImg = document.getElementById('screen-preview-img');
    const screenTapDot = document.getElementById('screen-tap-dot');
    const screenPlaceholder = document.getElementById('screen-placeholder');
    const screenStatusText = document.getElementById('screen-status-text');
    const screenRefreshBtn = document.getElementById('screen-refresh-btn');
    const screenAutoBtn = document.getElementById('screen-auto-btn');
    const screenPrivacyBtn = document.getElementById('screen-privacy-btn');

    const runningAppsModal = document.getElementById('running-apps-modal');
    const closeAppsModal = document.getElementById('close-apps-modal');
    const appsRefreshBtn = document.getElementById('apps-refresh-btn');
    const runningAppsStatus = document.getElementById('running-apps-status');
    const runningAppsList = document.getElementById('running-apps-list');

    let isPairing = false;
    let pairTimeoutId = null;
    let cooldownTimerId = null;
    let toastTimeoutId = null;
    let myToken = null;
    let isConnected = false;
    const isAndroidApp = Boolean(window.AndroidApp && typeof window.AndroidApp.changeServer === 'function');
    const hasNativeWol = Boolean(window.AndroidApp && typeof window.AndroidApp.wakePc === 'function');

    function syncWolToAndroid(wolPayload, canWake) {
        if (!window.AndroidApp) return;
        try {
            if (canWake && wolPayload && wolPayload.macAddress) {
                if (typeof window.AndroidApp.saveWolDetails === 'function') {
                    window.AndroidApp.saveWolDetails(
                        wolPayload.macAddress,
                        wolPayload.broadcastIp || '255.255.255.255',
                        wolPayload.lastKnownIp || '',
                        state.pcName || 'PC'
                    );
                } else if (typeof window.AndroidApp.saveWolInfo === 'function') {
                    window.AndroidApp.saveWolInfo(wolPayload.macAddress, wolPayload.broadcastIp || '255.255.255.255');
                }
            } else if (!canWake && typeof window.AndroidApp.clearWolInfo === 'function') {
                window.AndroidApp.clearWolInfo();
            }
        } catch {
            // ignore bridge errors
        }
    }

    function clearWolOnAndroid() {
        try {
            if (window.AndroidApp && typeof window.AndroidApp.clearWolInfo === 'function') {
                window.AndroidApp.clearWolInfo();
            }
        } catch {
            // ignore bridge errors
        }
    }

    function triggerWakePc() {
        haptic(22);
        if (window.AndroidApp && typeof window.AndroidApp.wakePc === 'function') {
            window.AndroidApp.wakePc();
            return;
        }
        if (window.AndroidApp) {
            showToast('Update the Android app (rebuild & reinstall from the latest android-app folder) to enable Wake-on-LAN.', true);
            return;
        }
        showToast('Wake-on-LAN requires the Android app (browsers cannot send UDP wake packets).', true);
    }

    window.__pcccOnWakeResult = (ok, message) => {
        showToast(message || (ok ? 'Wake signal sent!' : 'Could not send wake signal'), !ok);
    };

    function haptic(ms = 14) {
        try {
            if (window.AndroidApp && typeof window.AndroidApp.vibrate === 'function') {
                window.AndroidApp.vibrate(ms);
            } else if (navigator.vibrate) {
                navigator.vibrate(ms);
            }
        } catch {
            // ignore unsupported vibration APIs
        }
    }

    const pairScanQrBtn = document.getElementById('pair-scan-qr-btn');
    const footerScanQrBtn = document.getElementById('footer-scan-qr-btn');
    const footerScanQrSep = document.getElementById('footer-scan-qr-sep');

    function triggerNativeQrScanner() {
        haptic(14);
        if (window.AndroidApp && typeof window.AndroidApp.scanQr === 'function') {
            window.AndroidApp.scanQr();
            return;
        }
        showToast('Update the Android app from Android Studio to use the QR scanner.', true);
    }

    if (isAndroidApp) {
        const openAdminWrap = document.getElementById('open-admin-wrap');
        if (openAdminWrap) openAdminWrap.classList.add('hidden');
        switchServerPairBtn.classList.remove('hidden');
        switchServerBtn.classList.remove('hidden');
        switchServerSep.classList.remove('hidden');
        if (pairScanQrBtn) {
            pairScanQrBtn.classList.remove('hidden');
            pairScanQrBtn.addEventListener('click', triggerNativeQrScanner);
        }
        if (footerScanQrBtn && footerScanQrSep) {
            footerScanQrBtn.classList.remove('hidden');
            footerScanQrSep.classList.remove('hidden');
            footerScanQrBtn.addEventListener('click', triggerNativeQrScanner);
        }
        const goSwitchServer = () => {
            haptic(12);
            window.AndroidApp.changeServer();
        };
        switchServerPairBtn.addEventListener('click', goSwitchServer);
        switchServerBtn.addEventListener('click', goSwitchServer);
    }

    // Register network-first PWA service worker (browser only)
    if ('serviceWorker' in navigator && !isAndroidApp && /^https?:$/.test(window.location.protocol)) {
        window.addEventListener('load', () => {
            navigator.serviceWorker.register('/sw.js').catch(() => {});
        });
    }

    try {
        myToken = localStorage.getItem('pc_token');
    } catch {
        myToken = null;
    }

    // Restore token from native Android SharedPreferences if WebView localStorage was cleared or PC IP changed
    if (!myToken && window.AndroidApp && typeof window.AndroidApp.getAuthToken === 'function') {
        try {
            const nativeToken = String(window.AndroidApp.getAuthToken() || '').trim();
            if (nativeToken) {
                myToken = nativeToken;
                try { localStorage.setItem('pc_token', nativeToken); } catch {}
            }
        } catch {
            // ignore bridge error
        }
    } else if (myToken && window.AndroidApp && typeof window.AndroidApp.saveAuthToken === 'function') {
        try {
            window.AndroidApp.saveAuthToken(myToken);
        } catch {
            // ignore bridge error
        }
    }

    // Auto-pair immediately if opened from a QR code link (?code=123456)
    let pendingQrCode = null;
    try {
        const params = new URLSearchParams(window.location.search);
        const qrCode = (params.get('code') || '').replace(/\D/g, '').slice(0, 6);
        if (qrCode.length === 6) {
            pendingQrCode = qrCode;
            pairInput.value = qrCode;
            // Remove code from address bar cleanly
            window.history.replaceState({}, '', window.location.pathname);
        }
    } catch {
        // Ignore URL parsing errors
    }

    let autoPairTimerId = null;
    function tryAutoPairFromQr() {
        if (!pendingQrCode || !socket.connected || !state.pairingEnabled || isPairing) return;
        const codeToUse = pendingQrCode;
        pendingQrCode = null;
        clearTimeout(autoPairTimerId);
        pairInput.value = codeToUse;
        setConnStatus('connecting', 'Connecting from QR code…');
        submitPairing();
    }

    function saveCachedMeta(pcName, deviceName, role) {
        try {
            localStorage.setItem('relay_meta', JSON.stringify({ pcName, deviceName, role }));
        } catch {
            // ignore
        }
    }

    function restoreCachedMeta() {
        try {
            const raw = localStorage.getItem('relay_meta');
            if (!raw) return;
            const meta = JSON.parse(raw);
            if (meta?.pcName) {
                state.pcName = meta.pcName;
                pcNameTitle.textContent = meta.pcName;
            }
            if (meta?.deviceName) deviceNameLabel.textContent = meta.deviceName;
            if (meta?.role) {
                deviceRoleLabel.textContent = ROLE_LABELS[meta.role] || meta.role;
                deviceRoleLabel.className = `role-badge role-${meta.role}`;
            }
        } catch {
            // ignore
        }
    }

    function clearCachedMeta() {
        try { localStorage.removeItem('relay_meta'); } catch {}
    }

    function saveToken(token) {
        myToken = token || null;
        try {
            if (myToken) localStorage.setItem('pc_token', myToken);
            else localStorage.removeItem('pc_token');
        } catch {
            // Ignore storage errors
        }
        try {
            if (window.AndroidApp) {
                if (myToken && typeof window.AndroidApp.saveAuthToken === 'function') {
                    window.AndroidApp.saveAuthToken(myToken);
                } else if (!myToken && typeof window.AndroidApp.clearAuthToken === 'function') {
                    window.AndroidApp.clearAuthToken();
                }
            }
        } catch {
            // Ignore bridge errors
        }
        if (!myToken) clearCachedMeta();
    }

    function showToast(message, isError = false) {
        toastEl.textContent = message;
        toastEl.classList.remove('hidden', 'toast-error');
        if (isError) toastEl.classList.add('toast-error');
        clearTimeout(toastTimeoutId);
        toastTimeoutId = setTimeout(() => toastEl.classList.add('hidden'), 2800);
    }

    function openConfirm(title, message, options = {}) {
        return new Promise((resolve) => {
            confirmTitle.textContent = title;
            confirmMessage.textContent = message;
            const scheduleAction = options && options.scheduleAction ? String(options.scheduleAction) : '';
            if (confirmScheduleBtn) {
                confirmScheduleBtn.classList.toggle('hidden', !scheduleAction);
                if (scheduleAction) {
                    confirmScheduleBtn.textContent = `Set ${title} Timer Instead`;
                }
            }
            confirmModal.classList.remove('hidden');

            const cleanup = (result) => {
                confirmModal.classList.add('hidden');
                confirmOk.removeEventListener('click', onOk);
                confirmCancel.removeEventListener('click', onCancel);
                confirmClose.removeEventListener('click', onCancel);
                if (confirmScheduleBtn) confirmScheduleBtn.removeEventListener('click', onSchedule);
                resolve(result);
            };
            const onOk = () => cleanup(true);
            const onCancel = () => cleanup(false);
            const onSchedule = () => {
                cleanup(false);
                if (scheduleAction) openTimerModalWithAction(scheduleAction);
            };

            confirmOk.addEventListener('click', onOk);
            confirmCancel.addEventListener('click', onCancel);
            confirmClose.addEventListener('click', onCancel);
            if (confirmScheduleBtn) confirmScheduleBtn.addEventListener('click', onSchedule);
        });
    }

    function setPairError(message) {
        if (message) {
            pairError.textContent = message;
            pairError.classList.add('show');
        } else {
            pairError.classList.remove('show');
        }
    }

    function setConnStatus(statusClass, text) {
        connStatus.className = `conn-status ${statusClass}`;
        connStatusText.textContent = text;
    }

    function setPairingBusy(busy) {
        isPairing = busy;
        pairBtn.disabled = busy || !state.pairingEnabled || Boolean(cooldownTimerId);
        pairBtn.textContent = busy ? 'Connecting…' : 'Connect';
    }

    function startCooldown(seconds) {
        clearInterval(cooldownTimerId);
        let remaining = Math.max(1, Math.floor(seconds));
        pairBtn.disabled = true;
        pairBtn.textContent = `Wait ${remaining}s`;
        cooldownTimerId = setInterval(() => {
            remaining -= 1;
            if (remaining <= 0) {
                clearInterval(cooldownTimerId);
                cooldownTimerId = null;
                setPairingBusy(false);
                setPairError('');
            } else {
                pairBtn.textContent = `Wait ${remaining}s`;
            }
        }, 1000);
    }

    function showPairingScreen() {
        pairingScreen.classList.remove('hidden');
        mainDashboard.classList.add('hidden');
        setPairingBusy(false);
    }

    function showDashboard() {
        pairingScreen.classList.add('hidden');
        mainDashboard.classList.remove('hidden');
    }

    function getPerms() {
        return state.device?.permissions || {
            canLockSleep: false,
            canShutdown: false,
            canEditOwnWorkspaces: false,
            canEditSharedWorkspaces: false,
            canViewShared: true
        };
    }

    function applyDeviceState(payload) {
        if (!payload || typeof payload !== 'object') return;
        if (payload.pcName) state.pcName = payload.pcName;
        if (payload.device) state.device = payload.device;
        if (payload.sharedWorkspaces && typeof payload.sharedWorkspaces === 'object') {
            state.sharedWorkspaces = payload.sharedWorkspaces;
        }
        if (payload.personalWorkspaces && typeof payload.personalWorkspaces === 'object') {
            state.personalWorkspaces = payload.personalWorkspaces;
        }

        const perms = getPerms();
        pcNameTitle.textContent = state.pcName;
        const rawDevName = state.device?.name || 'My Device';
        const displayDevName = isAndroidApp && rawDevName === 'Android · Chrome'
            ? 'Android App'
            : rawDevName;
        deviceNameLabel.textContent = displayDevName;
        const roleKey = state.device?.role || 'member';
        deviceRoleLabel.textContent = ROLE_LABELS[roleKey] || roleKey;
        deviceRoleLabel.className = `role-badge role-${roleKey}`;
        saveCachedMeta(state.pcName, displayDevName, roleKey);

        // Toggle Shared tab visibility based on permission
        tabShared.classList.toggle('hidden', !perms.canViewShared);
        if (!perms.canViewShared && state.activeScope === 'shared') {
            state.activeScope = 'personal';
        }

        if (typeof payload.privacyLocked === 'boolean') state.privacyLocked = payload.privacyLocked;
        if (typeof payload.volume === 'number') state.volume = payload.volume;
        if (typeof payload.muted === 'boolean') state.muted = payload.muted;
        if (payload.sleepTimer && typeof payload.sleepTimer === 'object') {
            state.sleepTimer = payload.sleepTimer;
        }

        const canWake = Boolean(perms.canLockSleep || perms.canShutdown);
        syncWolToAndroid(payload.wol, canWake);

        updatePrivacyUi();
        updateVolumeUi();
        updateBrightnessUi();
        updateSleepTimerUi();
        updatePowerControls();
        updateWorkspaceTabs();
        renderWorkspaces();
    }

    function updatePrivacyUi() {
        const locked = Boolean(state.privacyLocked);
        if (privacyLockBtn) privacyLockBtn.classList.toggle('is-locked', locked);
        if (privacyLockSub) {
            privacyLockSub.textContent = locked
                ? 'Active on PC · Tap Unlock PC'
                : '12-hour clock · Low power';
        }
        if (unlockPcBtn) unlockPcBtn.classList.toggle('is-locked', locked);
        if (unlockPcSub) {
            unlockPcSub.textContent = locked
                ? 'PC is locked · Tap for fingerprint'
                : 'Opens Privacy Lock · Fingerprint';
        }
        if (screenPrivacyBtn) {
            screenPrivacyBtn.textContent = locked ? 'Unlock PC' : 'Privacy Lock';
            screenPrivacyBtn.classList.toggle('is-active-toggle', locked);
        }
    }

    function updateVolumeUi() {
        const lvl = Math.max(0, Math.min(100, Math.round(Number(state.volume) || 0)));
        const muted = Boolean(state.muted);
        if (volumeSlider && document.activeElement !== volumeSlider) {
            volumeSlider.value = String(lvl);
        }
        if (volumeLevelLabel) {
            volumeLevelLabel.textContent = muted ? 'Muted' : `${lvl}%`;
            volumeLevelLabel.classList.toggle('is-muted', muted);
        }
        if (volumeMuteBtn) volumeMuteBtn.classList.toggle('is-muted', muted);
        if (volumeIconOn) volumeIconOn.classList.toggle('hidden', muted);
        if (volumeIconOff) volumeIconOff.classList.toggle('hidden', !muted);
    }

    function updateBrightnessUi() {
        const supported = state.brightnessSupported !== false;
        if (brightnessControlsRow) {
            brightnessControlsRow.classList.toggle('is-unsupported', !supported);
        }
        if (!supported) {
            if (brightnessLevelLabel) brightnessLevelLabel.textContent = 'N/A';
            if (brightnessSlider) brightnessSlider.disabled = true;
            return;
        }
        const lvl = typeof state.brightness === 'number'
            ? Math.max(0, Math.min(100, Math.round(state.brightness)))
            : 75;
        if (brightnessSlider) {
            brightnessSlider.disabled = !isConnected;
            if (document.activeElement !== brightnessSlider) {
                brightnessSlider.value = String(lvl);
            }
        }
        if (brightnessLevelLabel) {
            brightnessLevelLabel.textContent = typeof state.brightness === 'number' ? `${lvl}%` : 'Auto';
        }
    }

    function updatePowerControls() {
        const perms = getPerms();
        document.querySelectorAll('.power-grid .btn[data-action]').forEach((btn) => {
            const permKey = btn.dataset.perm;
            const allowed = permKey ? Boolean(perms[permKey]) : false;
            btn.disabled = !isConnected || !allowed;
            btn.classList.toggle('btn-restricted', !allowed);
        });

        [privacyLockBtn, unlockPcBtn, displayOffBtn, openScreenBtn, openAppsBtn, clipboardSendBtn, clipboardPasteBtn, clipboardOpenUrlBtn, clipboardPullBtn].forEach((btn) => {
            if (!btn) return;
            const permKey = btn.dataset.perm || 'canLockSleep';
            const allowed = Boolean(perms[permKey]);
            btn.disabled = !isConnected || !allowed;
            btn.classList.toggle('btn-restricted', !allowed);
        });

        const canUseAnyTimer = Boolean(perms.canLockSleep || perms.canShutdown);
        if (openTimerBtn) {
            openTimerBtn.disabled = !isConnected || !canUseAnyTimer;
            openTimerBtn.classList.toggle('btn-restricted', !canUseAnyTimer);
        }

        document.querySelectorAll('.btn-shortcut[data-perm], .timer-action-btn[data-perm]').forEach((btn) => {
            const permKey = btn.dataset.perm;
            const allowed = permKey ? Boolean(perms[permKey]) : true;
            btn.disabled = !isConnected || !allowed;
            btn.classList.toggle('btn-restricted', !allowed);
        });

        // Reset selected timer action if current choice is no longer permitted
        const isShutdownChoice = selectedTimerAction === 'shutdown' || selectedTimerAction === 'restart';
        if (isShutdownChoice && !perms.canShutdown) {
            selectedTimerAction = 'sleep';
        } else if (!isShutdownChoice && !perms.canLockSleep && perms.canShutdown) {
            selectedTimerAction = 'shutdown';
        }
        document.querySelectorAll('.timer-action-btn[data-timer-action]').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.timerAction === selectedTimerAction);
        });
        updateTimerStartButtonUi();
        if (timerStartBtn) {
            timerStartBtn.disabled = !isConnected || !canUseAnyTimer;
        }

        document.querySelectorAll('.btn-media').forEach((btn) => {
            btn.disabled = !isConnected;
        });

        if (refreshStatsBtn) refreshStatsBtn.disabled = !isConnected;
        if (brightnessSlider) {
            brightnessSlider.disabled = !isConnected || state.brightnessSupported === false;
        }

        // Wake PC stays enabled even when the PC is asleep/offline!
        const canWake = Boolean(perms.canLockSleep || perms.canShutdown);
        if (wakePcBtn) {
            wakePcBtn.disabled = !canWake;
            wakePcBtn.classList.toggle('btn-restricted', !canWake);
        }
        if (bannerWakeBtn) {
            bannerWakeBtn.classList.toggle('hidden', !hasNativeWol || !canWake);
        }

        if (!perms.canLockSleep && !perms.canShutdown) {
            powerHint.textContent = 'View only';
        } else if (!perms.canShutdown) {
            powerHint.textContent = 'Sleep & Lock';
        } else {
            powerHint.textContent = '';
        }
    }

    function updateWorkspaceTabs() {
        const perms = getPerms();
        tabShared.classList.toggle('active', state.activeScope === 'shared');
        tabShared.setAttribute('aria-selected', String(state.activeScope === 'shared'));
        tabPersonal.classList.toggle('active', state.activeScope === 'personal');
        tabPersonal.setAttribute('aria-selected', String(state.activeScope === 'personal'));

        const canEdit = state.activeScope === 'shared'
            ? perms.canEditSharedWorkspaces
            : perms.canEditOwnWorkspaces;
        editBtn.disabled = !isConnected || !canEdit;
        editBtn.classList.toggle('hidden', !canEdit);
    }

    function renderWorkspaces() {
        workspaceContainer.innerHTML = '';
        const source = state.activeScope === 'shared'
            ? state.sharedWorkspaces
            : state.personalWorkspaces;
        const names = Object.keys(source || {});

        if (names.length === 0) {
            const perms = getPerms();
            const canEdit = state.activeScope === 'shared'
                ? perms.canEditSharedWorkspaces
                : perms.canEditOwnWorkspaces;
            const empty = document.createElement('p');
            empty.className = 'empty-state';
            empty.textContent = state.activeScope === 'shared'
                ? (canEdit ? 'No shared workspaces yet. Tap Manage to create one.' : 'No shared workspaces added by the PC owner yet.')
                : (canEdit ? 'No personal workspaces yet. Tap Manage to add your own.' : 'Your role cannot create personal workspaces.');
            workspaceContainer.appendChild(empty);
            return;
        }

        names.forEach((name) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn btn-workspace';
            btn.textContent = name;
            btn.disabled = !isConnected;
            btn.onclick = () => {
                if (!isConnected) {
                    showToast('Offline — cannot launch workspace', true);
                    return;
                }
                haptic(16);
                btn.textContent = 'Launching…';
                btn.disabled = true;
                socket.emit('launch_workspace', { scope: state.activeScope, name });
                setTimeout(() => {
                    btn.textContent = name;
                    btn.disabled = !isConnected;
                }, 1400);
            };
            workspaceContainer.appendChild(btn);
        });
    }

    // Initial state — stay on dashboard if already paired, never flash pairing screen
    setPairError('');
    if (myToken) {
        restoreCachedMeta();
        showDashboard();
        statusText.textContent = 'Connecting';
        setConnStatus('connecting', 'Reconnecting to PC…');
    } else {
        showPairingScreen();
    }
    updatePowerControls();

    if (typeof io !== 'function') {
        setConnStatus('error', 'Socket.io failed to load. Refresh the page.');
        setPairError('Unable to load Socket.io client library.');
        pairBtn.disabled = true;
        return;
    }

    const socket = io({
        transports: ['polling', 'websocket'],
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 1000,
        timeout: 8000
    });

    function onSocketConnected() {
        isConnected = true;
        setConnStatus('online', 'Connected to PC');
        retryConnBtn.classList.add('hidden');
        offlineBanner.classList.add('hidden');
        statusIndicator.classList.remove('offline');
        statusIndicator.classList.add('online');
        statusText.textContent = 'Online';

        if (myToken) {
            setConnStatus('connecting', 'Verifying device…');
            socket.emit('verify_token', myToken);
        } else {
            showPairingScreen();
            updatePowerControls();
            if (pendingQrCode) {
                setConnStatus('connecting', 'Connecting from QR code…');
                clearTimeout(autoPairTimerId);
                // Wait briefly for host_info so suggested device name is pre-filled
                autoPairTimerId = setTimeout(tryAutoPairFromQr, 350);
            }
        }
    }

    function onSocketDisconnected(reason) {
        isConnected = false;
        setConnStatus('offline', reason ? `Disconnected (${reason})` : 'Disconnected from PC');
        retryConnBtn.classList.remove('hidden');
        offlineBanner.classList.remove('hidden');
        statusIndicator.classList.remove('online');
        statusIndicator.classList.add('offline');
        statusText.textContent = 'Offline';
        updatePowerControls();
        updateWorkspaceTabs();
        renderWorkspaces();
        stopScreenAutoRefresh();
        clearTimeout(screenGuardTimer);
        screenRequestInFlight = false;
        if (screenRefreshBtn) screenRefreshBtn.disabled = false;

        if (isPairing) {
            clearTimeout(pairTimeoutId);
            setPairingBusy(false);
            setPairError('Connection lost. Make sure the PC server is running.');
        }
    }

    function forceReconnect() {
        haptic(10);
        setConnStatus('connecting', 'Reconnecting to PC…');
        if (!socket.connected) {
            socket.connect();
        } else if (myToken) {
            socket.emit('verify_token', myToken);
        }
    }

    retryConnBtn.addEventListener('click', forceReconnect);
    bannerReconnectBtn.addEventListener('click', forceReconnect);
    if (wakePcBtn) wakePcBtn.addEventListener('click', triggerWakePc);
    if (bannerWakeBtn) bannerWakeBtn.addEventListener('click', triggerWakePc);
    statusIndicator.addEventListener('click', () => {
        if (!isConnected) forceReconnect();
    });

    socket.on('connect', onSocketConnected);
    socket.on('disconnect', onSocketDisconnected);

    socket.on('connect_error', (err) => {
        isConnected = false;
        const detail = err && err.message ? err.message : 'cannot reach PC';
        setConnStatus('error', `Cannot reach PC (${detail})`);
        retryConnBtn.classList.remove('hidden');
        offlineBanner.classList.remove('hidden');
        statusIndicator.classList.remove('online');
        statusIndicator.classList.add('offline');
        statusText.textContent = 'Offline';
        updatePowerControls();
        if (!myToken) showPairingScreen();
    });

    socket.io.on('reconnect_attempt', (attempt) => {
        setConnStatus('connecting', `Reconnecting (attempt ${attempt})…`);
    });

    if (socket.connected) {
        onSocketConnected();
    }

    socket.on('host_info', (info) => {
        if (!info) return;
        if (info.pcName) {
            state.pcName = info.pcName;
            pairTitle.textContent = `Link to ${info.pcName}`;
            pcNameTitle.textContent = info.pcName;
        }
        if (typeof info.pairingEnabled === 'boolean') {
            state.pairingEnabled = info.pairingEnabled;
            pairingPausedNote.classList.toggle('hidden', info.pairingEnabled);
            pairSubtitle.classList.toggle('hidden', !info.pairingEnabled);
            setPairingBusy(isPairing);
        }
        if (info.suggestedDeviceName && !deviceNameInput.value.trim()) {
            deviceNameInput.value = info.suggestedDeviceName;
        }
        if (pendingQrCode && !myToken && state.pairingEnabled && socket.connected) {
            tryAutoPairFromQr();
        }
    });

    // Pairing input & submit
    pairInput.addEventListener('input', () => {
        const digitsOnly = pairInput.value.replace(/\D/g, '').slice(0, 6);
        if (pairInput.value !== digitsOnly) {
            pairInput.value = digitsOnly;
        }
        setPairError('');
    });

    pairInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            submitPairing();
        }
    });

    deviceNameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            pairInput.focus();
        }
    });

    function submitPairing() {
        setPairError('');
        if (!socket.connected) {
            setPairError('Not connected to PC yet. Check Wi-Fi, Tailscale, or your tunnel URL.');
            return;
        }
        if (!state.pairingEnabled) {
            setPairError('Pairing is paused on the PC right now.');
            return;
        }
        const code = pairInput.value.replace(/\D/g, '').trim();
        if (code.length !== 6) {
            setPairError('Please enter all 6 digits from your PC.');
            pairInput.focus();
            return;
        }
        const deviceName = deviceNameInput.value.trim();

        setPairingBusy(true);
        clearTimeout(pairTimeoutId);
        pairTimeoutId = setTimeout(() => {
            if (isPairing) {
                setPairingBusy(false);
                setPairError('No response from PC. Please try again.');
            }
        }, 7000);

        socket.emit('request_pair', { code, deviceName });
    }

    pairBtn.addEventListener('click', submitPairing);

    socket.on('pair_success', (payload) => {
        clearTimeout(pairTimeoutId);
        clearInterval(cooldownTimerId);
        cooldownTimerId = null;
        setPairingBusy(false);
        setPairError('');
        pairInput.value = '';
        if (payload && payload.token) {
            saveToken(payload.token);
            applyDeviceState(payload);
        }
        showDashboard();
        fetchSystemStats();
        showToast('Device linked!');
    });

    socket.on('pair_failed', (data) => {
        clearTimeout(pairTimeoutId);
        setPairingBusy(false);
        const message = data && data.message ? data.message : 'Invalid code. Try again.';
        setPairError(message);
        pairInput.value = '';
        if (data && data.retryAfterSeconds) {
            startCooldown(data.retryAfterSeconds);
        } else {
            pairInput.focus();
        }
    });

    socket.on('verify_success', (payload) => {
        setConnStatus('online', 'Connected to PC');
        applyDeviceState(payload);
        showDashboard();
        fetchSystemStats();
    });

    socket.on('auth_required', () => {
        if (myToken) {
            setConnStatus('connecting', 'Reconnecting to PC…');
            if (socket.connected) {
                socket.emit('verify_token', myToken);
            } else {
                socket.connect();
            }
            return;
        }
        showPairingScreen();
    });

    socket.on('verify_failed', () => {
        saveToken(null);
        clearWolOnAndroid();
        state.device = null;
        showPairingScreen();
        if (pendingQrCode && state.pairingEnabled && socket.connected) {
            tryAutoPairFromQr();
            return;
        }
        setPairError('Pairing expired or removed on PC. Enter the new code.');
    });

    socket.on('device_state_update', (payload) => {
        applyDeviceState(payload);
    });

    socket.on('shared_workspaces_update', (shared) => {
        state.sharedWorkspaces = shared && typeof shared === 'object' ? shared : {};
        if (state.activeScope === 'shared') {
            renderWorkspaces();
        }
    });

    socket.on('device_unpaired', (data) => {
        saveToken(null);
        clearWolOnAndroid();
        state.device = null;
        state.personalWorkspaces = {};
        showPairingScreen();
        updatePowerControls();
        setPairError(data && data.reason ? data.reason : 'This device was unpaired from the PC.');
    });

    // Workspace scope switcher
    tabShared.addEventListener('click', () => {
        state.activeScope = 'shared';
        updateWorkspaceTabs();
        renderWorkspaces();
    });

    tabPersonal.addEventListener('click', () => {
        state.activeScope = 'personal';
        updateWorkspaceTabs();
        renderWorkspaces();
    });

    // Rename device modal
    renameBtn.addEventListener('click', () => {
        renameInput.value = state.device?.name || '';
        renameModal.classList.remove('hidden');
        renameInput.focus();
    });

    function closeRenameModal() {
        renameModal.classList.add('hidden');
    }

    renameClose.addEventListener('click', closeRenameModal);
    renameCancel.addEventListener('click', closeRenameModal);
    renameSave.addEventListener('click', () => {
        const name = renameInput.value.trim();
        if (!name) {
            showToast('Enter a device name', true);
            return;
        }
        socket.emit('rename_self', name);
        closeRenameModal();
    });
    renameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            renameSave.click();
        }
    });

    // Unlink
    unlinkBtn.addEventListener('click', async () => {
        const ok = await openConfirm('Unlink Device', 'Disconnect this device from the PC and return to pairing?');
        if (!ok) return;
        if (socket.connected && myToken) {
            socket.emit('unpair_self');
        } else {
            saveToken(null);
            clearWolOnAndroid();
            state.device = null;
            showPairingScreen();
        }
    });

    // Command feedback
    socket.on('command_status', (data) => {
        if (!data) return;
        const message = String(data.message || '');
        if (data.success) {
            if (message.toLowerCase().includes('saved')) {
                modal.classList.add('hidden');
            }
            if (message) showToast(message);
        } else {
            showToast(message || 'Command failed', true);
        }
    });

    // Workspace editor & Multi-select PC App Picker
    const pcAppPicker = window.RelayAppPicker.createPickerController({
        modal: appPickerModal,
        titleEl: appPickerTitle,
        searchInput: appPickerSearch,
        tabsContainer: appPickerTabs,
        statusEl: appPickerStatus,
        rescanBtn: appPickerRescan,
        listContainer: appPickerList,
        summaryEl: appPickerSummary,
        doneBtn: appPickerDone,
        closeBtn: appPickerClose,
        getSocket: () => socket
    });

    window.RelayAppPicker.onCatalogUpdate(() => {
        if (!modal.classList.contains('hidden')) {
            syncDraftFromDom();
            renderEditor();
        }
    });

    editBtn.addEventListener('click', () => {
        const source = state.activeScope === 'shared'
            ? state.sharedWorkspaces
            : state.personalWorkspaces;
        state.draftWorkspaces = JSON.parse(JSON.stringify(source || {}));
        editorTitle.textContent = state.activeScope === 'shared'
            ? 'Manage Shared Workspaces'
            : 'Manage My Workspaces';
        editorScopeNote.textContent = state.activeScope === 'shared'
            ? 'Changes sync immediately to every paired device on this PC.'
            : 'These workspaces are private to this device.';
        pcAppPicker.preload(socket);
        renderEditor();
        modal.classList.remove('hidden');
    });

    document.getElementById('close-modal').addEventListener('click', () => modal.classList.add('hidden'));
    document.getElementById('cancel-edit').addEventListener('click', () => modal.classList.add('hidden'));

    document.getElementById('add-workspace-btn').addEventListener('click', () => {
        syncDraftFromDom();
        let idx = Object.keys(state.draftWorkspaces).length + 1;
        let newName = `Workspace ${idx}`;
        while (Object.prototype.hasOwnProperty.call(state.draftWorkspaces, newName)) {
            idx += 1;
            newName = `Workspace ${idx}`;
        }
        state.draftWorkspaces[newName] = [];
        renderEditor();
        pcAppPicker.open({
            workspaceName: newName,
            currentItems: [],
            onApply: (items) => {
                syncDraftFromDom();
                state.draftWorkspaces[newName] = items;
                renderEditor();
            }
        });
    });

    document.getElementById('save-workspaces').addEventListener('click', () => {
        if (!isConnected) {
            showToast('Offline — cannot save changes', true);
            return;
        }
        syncDraftFromDom();
        const cleaned = {};
        for (const [k, items] of Object.entries(state.draftWorkspaces)) {
            const name = k.trim();
            if (!name) continue;
            cleaned[name] = (items || []).map((v) => String(v).trim()).filter(Boolean);
        }
        socket.emit('save_workspaces', {
            scope: state.activeScope,
            workspaces: cleaned
        });
    });

    function syncDraftFromDom() {
        const next = {};
        document.querySelectorAll('.workspace-editor').forEach((editor) => {
            const nameInput = editor.querySelector('.workspace-name-input');
            const key = nameInput.value.trim() || nameInput.dataset.originalName;
            if (!key) return;
            const values = [];
            editor.querySelectorAll('.item-list > *').forEach((row) => {
                const customInput = row.querySelector('.item-input');
                if (customInput) {
                    values.push(customInput.value);
                } else if (row.dataset && row.dataset.value) {
                    values.push(row.dataset.value);
                }
            });
            next[key] = values;
        });
        state.draftWorkspaces = next;
    }

    function renderEditor() {
        editorContainer.innerHTML = '';
        const names = Object.keys(state.draftWorkspaces);
        if (names.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'empty-state';
            empty.textContent = 'No workspaces yet. Tap "+ New Workspace" below to pick apps from your PC.';
            editorContainer.appendChild(empty);
            return;
        }

        names.forEach((workspaceName) => {
            const workspaceDiv = document.createElement('div');
            workspaceDiv.className = 'workspace-editor';

            const headerDiv = document.createElement('div');
            headerDiv.className = 'workspace-header';

            const nameInput = document.createElement('input');
            nameInput.type = 'text';
            nameInput.className = 'workspace-name-input';
            nameInput.value = workspaceName;
            nameInput.placeholder = 'Workspace Name';
            nameInput.dataset.originalName = workspaceName;

            const deleteBtn = document.createElement('button');
            deleteBtn.type = 'button';
            deleteBtn.className = 'btn-delete-workspace';
            deleteBtn.textContent = 'Delete';
            deleteBtn.onclick = async () => {
                const label = nameInput.value.trim() || workspaceName;
                const ok = await openConfirm('Delete Workspace', `Delete "${label}"?`);
                if (!ok) return;
                syncDraftFromDom();
                delete state.draftWorkspaces[label];
                renderEditor();
            };

            headerDiv.appendChild(nameInput);
            headerDiv.appendChild(deleteBtn);
            workspaceDiv.appendChild(headerDiv);

            const items = Array.isArray(state.draftWorkspaces[workspaceName])
                ? state.draftWorkspaces[workspaceName]
                : [];
            const realCount = items.filter((v) => String(v || '').trim()).length;
            const metaLine = document.createElement('p');
            metaLine.className = 'workspace-meta-line';
            metaLine.textContent = realCount === 0
                ? 'No apps selected yet'
                : `${realCount} app${realCount === 1 ? '' : 's'} / site${realCount === 1 ? '' : 's'}`;
            workspaceDiv.appendChild(metaLine);

            const itemList = document.createElement('div');
            itemList.className = 'item-list';
            items.forEach((item, index) => {
                const trimmed = String(item || '').trim();
                if (!trimmed) {
                    itemList.appendChild(createCustomItemRow('', index));
                } else {
                    itemList.appendChild(createAppCardRow(trimmed, index));
                }
            });
            workspaceDiv.appendChild(itemList);

            const actionsRow = document.createElement('div');
            actionsRow.className = 'workspace-editor-actions';

            const chooseBtn = document.createElement('button');
            chooseBtn.type = 'button';
            chooseBtn.className = 'btn-choose-pc-apps';
            chooseBtn.textContent = 'Choose apps from PC';
            chooseBtn.onclick = () => {
                syncDraftFromDom();
                const key = nameInput.value.trim() || workspaceName;
                const current = (state.draftWorkspaces[key] || [])
                    .map((v) => String(v || '').trim())
                    .filter(Boolean);
                pcAppPicker.open({
                    workspaceName: key,
                    currentItems: current,
                    onApply: (selected) => {
                        syncDraftFromDom();
                        const targetKey = nameInput.value.trim() || key;
                        state.draftWorkspaces[targetKey] = selected;
                        renderEditor();
                    }
                });
            };

            const customBtn = document.createElement('button');
            customBtn.type = 'button';
            customBtn.className = 'btn-add-custom-item';
            customBtn.textContent = '+ Custom';
            customBtn.title = 'Add a custom URL or .exe path';
            customBtn.onclick = () => {
                syncDraftFromDom();
                const key = nameInput.value.trim() || workspaceName;
                if (!Array.isArray(state.draftWorkspaces[key])) {
                    state.draftWorkspaces[key] = [];
                }
                state.draftWorkspaces[key].push('');
                renderEditor();
            };

            actionsRow.appendChild(chooseBtn);
            actionsRow.appendChild(customBtn);
            workspaceDiv.appendChild(actionsRow);
            editorContainer.appendChild(workspaceDiv);
        });
    }

    function createAppCardRow(value, index) {
        const row = document.createElement('div');
        row.className = 'workspace-app-row';
        row.dataset.value = value;

        const meta = window.RelayAppPicker.resolveDisplayMeta(value);
        const info = document.createElement('div');
        info.className = 'workspace-app-info';

        const nameEl = document.createElement('span');
        nameEl.className = 'workspace-app-name';
        nameEl.textContent = meta.label;

        const subEl = document.createElement('span');
        subEl.className = 'workspace-app-sub';
        subEl.textContent = meta.subtitle;

        info.appendChild(nameEl);
        info.appendChild(subEl);

        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'btn-remove-item';
        removeBtn.title = 'Remove';
        removeBtn.textContent = '×';
        removeBtn.onclick = () => {
            syncDraftFromDom();
            const editor = row.closest('.workspace-editor');
            const nameInput = editor.querySelector('.workspace-name-input');
            const key = nameInput.value.trim() || nameInput.dataset.originalName;
            if (Array.isArray(state.draftWorkspaces[key])) {
                state.draftWorkspaces[key].splice(index, 1);
            }
            renderEditor();
        };

        row.appendChild(window.RelayAppPicker.createIconTile(meta));
        row.appendChild(info);
        row.appendChild(removeBtn);
        return row;
    }

    function createCustomItemRow(value, index) {
        const row = document.createElement('div');
        row.className = 'item-input-row';

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'item-input';
        input.value = value;
        input.placeholder = 'Website URL or C:\\path\\to\\app.exe';

        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'btn-remove-item';
        removeBtn.title = 'Remove item';
        removeBtn.textContent = '×';
        removeBtn.onclick = () => {
            syncDraftFromDom();
            const editor = row.closest('.workspace-editor');
            const nameInput = editor.querySelector('.workspace-name-input');
            const key = nameInput.value.trim() || nameInput.dataset.originalName;
            if (Array.isArray(state.draftWorkspaces[key])) {
                state.draftWorkspaces[key].splice(index, 1);
            }
            renderEditor();
        };

        row.appendChild(input);
        row.appendChild(removeBtn);
        return row;
    }

    // Backdrop tap & Escape key closing + Android Back Button hook
    const MODAL_STACK = [
        confirmModal,
        appPickerModal,
        sleepTimerModal,
        screenModal,
        runningAppsModal,
        trackpadModal,
        renameModal,
        modal
    ];
    MODAL_STACK.forEach((m) => {
        if (!m) return;
        m.addEventListener('click', (e) => {
            if (e.target === m) {
                if (m === confirmModal) confirmCancel.click();
                else if (m === screenModal) closeScreenModalView();
                else m.classList.add('hidden');
            }
        });
    });

    function closeTopModal() {
        for (const m of MODAL_STACK) {
            if (m && !m.classList.contains('hidden')) {
                if (m === confirmModal) confirmCancel.click();
                else if (m === screenModal) closeScreenModalView();
                else m.classList.add('hidden');
                return true;
            }
        }
        return false;
    }

    window.__pcccCloseTopModal = closeTopModal;
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeTopModal();
    });

    // Power buttons (excluding Wake PC, which has its own handler above)
    document.querySelectorAll('.power-grid .btn[data-action]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            if (!isConnected) {
                showToast('Offline — cannot execute command', true);
                return;
            }
            const action = btn.dataset.action;
            const permKey = btn.dataset.perm;
            const originalLabel = btn.dataset.label || btn.textContent.trim();
            const labelEl = btn.querySelector('.btn-label') || btn;

            if (!getPerms()[permKey]) {
                showToast('Restricted by PC owner', true);
                return;
            }
            haptic(action === 'shutdown' || action === 'restart' ? 28 : 18);
            if (action === 'shutdown' || action === 'restart') {
                const ok = await openConfirm(
                    originalLabel,
                    `Are you sure you want to ${originalLabel.toLowerCase()} ${state.pcName}?`,
                    { scheduleAction: action }
                );
                if (!ok) return;
            }

            socket.emit('power_action', action);
            labelEl.textContent = 'Sending…';
            btn.disabled = true;
            setTimeout(() => {
                labelEl.textContent = originalLabel;
                updatePowerControls();
            }, 1500);
        });
    });

    // Privacy Lock & Native Fingerprint Unlock PC
    socket.on('privacy_state', (data) => {
        if (data && typeof data.locked === 'boolean') {
            state.privacyLocked = data.locked;
            updatePrivacyUi();
        }
    });

    socket.on('volume_state', (data) => {
        if (!data) return;
        if (typeof data.level === 'number') state.volume = data.level;
        if (typeof data.muted === 'boolean') state.muted = data.muted;
        updateVolumeUi();
    });

    if (privacyLockBtn) {
        privacyLockBtn.addEventListener('click', () => {
            if (!isConnected) {
                showToast('Offline — cannot lock PC', true);
                return;
            }
            if (!getPerms().canLockSleep) {
                showToast('Restricted by PC owner', true);
                return;
            }
            haptic(20);
            if (privacyLockSub) privacyLockSub.textContent = 'Locking PC…';
            privacyLockBtn.disabled = true;
            let settled = false;
            const guardTimer = setTimeout(() => {
                if (settled) return;
                settled = true;
                updatePowerControls();
                updatePrivacyUi();
            }, 3000);
            socket.emit('privacy_lock', (res) => {
                if (settled) return;
                settled = true;
                clearTimeout(guardTimer);
                updatePowerControls();
                if (res && res.ok) {
                    state.privacyLocked = true;
                }
                updatePrivacyUi();
                if (res && res.ok === false && res.error) {
                    showToast(res.error, true);
                }
            });
        });
    }

    if (displayOffBtn) {
        displayOffBtn.addEventListener('click', () => {
            if (!isConnected) {
                showToast('Offline — cannot sleep display', true);
                return;
            }
            if (!getPerms().canLockSleep) {
                showToast('Restricted by PC owner', true);
                return;
            }
            haptic(16);
            socket.emit('power_action', 'display_off');
        });
    }

    function performPrivacyUnlock() {
        if (!isConnected) {
            showToast('Offline — cannot unlock PC', true);
            return;
        }
        socket.emit('privacy_unlock');
    }

    window.__relayOnUnlockAuth = (ok, message) => {
        if (ok) {
            performPrivacyUnlock();
        } else if (message) {
            showToast(message, true);
        }
    };

    if (unlockPcBtn) {
        unlockPcBtn.addEventListener('click', () => {
            if (!isConnected) {
                showToast('Offline — cannot unlock PC', true);
                return;
            }
            if (!getPerms().canLockSleep) {
                showToast('Restricted by PC owner', true);
                return;
            }
            haptic(18);
            if (window.AndroidApp && typeof window.AndroidApp.authenticateUnlock === 'function') {
                window.AndroidApp.authenticateUnlock();
                return;
            }
            performPrivacyUnlock();
        });
    }

    // Volume & Mute Controls (throttled for smooth dragging)
    let volSendTimer = null;
    let pendingVol = null;
    function queueVolumeSend(level, immediate = false) {
        const clamped = Math.max(0, Math.min(100, Math.round(Number(level) || 0)));
        state.volume = clamped;
        updateVolumeUi();
        if (!isConnected) return;
        if (immediate) {
            clearTimeout(volSendTimer);
            volSendTimer = null;
            pendingVol = null;
            socket.emit('volume_set', { level: clamped });
            return;
        }
        pendingVol = clamped;
        if (!volSendTimer) {
            volSendTimer = setTimeout(() => {
                volSendTimer = null;
                if (pendingVol !== null) {
                    socket.emit('volume_set', { level: pendingVol });
                    pendingVol = null;
                }
            }, 50);
        }
    }

    if (volumeSlider) {
        volumeSlider.addEventListener('input', () => queueVolumeSend(volumeSlider.value, false));
        volumeSlider.addEventListener('change', () => queueVolumeSend(volumeSlider.value, true));
    }
    if (volumeDownBtn) {
        volumeDownBtn.addEventListener('click', () => {
            haptic(10);
            queueVolumeSend((state.volume || 0) - 5, true);
        });
    }
    if (volumeUpBtn) {
        volumeUpBtn.addEventListener('click', () => {
            haptic(10);
            queueVolumeSend((state.volume || 0) + 5, true);
        });
    }
    if (volumeMuteBtn) {
        volumeMuteBtn.addEventListener('click', () => {
            if (!isConnected) {
                showToast('Offline — cannot mute PC', true);
                return;
            }
            haptic(14);
            const nextMuted = !state.muted;
            state.muted = nextMuted;
            updateVolumeUi();
            socket.emit('volume_mute', { muted: nextMuted });
        });
    }

    // Remote Touchpad (coalesced move events, 1-finger tap = left click, 2-finger tap = right click)
    let accumDx = 0;
    let accumDy = 0;
    let moveFlushTimer = null;
    function queueMouseMove(dx, dy) {
        accumDx += dx;
        accumDy += dy;
        if (!moveFlushTimer) {
            moveFlushTimer = setTimeout(() => {
                moveFlushTimer = null;
                const sx = Math.round(accumDx);
                const sy = Math.round(accumDy);
                accumDx = 0;
                accumDy = 0;
                if (isConnected && (sx !== 0 || sy !== 0)) {
                    socket.emit('mouse_move', { dx: sx, dy: sy });
                }
            }, 28);
        }
    }

    function bindTrackpadSurface(el) {
        if (!el) return;
        const SENSITIVITY = 1.65;
        let lastX = 0;
        let lastY = 0;
        let startTime = 0;
        let movedDist = 0;
        let maxTouches = 0;
        let twoFingerLastY = 0;

        el.addEventListener('touchstart', (e) => {
            if (!isConnected) return;
            el.classList.add('active');
            maxTouches = Math.max(maxTouches, e.touches.length);
            if (e.touches.length === 1) {
                lastX = e.touches[0].clientX;
                lastY = e.touches[0].clientY;
                startTime = Date.now();
                movedDist = 0;
            } else if (e.touches.length === 2) {
                twoFingerLastY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
            }
        }, { passive: true });

        el.addEventListener('touchmove', (e) => {
            if (!isConnected) return;
            e.preventDefault();
            maxTouches = Math.max(maxTouches, e.touches.length);
            if (e.touches.length === 1) {
                const t = e.touches[0];
                const dx = (t.clientX - lastX) * SENSITIVITY;
                const dy = (t.clientY - lastY) * SENSITIVITY;
                movedDist += Math.hypot(t.clientX - lastX, t.clientY - lastY);
                lastX = t.clientX;
                lastY = t.clientY;
                queueMouseMove(dx, dy);
            } else if (e.touches.length === 2) {
                const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
                const dy = midY - twoFingerLastY;
                movedDist += Math.abs(dy);
                if (Math.abs(dy) >= 6) {
                    twoFingerLastY = midY;
                    socket.emit('mouse_scroll', { delta: dy > 0 ? -120 : 120 });
                }
            }
        }, { passive: false });

        el.addEventListener('touchend', (e) => {
            if (e.touches.length > 0) return;
            el.classList.remove('active');
            if (!isConnected) return;
            const elapsed = Date.now() - startTime;
            if (elapsed < 260 && movedDist < 12) {
                if (maxTouches >= 2) {
                    haptic(14);
                    socket.emit('mouse_click', { button: 'right' });
                } else {
                    haptic(10);
                    socket.emit('mouse_click', { button: 'left' });
                }
            }
            maxTouches = 0;
        });

        // Desktop preview mouse drag support
        let mouseDown = false;
        el.addEventListener('mousedown', (e) => {
            mouseDown = true;
            lastX = e.clientX;
            lastY = e.clientY;
            startTime = Date.now();
            movedDist = 0;
            el.classList.add('active');
        });
        window.addEventListener('mousemove', (e) => {
            if (!mouseDown || !isConnected) return;
            const dx = (e.clientX - lastX) * SENSITIVITY;
            const dy = (e.clientY - lastY) * SENSITIVITY;
            movedDist += Math.hypot(e.clientX - lastX, e.clientY - lastY);
            lastX = e.clientX;
            lastY = e.clientY;
            queueMouseMove(dx, dy);
        });
        window.addEventListener('mouseup', () => {
            if (!mouseDown) return;
            mouseDown = false;
            el.classList.remove('active');
            if (isConnected && Date.now() - startTime < 220 && movedDist < 8) {
                socket.emit('mouse_click', { button: 'left' });
            }
        });
    }

    bindTrackpadSurface(inlineTrackpad);
    bindTrackpadSurface(modalTrackpad);

    document.querySelectorAll('.btn-trackpad-action[data-click]').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (!isConnected) return showToast('Offline', true);
            haptic(12);
            socket.emit('mouse_click', { button: btn.dataset.click });
        });
    });

    document.querySelectorAll('.btn-trackpad-action[data-scroll]').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (!isConnected) return showToast('Offline', true);
            haptic(8);
            socket.emit('mouse_scroll', { delta: Number(btn.dataset.scroll) || 0 });
        });
    });

    if (expandTrackpadBtn && trackpadModal) {
        expandTrackpadBtn.addEventListener('click', () => {
            trackpadModal.classList.remove('hidden');
        });
    }
    if (closeTrackpadModal && trackpadModal) {
        closeTrackpadModal.addEventListener('click', () => {
            trackpadModal.classList.add('hidden');
        });
    }

    // Remote Keyboard Typing & Quick Keys
    function wireKeyboardInput(inputEl, sendBtn) {
        if (!inputEl || !sendBtn) return;
        const send = () => {
            if (!isConnected) {
                showToast('Offline — cannot type on PC', true);
                return;
            }
            const text = inputEl.value;
            if (!text) return;
            haptic(10);
            socket.emit('keyboard_text', { text });
            inputEl.value = '';
        };
        sendBtn.addEventListener('click', send);
        inputEl.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                send();
            }
        });
    }

    wireKeyboardInput(remoteKbInput, remoteKbSend);
    wireKeyboardInput(modalKbInput, modalKbSend);

    document.querySelectorAll('.btn-quick-key[data-key]').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (!isConnected) {
                showToast('Offline', true);
                return;
            }
            haptic(10);
            socket.emit('keyboard_key', { key: btn.dataset.key });
        });
    });

    // Media Transport & Quick PC Shortcuts
    document.querySelectorAll('.btn-media[data-media]').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (!isConnected) {
                showToast('Offline', true);
                return;
            }
            haptic(12);
            socket.emit('media_action', { action: btn.dataset.media });
        });
    });

    document.querySelectorAll('.btn-shortcut[data-shortcut]').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (!isConnected) {
                showToast('Offline', true);
                return;
            }
            if (!getPerms().canLockSleep) {
                showToast('Restricted by PC owner', true);
                return;
            }
            haptic(12);
            socket.emit('system_shortcut', { name: btn.dataset.shortcut });
        });
    });

    // Display Brightness Slider (throttled)
    let brightnessTimer = null;
    let pendingBrightness = null;
    function queueBrightnessSend(level, immediate = false) {
        const clamped = Math.max(0, Math.min(100, Math.round(Number(level) || 0)));
        state.brightness = clamped;
        updateBrightnessUi();
        if (!isConnected) return;
        const sendNow = (val) => {
            socket.emit('brightness_set', { level: val }, (res) => {
                if (res && typeof res.supported === 'boolean') {
                    state.brightnessSupported = res.supported;
                    if (typeof res.level === 'number') state.brightness = res.level;
                    updateBrightnessUi();
                }
            });
        };
        if (immediate) {
            clearTimeout(brightnessTimer);
            brightnessTimer = null;
            pendingBrightness = null;
            sendNow(clamped);
            return;
        }
        pendingBrightness = clamped;
        if (!brightnessTimer) {
            brightnessTimer = setTimeout(() => {
                brightnessTimer = null;
                if (pendingBrightness !== null) {
                    const val = pendingBrightness;
                    pendingBrightness = null;
                    sendNow(val);
                }
            }, 90);
        }
    }

    if (brightnessSlider) {
        brightnessSlider.addEventListener('input', () => queueBrightnessSend(brightnessSlider.value, false));
        brightnessSlider.addEventListener('change', () => queueBrightnessSend(brightnessSlider.value, true));
    }

    socket.on('brightness_state', (data) => {
        if (!data) return;
        if (typeof data.supported === 'boolean') state.brightnessSupported = data.supported;
        if (typeof data.level === 'number') state.brightness = data.level;
        updateBrightnessUi();
    });

    // System Vitals & Refresh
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

    function renderSystemVitals(stats) {
        if (!systemVitalsLine) return;
        if (!stats || !stats.ok) {
            if (!state.systemStats) {
                systemVitalsLine.textContent = isConnected ? 'PC status ready — tap Refresh' : 'Offline';
            }
            return;
        }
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
        systemVitalsLine.textContent = parts.length ? parts.join(' · ') : 'PC Online';
    }

    function fetchSystemStats() {
        if (!isConnected || !socket.connected) return;
        socket.emit('system_stats_get', (stats) => {
            if (!stats || !stats.ok) return;
            state.systemStats = stats;
            if (typeof stats.brightnessSupported === 'boolean') {
                state.brightnessSupported = stats.brightnessSupported;
            }
            if (typeof stats.brightness === 'number') {
                state.brightness = stats.brightness;
            }
            updateBrightnessUi();
            renderSystemVitals(stats);
        });
    }

    if (refreshStatsBtn) {
        refreshStatsBtn.addEventListener('click', () => {
            if (!isConnected) return showToast('Offline', true);
            haptic(10);
            if (systemVitalsLine) systemVitalsLine.textContent = 'Refreshing PC status…';
            fetchSystemStats();
        });
    }

    // Two-Way Clipboard Sync
    async function copyToPhoneClipboard(text) {
        try {
            if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                await navigator.clipboard.writeText(text);
                return true;
            }
        } catch {
            // fallback below
        }
        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.focus();
            ta.select();
            const ok = document.execCommand('copy');
            document.body.removeChild(ta);
            return ok;
        } catch {
            return false;
        }
    }

    function sendClipboardToPc(paste) {
        if (!isConnected) return showToast('Offline', true);
        if (!getPerms().canLockSleep) return showToast('Restricted by PC owner', true);
        const text = clipboardInput ? clipboardInput.value : '';
        if (!text.trim()) {
            showToast('Type or paste text first', true);
            if (clipboardInput) clipboardInput.focus();
            return;
        }
        haptic(12);
        socket.emit('clipboard_set', { text, paste: Boolean(paste) }, (res) => {
            if (res && res.ok && clipboardInput) {
                clipboardInput.value = '';
            }
        });
    }

    if (clipboardSendBtn) clipboardSendBtn.addEventListener('click', () => sendClipboardToPc(false));
    if (clipboardPasteBtn) clipboardPasteBtn.addEventListener('click', () => sendClipboardToPc(true));
    if (clipboardOpenUrlBtn) {
        clipboardOpenUrlBtn.addEventListener('click', () => {
            if (!isConnected) return showToast('Offline', true);
            if (!getPerms().canLockSleep) return showToast('Restricted by PC owner', true);
            const rawUrl = clipboardInput ? clipboardInput.value.trim() : '';
            if (!rawUrl) {
                showToast('Enter a website link first', true);
                if (clipboardInput) clipboardInput.focus();
                return;
            }
            haptic(12);
            socket.emit('open_url_on_pc', { url: rawUrl }, (res) => {
                if (res && res.ok && clipboardInput) {
                    clipboardInput.value = '';
                }
            });
        });
    }
    if (clipboardInput) {
        clipboardInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                sendClipboardToPc(false);
            }
        });
    }
    if (clipboardPullBtn) {
        clipboardPullBtn.addEventListener('click', () => {
            if (!isConnected) return showToast('Offline', true);
            if (!getPerms().canLockSleep) return showToast('Restricted by PC owner', true);
            haptic(12);
            socket.emit('clipboard_get', async (res) => {
                if (!res || !res.ok) {
                    showToast(res?.error || 'Could not read PC clipboard', true);
                    return;
                }
                const txt = String(res.text || '');
                state.pulledClipboard = txt;
                if (!txt) {
                    if (clipboardPreviewRow) clipboardPreviewRow.classList.add('hidden');
                    showToast('PC clipboard is empty');
                    return;
                }
                if (clipboardPreviewText) clipboardPreviewText.textContent = txt;
                if (clipboardPreviewRow) clipboardPreviewRow.classList.remove('hidden');
                const copied = await copyToPhoneClipboard(txt);
                showToast(copied ? 'Copied PC clipboard to device!' : 'Fetched PC clipboard — tap Copy');
            });
        });
    }
    if (clipboardCopyLocalBtn) {
        clipboardCopyLocalBtn.addEventListener('click', async () => {
            if (!state.pulledClipboard) return;
            const ok = await copyToPhoneClipboard(state.pulledClipboard);
            showToast(ok ? 'Copied!' : 'Could not copy automatically', !ok);
        });
    }

    // Scheduled Sleep Timer
    let timerTickInterval = null;

    function formatTimerSeconds(totalSeconds) {
        const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const sec = s % 60;
        const pad = (n) => String(n).padStart(2, '0');
        return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
    }

    function getTimerActionLabel(action) {
        if (action === 'lock') return 'Lock';
        if (action === 'privacy_lock') return 'Privacy Lock';
        if (action === 'display_off') return 'Screen Off';
        if (action === 'restart') return 'Restart';
        if (action === 'shutdown') return 'Shut Down';
        return 'Sleep';
    }

    function updateTimerStartButtonUi() {
        if (!timerStartBtn) return;
        const label = getTimerActionLabel(selectedTimerAction);
        timerStartBtn.textContent = `Schedule ${label}`;
        const dangerAction = selectedTimerAction === 'shutdown' || selectedTimerAction === 'restart';
        timerStartBtn.classList.toggle('btn-danger', dangerAction);
        timerStartBtn.classList.toggle('btn-save', !dangerAction);
    }

    function openTimerModalWithAction(action) {
        if (!sleepTimerModal) return;
        if (!isConnected) return showToast('Offline', true);
        const perms = getPerms();
        if (!perms.canLockSleep && !perms.canShutdown) return showToast('Restricted by PC owner', true);
        if (action) {
            selectedTimerAction = action;
        }
        updateSleepTimerUi();
        updatePowerControls();
        sleepTimerModal.classList.remove('hidden');
    }

    function updateSleepTimerUi() {
        const t = state.sleepTimer;
        const endsAtMs = t && t.active && t.endsAt ? new Date(t.endsAt).getTime() : 0;
        const remaining = endsAtMs > 0 ? Math.max(0, Math.ceil((endsAtMs - Date.now()) / 1000)) : 0;
        const active = Boolean(t && t.active && remaining > 0);

        if (openTimerBtn) {
            openTimerBtn.classList.toggle('timer-running', active);
            openTimerBtn.textContent = active ? formatTimerSeconds(remaining) : 'Timer';
        }
        if (sleepTimerBanner && sleepTimerBannerText) {
            sleepTimerBanner.classList.toggle('hidden', !active);
            if (active) {
                const actionLabel = getTimerActionLabel(t.action);
                sleepTimerBannerText.textContent = `${actionLabel} in ${formatTimerSeconds(remaining)}`;
            }
        }
        if (timerModalActive && timerModalCountdown && timerModalStatus) {
            timerModalActive.classList.toggle('hidden', !active);
            if (active) {
                timerModalCountdown.textContent = formatTimerSeconds(remaining);
                timerModalStatus.textContent = `${getTimerActionLabel(t.action)} scheduled${t.setBy ? ` by ${t.setBy}` : ''}`;
            }
        }

        if (active && !timerTickInterval) {
            timerTickInterval = setInterval(updateSleepTimerUi, 1000);
        } else if (!active && timerTickInterval) {
            clearInterval(timerTickInterval);
            timerTickInterval = null;
        }
    }

    function cancelSleepTimer() {
        if (!isConnected) return showToast('Offline', true);
        haptic(14);
        socket.emit('sleep_timer_set', { minutes: 0 });
    }

    if (openTimerBtn && sleepTimerModal) {
        openTimerBtn.addEventListener('click', () => {
            openTimerModalWithAction();
        });
    }
    if (closeTimerModal && sleepTimerModal) {
        closeTimerModal.addEventListener('click', () => sleepTimerModal.classList.add('hidden'));
    }
    if (timerCloseBtn && sleepTimerModal) {
        timerCloseBtn.addEventListener('click', () => sleepTimerModal.classList.add('hidden'));
    }
    if (timerCancelBtn) timerCancelBtn.addEventListener('click', cancelSleepTimer);
    if (bannerCancelTimerBtn) bannerCancelTimerBtn.addEventListener('click', cancelSleepTimer);

    document.querySelectorAll('.timer-chip[data-mins]').forEach((chip) => {
        chip.addEventListener('click', () => {
            const mins = Number(chip.dataset.mins) || 30;
            if (timerCustomMinutes) timerCustomMinutes.value = String(mins);
            document.querySelectorAll('.timer-chip').forEach((c) => c.classList.toggle('active', c === chip));
        });
    });

    if (timerCustomMinutes) {
        timerCustomMinutes.addEventListener('input', () => {
            const cur = Number(timerCustomMinutes.value);
            document.querySelectorAll('.timer-chip').forEach((c) => {
                c.classList.toggle('active', Number(c.dataset.mins) === cur);
            });
        });
    }

    document.querySelectorAll('.timer-action-btn[data-timer-action]').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (btn.disabled) return;
            selectedTimerAction = btn.dataset.timerAction;
            document.querySelectorAll('.timer-action-btn').forEach((b) => b.classList.toggle('active', b === btn));
            updateTimerStartButtonUi();
        });
    });

    if (timerStartBtn) {
        timerStartBtn.addEventListener('click', () => {
            if (!isConnected) return showToast('Offline', true);
            const mins = Math.round(Number(timerCustomMinutes?.value) || 0);
            if (!Number.isFinite(mins) || mins < 1 || mins > 480) {
                showToast('Enter between 1 and 480 minutes', true);
                return;
            }
            haptic(16);
            socket.emit('sleep_timer_set', { minutes: mins, action: selectedTimerAction }, (res) => {
                if (res && res.ok && sleepTimerModal) {
                    sleepTimerModal.classList.add('hidden');
                }
            });
        });
    }

    socket.on('sleep_timer_update', (timerPayload) => {
        state.sleepTimer = timerPayload || { active: false };
        updateSleepTimerUi();
    });

    // Live PC Screen Peek Modal
    let screenAutoTimer = null;
    let screenAutoEnabled = false;
    let screenRequestInFlight = false;
    let screenGuardTimer = null;

    function stopScreenAutoRefresh() {
        clearInterval(screenAutoTimer);
        screenAutoTimer = null;
        screenAutoEnabled = false;
        if (screenAutoBtn) {
            screenAutoBtn.textContent = 'Auto (3s): Off';
            screenAutoBtn.classList.remove('is-active-toggle');
        }
    }

    function closeScreenModalView() {
        stopScreenAutoRefresh();
        clearTimeout(screenGuardTimer);
        screenRequestInFlight = false;
        if (screenRefreshBtn) screenRefreshBtn.disabled = false;
        if (screenModal) screenModal.classList.add('hidden');
    }

    function capturePcScreen() {
        if (!isConnected || screenRequestInFlight) return;
        screenRequestInFlight = true;
        if (screenRefreshBtn) screenRefreshBtn.disabled = true;
        if (screenStatusText) screenStatusText.textContent = 'Refreshing snapshot…';
        clearTimeout(screenGuardTimer);
        let settled = false;
        screenGuardTimer = setTimeout(() => {
            if (settled) return;
            settled = true;
            screenRequestInFlight = false;
            if (screenRefreshBtn) screenRefreshBtn.disabled = false;
            if (screenStatusText) screenStatusText.textContent = 'Capture timed out — tap Refresh';
        }, 16000);
        socket.emit('screen_capture', (res) => {
            if (settled) return;
            settled = true;
            clearTimeout(screenGuardTimer);
            screenRequestInFlight = false;
            if (screenRefreshBtn) screenRefreshBtn.disabled = false;
            if (!res || !res.ok || !res.imageDataUrl) {
                if (screenPlaceholder) {
                    screenPlaceholder.textContent = res?.error || 'Could not capture PC screen.';
                    screenPlaceholder.classList.remove('hidden');
                }
                if (screenStatusText) screenStatusText.textContent = res?.error || 'Capture failed';
                return;
            }
            if (screenPreviewImg) {
                screenPreviewImg.src = res.imageDataUrl;
                screenPreviewImg.classList.remove('hidden');
            }
            if (screenPlaceholder) screenPlaceholder.classList.add('hidden');
            if (screenStatusText) {
                const ts = res.capturedAt ? new Date(res.capturedAt).toLocaleTimeString() : 'Just now';
                screenStatusText.textContent = `Updated ${ts}${res.simulated ? ' (preview)' : ''} · Tap screen to click`;
            }
        });
    }

    let screenTapDotTimer = null;
    if (screenPreviewImg) {
        screenPreviewImg.addEventListener('click', (e) => {
            if (!isConnected || screenPreviewImg.classList.contains('hidden')) return;
            if (!getPerms().canLockSleep) {
                showToast('Restricted by PC owner', true);
                return;
            }
            const rect = screenPreviewImg.getBoundingClientRect();
            if (!rect.width || !rect.height) return;
            const natW = screenPreviewImg.naturalWidth || rect.width;
            const natH = screenPreviewImg.naturalHeight || rect.height;
            const containerRatio = rect.width / rect.height;
            const mediaRatio = natW / natH;
            let drawW = rect.width;
            let drawH = rect.height;
            let offsetX = 0;
            let offsetY = 0;
            if (mediaRatio > containerRatio) {
                drawH = rect.width / mediaRatio;
                offsetY = (rect.height - drawH) / 2;
            } else {
                drawW = rect.height * mediaRatio;
                offsetX = (rect.width - drawW) / 2;
            }
            const relX = (e.clientX - rect.left - offsetX) / drawW;
            const relY = (e.clientY - rect.top - offsetY) / drawH;
            if (relX < 0 || relX > 1 || relY < 0 || relY > 1) return;

            const nx = Math.max(0, Math.min(1, relX));
            const ny = Math.max(0, Math.min(1, relY));
            if (screenTapDot && screenPreviewFrame) {
                const frameRect = screenPreviewFrame.getBoundingClientRect();
                screenTapDot.style.left = `${e.clientX - frameRect.left}px`;
                screenTapDot.style.top = `${e.clientY - frameRect.top}px`;
                screenTapDot.classList.remove('hidden');
                clearTimeout(screenTapDotTimer);
                screenTapDotTimer = setTimeout(() => screenTapDot.classList.add('hidden'), 480);
            }

            haptic(12);
            if (screenStatusText) screenStatusText.textContent = 'Clicked PC screen…';
            socket.emit('screen_tap', { nx, ny, button: 'left' }, (res) => {
                if (res && res.ok) {
                    setTimeout(() => {
                        if (screenModal && !screenModal.classList.contains('hidden')) capturePcScreen();
                    }, 350);
                } else if (res?.error) {
                    showToast(res.error, true);
                }
            });
        });
    }

    if (openScreenBtn && screenModal) {
        openScreenBtn.addEventListener('click', () => {
            if (!isConnected) return showToast('Offline', true);
            if (!getPerms().canLockSleep) return showToast('Restricted by PC owner', true);
            haptic(12);
            screenModal.classList.remove('hidden');
            capturePcScreen();
        });
    }
    if (closeScreenModal) closeScreenModal.addEventListener('click', closeScreenModalView);
    if (screenRefreshBtn) {
        screenRefreshBtn.addEventListener('click', () => {
            haptic(10);
            capturePcScreen();
        });
    }
    if (screenAutoBtn) {
        screenAutoBtn.addEventListener('click', () => {
            haptic(10);
            if (screenAutoEnabled) {
                stopScreenAutoRefresh();
            } else {
                screenAutoEnabled = true;
                screenAutoBtn.textContent = 'Auto (3s): On';
                screenAutoBtn.classList.add('is-active-toggle');
                capturePcScreen();
                screenAutoTimer = setInterval(() => {
                    if (screenModal && !screenModal.classList.contains('hidden')) {
                        capturePcScreen();
                    } else {
                        stopScreenAutoRefresh();
                    }
                }, 3000);
            }
        });
    }
    if (screenPrivacyBtn) {
        screenPrivacyBtn.addEventListener('click', () => {
            if (!isConnected) return showToast('Offline', true);
            if (!getPerms().canLockSleep) return showToast('Restricted by PC owner', true);
            haptic(16);
            if (state.privacyLocked) {
                performPrivacyUnlock();
            } else {
                socket.emit('privacy_lock', (res) => {
                    if (res && res.ok) {
                        state.privacyLocked = true;
                        updatePrivacyUi();
                    } else if (res && res.error) {
                        showToast(res.error, true);
                    }
                });
            }
            setTimeout(() => {
                if (screenModal && !screenModal.classList.contains('hidden')) capturePcScreen();
            }, 800);
        });
    }

    // Running PC Apps / Windows Modal
    function renderRunningAppsList(apps) {
        if (!runningAppsList) return;
        runningAppsList.innerHTML = '';
        if (!Array.isArray(apps) || apps.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'empty-state-block';
            empty.textContent = 'No open desktop windows detected.';
            runningAppsList.appendChild(empty);
            return;
        }
        apps.forEach((app) => {
            const row = document.createElement('div');
            row.className = 'running-app-row';

            const info = document.createElement('div');
            info.className = 'running-app-info';

            const titleEl = document.createElement('span');
            titleEl.className = 'running-app-title';
            titleEl.textContent = app.title || app.name;

            const procEl = document.createElement('span');
            procEl.className = 'running-app-proc';
            procEl.textContent = app.name || `PID ${app.pid}`;

            info.appendChild(titleEl);
            info.appendChild(procEl);

            const actions = document.createElement('div');
            actions.className = 'running-app-actions';

            const focusBtn = document.createElement('button');
            focusBtn.type = 'button';
            focusBtn.className = 'btn-edit';
            focusBtn.textContent = 'Focus';
            focusBtn.addEventListener('click', () => {
                haptic(10);
                socket.emit('running_app_action', { pid: app.pid, action: 'focus' });
            });

            const closeBtn = document.createElement('button');
            closeBtn.type = 'button';
            closeBtn.className = 'btn-danger-sm';
            closeBtn.textContent = 'Close';
            closeBtn.addEventListener('click', () => {
                haptic(14);
                closeBtn.disabled = true;
                socket.emit('running_app_action', { pid: app.pid, action: 'close' }, (res) => {
                    if (res && res.ok) {
                        setTimeout(loadRunningApps, 250);
                    } else {
                        closeBtn.disabled = false;
                    }
                });
            });

            actions.appendChild(focusBtn);
            actions.appendChild(closeBtn);
            row.appendChild(info);
            row.appendChild(actions);
            runningAppsList.appendChild(row);
        });
    }

    function loadRunningApps() {
        if (!isConnected) return;
        if (runningAppsStatus) runningAppsStatus.textContent = 'Loading open windows…';
        socket.emit('running_apps_get', (res) => {
            if (!res || !res.ok) {
                if (runningAppsStatus) runningAppsStatus.textContent = res?.error || 'Could not load open windows.';
                renderRunningAppsList([]);
                return;
            }
            const list = res.apps || [];
            if (runningAppsStatus) {
                runningAppsStatus.textContent = `${list.length} open window${list.length === 1 ? '' : 's'}${res.simulated ? ' (preview)' : ''}`;
            }
            renderRunningAppsList(list);
        });
    }

    if (openAppsBtn && runningAppsModal) {
        openAppsBtn.addEventListener('click', () => {
            if (!isConnected) return showToast('Offline', true);
            if (!getPerms().canLockSleep) return showToast('Restricted by PC owner', true);
            haptic(12);
            runningAppsModal.classList.remove('hidden');
            loadRunningApps();
        });
    }
    if (closeAppsModal && runningAppsModal) {
        closeAppsModal.addEventListener('click', () => runningAppsModal.classList.add('hidden'));
    }
    if (appsRefreshBtn) {
        appsRefreshBtn.addEventListener('click', () => {
            haptic(10);
            loadRunningApps();
        });
    }

    function ensureLiveConnection() {
        if (!socket) return;
        if (!socket.connected) {
            socket.connect();
        } else if (myToken && !state.device) {
            socket.emit('verify_token', myToken);
        }
    }

    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) ensureLiveConnection();
    });
    window.addEventListener('focus', ensureLiveConnection);
    window.addEventListener('online', ensureLiveConnection);
});