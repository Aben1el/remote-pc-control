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
        activeScope: 'shared', // 'shared' | 'personal'
        draftWorkspaces: {}
    };

    // Privacy Lock, Volume & Trackpad elements
    const privacyLockBtn = document.getElementById('privacy-lock-btn');
    const unlockPcBtn = document.getElementById('unlock-pc-btn');
    const unlockPcSub = document.getElementById('unlock-pc-sub');
    const volumeSlider = document.getElementById('volume-slider');
    const volumeLevelLabel = document.getElementById('volume-level-label');
    const volumeMuteBtn = document.getElementById('volume-mute-btn');
    const volumeIconOn = document.getElementById('volume-icon-on');
    const volumeIconOff = document.getElementById('volume-icon-off');
    const volumeDownBtn = document.getElementById('volume-down-btn');
    const volumeUpBtn = document.getElementById('volume-up-btn');
    const trackpadModal = document.getElementById('trackpad-modal');
    const expandTrackpadBtn = document.getElementById('expand-trackpad-btn');
    const closeTrackpadModal = document.getElementById('close-trackpad-modal');
    const inlineTrackpad = document.getElementById('inline-trackpad');
    const modalTrackpad = document.getElementById('modal-trackpad');
    const remoteKbInput = document.getElementById('remote-kb-input');
    const remoteKbSend = document.getElementById('remote-kb-send');
    const modalKbInput = document.getElementById('modal-kb-input');
    const modalKbSend = document.getElementById('modal-kb-send');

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

    function openConfirm(title, message) {
        return new Promise((resolve) => {
            confirmTitle.textContent = title;
            confirmMessage.textContent = message;
            confirmModal.classList.remove('hidden');

            const cleanup = (result) => {
                confirmModal.classList.add('hidden');
                confirmOk.removeEventListener('click', onOk);
                confirmCancel.removeEventListener('click', onCancel);
                confirmClose.removeEventListener('click', onCancel);
                resolve(result);
            };
            const onOk = () => cleanup(true);
            const onCancel = () => cleanup(false);

            confirmOk.addEventListener('click', onOk);
            confirmCancel.addEventListener('click', onCancel);
            confirmClose.addEventListener('click', onCancel);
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

        const canWake = Boolean(perms.canLockSleep || perms.canShutdown);
        syncWolToAndroid(payload.wol, canWake);

        updatePrivacyUi();
        updateVolumeUi();
        updatePowerControls();
        updateWorkspaceTabs();
        renderWorkspaces();
    }

    function updatePrivacyUi() {
        const locked = Boolean(state.privacyLocked);
        if (privacyLockBtn) privacyLockBtn.classList.toggle('is-locked', locked);
        if (unlockPcBtn) unlockPcBtn.classList.toggle('is-locked', locked);
        if (unlockPcSub) {
            unlockPcSub.textContent = locked
                ? 'PC is locked · Tap for fingerprint'
                : 'Opens Privacy Lock · Fingerprint';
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

    function updatePowerControls() {
        const perms = getPerms();
        document.querySelectorAll('.power-grid .btn[data-action]').forEach((btn) => {
            const permKey = btn.dataset.perm;
            const allowed = permKey ? Boolean(perms[permKey]) : false;
            btn.disabled = !isConnected || !allowed;
            btn.classList.toggle('btn-restricted', !allowed);
        });

        [privacyLockBtn, unlockPcBtn].forEach((btn) => {
            if (!btn) return;
            const allowed = Boolean(perms.canLockSleep);
            btn.disabled = !isConnected || !allowed;
            btn.classList.toggle('btn-restricted', !allowed);
        });

        // Wake PC stays enabled even when the PC is asleep/offline!
        const canWake = Boolean(perms.canLockSleep || perms.canShutdown);
        if (wakePcBtn) {
            wakePcBtn.disabled = !canWake;
            wakePcBtn.classList.toggle('btn-restricted', !canWake);
        }
        if (bannerWakeBtn) {
            bannerWakeBtn.classList.toggle('hidden', !hasNativeWol && !canWake);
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
    const MODAL_STACK = [confirmModal, appPickerModal, trackpadModal, renameModal, modal];
    MODAL_STACK.forEach((m) => {
        if (!m) return;
        m.addEventListener('click', (e) => {
            if (e.target === m) {
                if (m === confirmModal) confirmCancel.click();
                else m.classList.add('hidden');
            }
        });
    });

    function closeTopModal() {
        for (const m of MODAL_STACK) {
            if (!m.classList.contains('hidden')) {
                if (m === confirmModal) confirmCancel.click();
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
                    `Are you sure you want to ${originalLabel.toLowerCase()} ${state.pcName}?`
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
            socket.emit('privacy_lock');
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