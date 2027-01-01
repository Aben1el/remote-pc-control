document.addEventListener('DOMContentLoaded', () => {
    const SESSION_KEY = 'pccc_admin_session';

    // Auth elements
    const authScreen = document.getElementById('admin-auth-screen');
    const authTitle = document.getElementById('admin-auth-title');
    const authSubtitle = document.getElementById('admin-auth-subtitle');
    const adminApp = document.getElementById('admin-app');
    const loginPassword = document.getElementById('admin-login-password');
    const loginBtn = document.getElementById('admin-login-btn');
    const loginError = document.getElementById('admin-login-error');
    const lockBtn = document.getElementById('admin-lock-btn');

    // Header & status
    const pcNameHeading = document.getElementById('admin-pc-name');
    const envLabel = document.getElementById('admin-env-label');
    const statusIndicator = document.getElementById('admin-status-indicator');
    const statusText = document.getElementById('admin-status-text');
    const tabDeviceCount = document.getElementById('tab-device-count');
    const toastEl = document.getElementById('admin-toast');

    // Overview & Pairing
    const statOnline = document.getElementById('stat-online');
    const statTotal = document.getElementById('stat-total');
    const statWorkspaces = document.getElementById('stat-workspaces');
    const statUptime = document.getElementById('stat-uptime');
    const pairingStateBadge = document.getElementById('pairing-state-badge');
    const codeDisplay = document.getElementById('pairing-code-display');
    const btnRegen = document.getElementById('btn-regen-code');
    const btnTogglePairing = document.getElementById('btn-toggle-pairing');
    const toggleRotateCode = document.getElementById('toggle-rotate-code');
    const qrImage = document.getElementById('qr-image');
    const pairUrlInput = document.getElementById('pair-url-input');
    const btnCopyUrl = document.getElementById('btn-copy-url');
    const ifaceSelect = document.getElementById('iface-select');
    const toggleEmbedCode = document.getElementById('toggle-embed-code');
    const quickPublicUrl = document.getElementById('quick-public-url');
    const btnSaveQuickUrl = document.getElementById('btn-save-quick-url');
    const btnClearQuickUrl = document.getElementById('btn-clear-quick-url');
    const publicUrlWarning = document.getElementById('public-url-warning');
    const qrModeHint = document.getElementById('qr-mode-hint');
    const adminRefreshStats = document.getElementById('admin-refresh-stats');
    const adminVitalsText = document.getElementById('admin-vitals-text');
    const adminTimerBar = document.getElementById('admin-timer-bar');
    const adminTimerText = document.getElementById('admin-timer-text');
    const adminCancelTimer = document.getElementById('admin-cancel-timer');
    const adminTimerMinutes = document.getElementById('admin-timer-minutes');
    const adminTimerAction = document.getElementById('admin-timer-action');
    const adminStartTimer = document.getElementById('admin-start-timer');

    // Devices
    const deviceListContainer = document.getElementById('device-list-container');
    const btnUnpairAll = document.getElementById('btn-unpair-all');

    // Workspaces
    const adminWsContainer = document.getElementById('admin-workspace-container');
    const adminAddWs = document.getElementById('admin-add-ws');
    const adminSaveWs = document.getElementById('admin-save-ws');

    // Activity
    const activityContainer = document.getElementById('activity-log-container');
    const btnClearLog = document.getElementById('btn-clear-log');

    // Settings
    const settingPcName = document.getElementById('setting-pc-name');
    const settingDefaultRole = document.getElementById('setting-default-role');
    const btnSaveSettings = document.getElementById('btn-save-settings');
    const toggleAutostart = document.getElementById('toggle-autostart');
    const autostartStateBadge = document.getElementById('autostart-state-badge');
    const passwordStateBadge = document.getElementById('password-state-badge');
    const settingNewPassword = document.getElementById('setting-new-password');
    const btnSetPassword = document.getElementById('btn-set-password');
    const btnRemovePassword = document.getElementById('btn-remove-password');
    const firewallCmdInput = document.getElementById('firewall-cmd-input');
    const btnCopyFirewall = document.getElementById('btn-copy-firewall');
    const remoteModeBadge = document.getElementById('remote-mode-badge');
    const settingPublicUrl = document.getElementById('setting-public-url');
    const btnSavePublicUrl = document.getElementById('btn-save-public-url');
    const btnClearPublicUrl = document.getElementById('btn-clear-public-url');
    const tunnelCmdInput = document.getElementById('tunnel-cmd-input');
    const btnCopyTunnel = document.getElementById('btn-copy-tunnel');
    const wolStateBadge = document.getElementById('wol-state-badge');
    const settingWolMac = document.getElementById('setting-wol-mac');
    const btnSaveWolMac = document.getElementById('btn-save-wol-mac');
    const btnAutoWolMac = document.getElementById('btn-auto-wol-mac');
    const wolBroadcastInput = document.getElementById('wol-broadcast-input');
    const btnCopyWolMac = document.getElementById('btn-copy-wol-mac');
    const wolPsCmdInput = document.getElementById('wol-ps-cmd-input');
    const btnCopyWolPs = document.getElementById('btn-copy-wol-ps');

    // Picker modal
    const pickerModal = document.getElementById('admin-app-picker-modal');
    const pickerTitle = document.getElementById('admin-picker-title');
    const pickerClose = document.getElementById('admin-close-picker');
    const pickerSearch = document.getElementById('admin-picker-search');
    const pickerTabs = document.getElementById('admin-picker-tabs');
    const pickerStatus = document.getElementById('admin-picker-status');
    const pickerRescan = document.getElementById('admin-picker-rescan');
    const pickerList = document.getElementById('admin-picker-list');
    const pickerSummary = document.getElementById('admin-picker-summary');
    const pickerDone = document.getElementById('admin-picker-done');

    // Confirm modal
    const confirmModal = document.getElementById('admin-confirm-modal');
    const confirmTitle = document.getElementById('admin-confirm-title');
    const confirmMessage = document.getElementById('admin-confirm-message');
    const confirmOk = document.getElementById('admin-confirm-ok');
    const confirmCancel = document.getElementById('admin-confirm-cancel');
    const confirmClose = document.getElementById('admin-confirm-close');

    const PERMISSION_DEFS = [
        { key: 'canViewShared', label: 'View shared workspaces' },
        { key: 'canEditOwnWorkspaces', label: 'Edit own workspaces' },
        { key: 'canEditSharedWorkspaces', label: 'Edit shared workspaces' },
        { key: 'canLockSleep', label: 'Sleep & Lock PC' },
        { key: 'canShutdown', label: 'Shut Down & Restart PC' }
    ];

    let adminData = null;
    let draftWorkspaces = {};
    let wsDirty = false;
    let deferredDevices = null;
    let toastTimer = null;
    let sessionToken = null;
    try {
        sessionToken = sessionStorage.getItem(SESSION_KEY);
    } catch {
        sessionToken = null;
    }

    function saveSession(token) {
        sessionToken = token;
        try {
            if (token) sessionStorage.setItem(SESSION_KEY, token);
            else sessionStorage.removeItem(SESSION_KEY);
        } catch {
            // ignore
        }
    }

    function showToast(message, isError = false) {
        toastEl.textContent = message;
        toastEl.classList.remove('hidden', 'toast-error');
        if (isError) toastEl.classList.add('toast-error');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2800);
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

    function formatUptime(seconds) {
        const s = Math.max(0, Number(seconds) || 0);
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        if (h > 0) return `${h}h ${m}m`;
        if (m > 0) return `${m}m`;
        return `${s}s`;
    }

    function formatRelativeTime(iso) {
        if (!iso) return 'Unknown';
        const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
        if (diffSec < 15) return 'Just now';
        if (diffSec < 60) return `${diffSec}s ago`;
        if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
        if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
        return new Date(iso).toLocaleDateString();
    }

    async function copyText(inputEl, label) {
        try {
            await navigator.clipboard.writeText(inputEl.value);
            showToast(`${label} copied`);
        } catch {
            inputEl.select();
            document.execCommand('copy');
            showToast(`${label} copied`);
        }
    }

    // Tabs
    document.querySelectorAll('.admin-tab').forEach((tab) => {
        tab.addEventListener('click', () => {
            const target = tab.dataset.tab;
            document.querySelectorAll('.admin-tab').forEach((t) => {
                const active = t.dataset.tab === target;
                t.classList.toggle('active', active);
                t.setAttribute('aria-selected', String(active));
            });
            document.querySelectorAll('.admin-panel').forEach((panel) => {
                const active = panel.id === `panel-${target}`;
                panel.classList.toggle('active', active);
                panel.classList.toggle('hidden', !active);
            });
        });
    });

    // Socket.IO connection
    if (typeof io !== 'function') {
        statusIndicator.classList.remove('online');
        statusIndicator.classList.add('offline');
        statusText.textContent = 'Socket Error';
        return;
    }

    const socket = io({
        transports: ['polling', 'websocket'],
        reconnection: true,
        reconnectionAttempts: Infinity
    });

    socket.on('connect', () => {
        statusIndicator.classList.remove('offline');
        statusIndicator.classList.add('online');
        statusText.textContent = 'Active';
        socket.emit('admin_connect', sessionToken);
    });

    socket.on('disconnect', () => {
        statusIndicator.classList.remove('online');
        statusIndicator.classList.add('offline');
        statusText.textContent = 'Reconnecting…';
    });

    socket.on('admin_auth_required', (data) => {
        adminApp.classList.add('hidden');
        authScreen.classList.remove('hidden');
        const remoteLocked = Boolean(data && data.remoteLocked);
        const passwordGroup = loginPassword ? loginPassword.closest('.field-group') : null;
        if (authTitle) {
            authTitle.textContent = remoteLocked ? 'Local PC Setup Required' : 'Admin Dashboard Locked';
        }
        if (authSubtitle) {
            authSubtitle.textContent = remoteLocked
                ? 'Open Relay Admin on the PC itself (http://localhost:3000/admin) and set an Admin Password before accessing Admin from another device.'
                : 'Enter your admin password to manage pairing, devices, and permissions.';
        }
        if (passwordGroup) passwordGroup.classList.toggle('hidden', remoteLocked);
        if (loginBtn) loginBtn.classList.toggle('hidden', remoteLocked);
        if (data && data.message && !remoteLocked) {
            loginError.textContent = data.message;
            loginError.classList.add('show');
        } else {
            loginError.classList.remove('show');
        }
        if (!remoteLocked && loginPassword) loginPassword.focus();
    });

    socket.on('admin_auth_ok', (data) => {
        if (data && data.sessionToken) saveSession(data.sessionToken);
        authScreen.classList.add('hidden');
        adminApp.classList.remove('hidden');
        loginError.classList.remove('show');
        loginPassword.value = '';
        fetchAdminSystemStats();
    });

    socket.on('admin_toast', (data) => {
        if (!data) return;
        showToast(data.message || 'Done', !data.success);
    });

    socket.on('admin_data_update', (data) => {
        adminData = data;
        renderOverview(data);
        renderDevices(data.devices || []);
        if (!wsDirty) {
            draftWorkspaces = JSON.parse(JSON.stringify(data.sharedWorkspaces || {}));
            renderAdminWorkspaces();
        }
        renderActivityLog(data.activityLog || []);
        renderSettings(data);
    });

    // Login / Logout
    function attemptAdminLogin() {
        loginError.classList.remove('show');
        socket.emit('admin_login', loginPassword.value);
    }
    loginBtn.addEventListener('click', attemptAdminLogin);
    loginPassword.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') attemptAdminLogin();
    });
    lockBtn.addEventListener('click', () => {
        saveSession(null);
        socket.emit('admin_logout');
    });

    // Overview & Pairing rendering
    function renderOverview(data) {
        pcNameHeading.textContent = data.pcName || 'Relay';
        envLabel.textContent = `v${data.version || '2.0'} · ${data.isWindows ? 'Windows' : 'Preview'}`;
        lockBtn.classList.toggle('hidden', !data.hasAdminPassword);

        const devices = data.devices || [];
        const onlineCount = devices.filter((d) => d.online).length;
        statOnline.textContent = String(onlineCount);
        statTotal.textContent = String(devices.length);
        tabDeviceCount.textContent = String(devices.length);
        statWorkspaces.textContent = String(Object.keys(data.sharedWorkspaces || {}).length);
        statUptime.textContent = formatUptime(data.uptimeSeconds);

        codeDisplay.textContent = data.pairingEnabled ? data.code : 'PAUSED';
        codeDisplay.classList.toggle('code-paused', !data.pairingEnabled);
        pairingStateBadge.textContent = data.pairingEnabled ? 'Open' : 'Paused';
        pairingStateBadge.className = `state-chip ${data.pairingEnabled ? 'open' : 'paused'}`;
        btnTogglePairing.textContent = data.pairingEnabled ? 'Pause Pairing' : 'Resume Pairing';

        toggleRotateCode.checked = Boolean(data.rotateCodeOnPair);
        toggleEmbedCode.checked = Boolean(data.embedCodeInQr);
        if (qrModeHint) {
            qrModeHint.textContent = !data.pairingEnabled
                ? 'Pairing is paused — resume to allow new QR scans.'
                : data.embedCodeInQr
                    ? 'Scan with your phone camera to connect directly.'
                    : 'Scan to open the link, then enter the 6-digit code.';
        }

        if (data.qrDataUrl) {
            qrImage.src = data.qrDataUrl;
        }
        pairUrlInput.value = data.pairUrl || `http://${data.ip}:${data.port}`;

        const hasCustomUrl = Boolean(data.publicUrl);
        if (document.activeElement !== quickPublicUrl) {
            quickPublicUrl.value = data.publicUrl || '';
        }
        btnClearQuickUrl.classList.toggle('hidden', !hasCustomUrl);
        const showSecurityWarning = hasCustomUrl && !data.hasAdminPassword;
        publicUrlWarning.classList.toggle('hidden', !showSecurityWarning);

        // Network adapter selector
        ifaceSelect.innerHTML = '';
        (data.interfaces || []).forEach((iface) => {
            const opt = document.createElement('option');
            opt.value = iface.address;
            opt.textContent = `${iface.address} (${iface.name})`;
            if (iface.address === data.ip) opt.selected = true;
            ifaceSelect.appendChild(opt);
        });

        renderAdminSleepTimer(data.sleepTimer);
    }

    let adminTimerInterval = null;
    function formatAdminCountdown(totalSeconds) {
        const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const sec = s % 60;
        const pad = (n) => String(n).padStart(2, '0');
        return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
    }

    function renderAdminSleepTimer(timerData) {
        if (!adminTimerBar || !adminTimerText) return;
        const endsAtMs = timerData && timerData.active && timerData.endsAt ? new Date(timerData.endsAt).getTime() : 0;
        const remaining = endsAtMs > 0 ? Math.max(0, Math.ceil((endsAtMs - Date.now()) / 1000)) : 0;
        const active = Boolean(timerData && timerData.active && remaining > 0);
        adminTimerBar.classList.toggle('hidden', !active);
        if (active) {
            const labelMap = { sleep: 'Sleep', lock: 'Lock', privacy_lock: 'Privacy Lock', display_off: 'Screen Off', restart: 'Restart', shutdown: 'Shut Down' };
            const actionLabel = labelMap[timerData.action] || timerData.action;
            const bySuffix = timerData.setBy ? ` (set by ${timerData.setBy})` : '';
            adminTimerText.textContent = `Scheduled: ${actionLabel} in ${formatAdminCountdown(remaining)}${bySuffix}`;
            if (!adminTimerInterval) {
                adminTimerInterval = setInterval(() => {
                    renderAdminSleepTimer(adminData?.sleepTimer);
                }, 1000);
            }
        } else if (adminTimerInterval) {
            clearInterval(adminTimerInterval);
            adminTimerInterval = null;
        }
    }

    function fetchAdminSystemStats() {
        if (!socket || !socket.connected || !adminVitalsText) return;
        socket.emit('admin_get_system_stats', (stats) => {
            if (!stats || !stats.ok) return;
            const parts = [];
            if (typeof stats.cpuPct === 'number') parts.push(`CPU ${stats.cpuPct}%`);
            if (typeof stats.ramUsedGb === 'number' && typeof stats.ramTotalGb === 'number') {
                parts.push(`Memory ${stats.ramUsedGb} / ${stats.ramTotalGb} GB (${stats.ramPct}%)`);
            }
            if (typeof stats.diskFreeGb === 'number') parts.push(`Disk C: ${stats.diskFreeGb} GB free`);
            if (typeof stats.batteryPct === 'number') {
                parts.push(`Battery ${stats.batteryPct}%${stats.batteryCharging ? ' (charging)' : ''}`);
            }
            if (typeof stats.brightness === 'number') parts.push(`Brightness ${stats.brightness}%`);
            adminVitalsText.textContent = parts.length ? parts.join(' · ') : 'PC metrics ready';
        });
    }

    if (adminRefreshStats) {
        adminRefreshStats.addEventListener('click', () => {
            if (adminVitalsText) adminVitalsText.textContent = 'Refreshing PC metrics…';
            fetchAdminSystemStats();
        });
    }
    if (adminCancelTimer) {
        adminCancelTimer.addEventListener('click', () => {
            socket.emit('admin_cancel_sleep_timer');
        });
    }
    if (adminStartTimer) {
        adminStartTimer.addEventListener('click', () => {
            const minutes = Number(adminTimerMinutes?.value) || 30;
            const action = adminTimerAction?.value || 'sleep';
            socket.emit('admin_set_sleep_timer', { minutes, action });
        });
    }

    btnSaveQuickUrl.addEventListener('click', () => {
        socket.emit('admin_update_settings', { publicUrl: quickPublicUrl.value.trim() || null });
    });
    btnClearQuickUrl.addEventListener('click', () => {
        quickPublicUrl.value = '';
        socket.emit('admin_update_settings', { publicUrl: null });
    });

    btnRegen.addEventListener('click', () => socket.emit('admin_regenerate_code'));
    btnTogglePairing.addEventListener('click', () => {
        if (!adminData) return;
        socket.emit('admin_update_settings', { pairingEnabled: !adminData.pairingEnabled });
    });
    toggleRotateCode.addEventListener('change', () => {
        socket.emit('admin_update_settings', { rotateCodeOnPair: toggleRotateCode.checked });
    });
    toggleEmbedCode.addEventListener('change', () => {
        socket.emit('admin_update_settings', { embedCodeInQr: toggleEmbedCode.checked });
    });
    ifaceSelect.addEventListener('change', () => {
        socket.emit('admin_update_settings', { selectedIp: ifaceSelect.value });
    });
    btnCopyUrl.addEventListener('click', () => copyText(pairUrlInput, 'Pairing link'));

    // Devices & Permissions rendering
    function renderDevices(devices) {
        const activeEl = document.activeElement;
        if (
            activeEl &&
            activeEl.classList &&
            activeEl.classList.contains('device-inline-name') &&
            deviceListContainer.contains(activeEl)
        ) {
            deferredDevices = devices;
            return;
        }
        deferredDevices = null;
        deviceListContainer.innerHTML = '';
        btnUnpairAll.disabled = devices.length === 0;

        if (devices.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'empty-state-block';
            empty.textContent = 'No devices paired yet. Share the 6-digit pairing code or QR code to add phones, tablets, or teammates.';
            deviceListContainer.appendChild(empty);
            return;
        }

        devices.forEach((dev) => {
            const card = document.createElement('div');
            card.className = 'device-card';

            // Top row: Presence + Name + Role + Unpair
            const top = document.createElement('div');
            top.className = 'device-card-top';

            const identity = document.createElement('div');
            identity.className = 'device-identity';

            const dot = document.createElement('span');
            dot.className = `presence-dot ${dev.online ? 'online' : 'offline'}`;
            dot.title = dev.online ? 'Online' : 'Offline';

            const nameWrap = document.createElement('div');
            nameWrap.className = 'device-name-wrap';

            const nameInput = document.createElement('input');
            nameInput.type = 'text';
            nameInput.className = 'device-inline-name';
            nameInput.value = dev.name;
            nameInput.maxLength = 40;
            nameInput.setAttribute('aria-label', `Device name for ${dev.name}`);
            nameInput.addEventListener('change', () => {
                const nextName = nameInput.value.trim();
                if (nextName && nextName !== dev.name) {
                    socket.emit('admin_update_device', { id: dev.id, name: nextName });
                } else {
                    nameInput.value = dev.name;
                }
            });
            nameInput.addEventListener('blur', () => {
                if (deferredDevices) {
                    const nextList = deferredDevices;
                    deferredDevices = null;
                    setTimeout(() => renderDevices(nextList), 0);
                }
            });

            const meta = document.createElement('span');
            meta.className = 'device-meta';
            meta.textContent = `${dev.userAgent || 'Browser'} · ${dev.online ? 'Online' : `Seen ${formatRelativeTime(dev.lastSeen)}`} · ${dev.workspaceCount || 0} personal`;

            nameWrap.appendChild(nameInput);
            nameWrap.appendChild(meta);
            identity.appendChild(dot);
            identity.appendChild(nameWrap);

            const actions = document.createElement('div');
            actions.className = 'device-card-actions';

            const roleSelect = document.createElement('select');
            roleSelect.className = 'select-input role-select';
            [
                { value: 'guest', label: 'Guest' },
                { value: 'member', label: 'Member' },
                { value: 'owner', label: 'Owner' }
            ].forEach((r) => {
                const opt = document.createElement('option');
                opt.value = r.value;
                opt.textContent = r.label;
                if (dev.role === r.value) opt.selected = true;
                roleSelect.appendChild(opt);
            });
            roleSelect.addEventListener('change', () => {
                socket.emit('admin_update_device', { id: dev.id, role: roleSelect.value });
            });

            const unpairBtn = document.createElement('button');
            unpairBtn.type = 'button';
            unpairBtn.className = 'btn-danger-sm';
            unpairBtn.textContent = 'Unpair';
            unpairBtn.addEventListener('click', async () => {
                const ok = await openConfirm('Unpair Device', `Remove "${dev.name}"? It will need the pairing code to reconnect.`);
                if (ok) socket.emit('admin_unpair_device', dev.id);
            });

            actions.appendChild(roleSelect);
            actions.appendChild(unpairBtn);
            top.appendChild(identity);
            top.appendChild(actions);

            // Granular permissions grid
            const permsGrid = document.createElement('div');
            permsGrid.className = 'perms-grid';
            PERMISSION_DEFS.forEach((def) => {
                const label = document.createElement('label');
                label.className = 'perm-toggle';
                const cb = document.createElement('input');
                cb.type = 'checkbox';
                cb.checked = Boolean(dev.permissions && dev.permissions[def.key]);
                cb.addEventListener('change', () => {
                    socket.emit('admin_update_device', {
                        id: dev.id,
                        permissions: { [def.key]: cb.checked }
                    });
                });
                const span = document.createElement('span');
                span.textContent = def.label;
                label.appendChild(cb);
                label.appendChild(span);
                permsGrid.appendChild(label);
            });

            card.appendChild(top);
            card.appendChild(permsGrid);
            deviceListContainer.appendChild(card);
        });
    }

    btnUnpairAll.addEventListener('click', async () => {
        const count = adminData?.devices?.length || 0;
        if (count === 0) return;
        const ok = await openConfirm('Unpair All Devices', `Disconnect all ${count} paired device${count === 1 ? '' : 's'} immediately?`);
        if (ok) socket.emit('admin_unpair_all');
    });

    // Shared Workspaces editor & Multi-select PC App Picker
    const adminPcPicker = window.RelayAppPicker.createPickerController({
        modal: pickerModal,
        titleEl: pickerTitle,
        searchInput: pickerSearch,
        tabsContainer: pickerTabs,
        statusEl: pickerStatus,
        rescanBtn: pickerRescan,
        listContainer: pickerList,
        summaryEl: pickerSummary,
        doneBtn: pickerDone,
        closeBtn: pickerClose,
        getSocket: () => socket
    });

    window.RelayAppPicker.onCatalogUpdate(() => {
        if (document.getElementById('panel-workspaces')?.classList.contains('active')) {
            syncWsDraft();
            renderAdminWorkspaces();
        }
    });

    function syncWsDraft() {
        const next = {};
        adminWsContainer.querySelectorAll('.workspace-editor').forEach((editor) => {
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
        draftWorkspaces = next;
    }

    function renderAdminWorkspaces() {
        adminPcPicker.preload(socket);
        adminWsContainer.innerHTML = '';
        const names = Object.keys(draftWorkspaces || {});
        if (names.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'empty-state-block';
            empty.textContent = 'No shared workspaces yet. Add one below to choose apps installed on your PC.';
            adminWsContainer.appendChild(empty);
            return;
        }

        names.forEach((wsName) => {
            const editor = document.createElement('div');
            editor.className = 'workspace-editor';

            const header = document.createElement('div');
            header.className = 'workspace-header';

            const nameInput = document.createElement('input');
            nameInput.type = 'text';
            nameInput.className = 'workspace-name-input';
            nameInput.value = wsName;
            nameInput.dataset.originalName = wsName;
            nameInput.placeholder = 'Workspace Name';
            nameInput.addEventListener('input', () => { wsDirty = true; });

            const deleteBtn = document.createElement('button');
            deleteBtn.type = 'button';
            deleteBtn.className = 'btn-delete-workspace';
            deleteBtn.textContent = 'Delete';
            deleteBtn.addEventListener('click', async () => {
                const label = nameInput.value.trim() || wsName;
                const ok = await openConfirm('Delete Shared Workspace', `Delete "${label}" for all paired devices?`);
                if (!ok) return;
                syncWsDraft();
                delete draftWorkspaces[label];
                wsDirty = true;
                renderAdminWorkspaces();
            });

            header.appendChild(nameInput);
            header.appendChild(deleteBtn);
            editor.appendChild(header);

            const items = Array.isArray(draftWorkspaces[wsName]) ? draftWorkspaces[wsName] : [];
            const realCount = items.filter((v) => String(v || '').trim()).length;
            const metaLine = document.createElement('p');
            metaLine.className = 'workspace-meta-line';
            metaLine.textContent = realCount === 0
                ? 'No apps selected yet'
                : `${realCount} app${realCount === 1 ? '' : 's'} / site${realCount === 1 ? '' : 's'}`;
            editor.appendChild(metaLine);

            const itemList = document.createElement('div');
            itemList.className = 'item-list';
            items.forEach((val, idx) => {
                const trimmed = String(val || '').trim();
                if (!trimmed) {
                    const row = document.createElement('div');
                    row.className = 'item-input-row';

                    const input = document.createElement('input');
                    input.type = 'text';
                    input.className = 'item-input';
                    input.value = '';
                    input.placeholder = 'Website URL or C:\\path\\to\\app.exe';
                    input.addEventListener('input', () => { wsDirty = true; });

                    const rmBtn = document.createElement('button');
                    rmBtn.type = 'button';
                    rmBtn.className = 'btn-remove-item';
                    rmBtn.textContent = '×';
                    rmBtn.addEventListener('click', () => {
                        syncWsDraft();
                        const key = nameInput.value.trim() || nameInput.dataset.originalName;
                        if (Array.isArray(draftWorkspaces[key])) draftWorkspaces[key].splice(idx, 1);
                        wsDirty = true;
                        renderAdminWorkspaces();
                    });

                    row.appendChild(input);
                    row.appendChild(rmBtn);
                    itemList.appendChild(row);
                    return;
                }

                const row = document.createElement('div');
                row.className = 'workspace-app-row';
                row.dataset.value = trimmed;

                const meta = window.RelayAppPicker.resolveDisplayMeta(trimmed);
                const info = document.createElement('div');
                info.className = 'workspace-app-info';
                const nm = document.createElement('span');
                nm.className = 'workspace-app-name';
                nm.textContent = meta.label;
                const sb = document.createElement('span');
                sb.className = 'workspace-app-sub';
                sb.textContent = meta.subtitle;
                info.appendChild(nm);
                info.appendChild(sb);

                const rmBtn = document.createElement('button');
                rmBtn.type = 'button';
                rmBtn.className = 'btn-remove-item';
                rmBtn.textContent = '×';
                rmBtn.addEventListener('click', () => {
                    syncWsDraft();
                    const key = nameInput.value.trim() || nameInput.dataset.originalName;
                    if (Array.isArray(draftWorkspaces[key])) draftWorkspaces[key].splice(idx, 1);
                    wsDirty = true;
                    renderAdminWorkspaces();
                });

                row.appendChild(window.RelayAppPicker.createIconTile(meta));
                row.appendChild(info);
                row.appendChild(rmBtn);
                itemList.appendChild(row);
            });
            editor.appendChild(itemList);

            const actionsRow = document.createElement('div');
            actionsRow.className = 'workspace-editor-actions';

            const chooseBtn = document.createElement('button');
            chooseBtn.type = 'button';
            chooseBtn.className = 'btn-choose-pc-apps';
            chooseBtn.textContent = 'Choose apps from PC';
            chooseBtn.addEventListener('click', () => {
                syncWsDraft();
                const key = nameInput.value.trim() || wsName;
                const current = (draftWorkspaces[key] || [])
                    .map((v) => String(v || '').trim())
                    .filter(Boolean);
                adminPcPicker.open({
                    workspaceName: key,
                    currentItems: current,
                    onApply: (selected) => {
                        syncWsDraft();
                        const targetKey = nameInput.value.trim() || key;
                        draftWorkspaces[targetKey] = selected;
                        wsDirty = true;
                        renderAdminWorkspaces();
                    }
                });
            });

            const customBtn = document.createElement('button');
            customBtn.type = 'button';
            customBtn.className = 'btn-add-custom-item';
            customBtn.textContent = '+ Custom';
            customBtn.addEventListener('click', () => {
                syncWsDraft();
                const key = nameInput.value.trim() || nameInput.dataset.originalName;
                if (!Array.isArray(draftWorkspaces[key])) draftWorkspaces[key] = [];
                draftWorkspaces[key].push('');
                wsDirty = true;
                renderAdminWorkspaces();
            });

            actionsRow.appendChild(chooseBtn);
            actionsRow.appendChild(customBtn);
            editor.appendChild(actionsRow);
            adminWsContainer.appendChild(editor);
        });
    }

    adminAddWs.addEventListener('click', () => {
        syncWsDraft();
        let idx = Object.keys(draftWorkspaces).length + 1;
        let name = `WORKSPACE ${idx}`;
        while (Object.prototype.hasOwnProperty.call(draftWorkspaces, name)) {
            idx += 1;
            name = `WORKSPACE ${idx}`;
        }
        draftWorkspaces[name] = [];
        wsDirty = true;
        renderAdminWorkspaces();
        adminPcPicker.open({
            workspaceName: name,
            currentItems: [],
            onApply: (selected) => {
                syncWsDraft();
                draftWorkspaces[name] = selected;
                wsDirty = true;
                renderAdminWorkspaces();
            }
        });
    });

    adminSaveWs.addEventListener('click', () => {
        syncWsDraft();
        const cleaned = {};
        for (const [k, items] of Object.entries(draftWorkspaces)) {
            const name = k.trim();
            if (!name) continue;
            cleaned[name] = (items || []).map((v) => String(v).trim()).filter(Boolean);
        }
        wsDirty = false;
        socket.emit('admin_save_shared_workspaces', cleaned);
    });

    // Activity Log
    function renderActivityLog(entries) {
        activityContainer.innerHTML = '';
        if (entries.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'empty-state-block';
            empty.textContent = 'No activity recorded yet.';
            activityContainer.appendChild(empty);
            return;
        }
        entries.forEach((entry) => {
            const row = document.createElement('div');
            row.className = `activity-row type-${entry.type || 'info'}`;

            const body = document.createElement('div');
            body.className = 'activity-body';
            const actor = document.createElement('strong');
            actor.textContent = entry.actor || 'System';
            const msg = document.createElement('span');
            msg.textContent = ` ${entry.message || ''}`;
            body.appendChild(actor);
            body.appendChild(msg);

            const time = document.createElement('span');
            time.className = 'activity-time';
            time.textContent = formatRelativeTime(entry.time);
            time.title = entry.time ? new Date(entry.time).toLocaleString() : '';

            row.appendChild(body);
            row.appendChild(time);
            activityContainer.appendChild(row);
        });
    }

    btnClearLog.addEventListener('click', async () => {
        const ok = await openConfirm('Clear Activity Log', 'Remove all recorded activity entries?');
        if (ok) socket.emit('admin_clear_log');
    });

    // Settings
    function renderSettings(data) {
        if (document.activeElement !== settingPcName) {
            settingPcName.value = data.pcName || '';
        }
        if (document.activeElement !== settingPublicUrl) {
            settingPublicUrl.value = data.publicUrl || '';
        }
        settingDefaultRole.value = data.defaultRole || 'member';
        if (toggleAutostart && autostartStateBadge) {
            const autoEnabled = data.autoStart !== false;
            const active = Boolean(data.autostartActive);
            toggleAutostart.checked = autoEnabled;
            autostartStateBadge.textContent = active ? 'Active' : (autoEnabled ? 'Pending' : 'Off');
            autostartStateBadge.className = `state-chip ${active ? 'open' : ''}`;
        }
        passwordStateBadge.textContent = data.hasAdminPassword ? 'Enabled' : 'Off';
        passwordStateBadge.className = `state-chip ${data.hasAdminPassword ? 'open' : ''}`;
        btnRemovePassword.classList.toggle('hidden', !data.hasAdminPassword);
        const port = data.port || 3000;
        firewallCmdInput.value = `netsh advfirewall firewall add rule name="Relay" dir=in action=allow protocol=TCP localport=${port}`;
        tunnelCmdInput.value = `cloudflared tunnel --url http://localhost:${port}`;
        remoteModeBadge.textContent = data.publicUrl ? 'Remote URL' : 'Local / Adapter';
        remoteModeBadge.className = `state-chip ${data.publicUrl ? 'open' : ''}`;

        const wol = data.wol || {};
        if (document.activeElement !== settingWolMac) {
            settingWolMac.value = wol.macAddress || '';
        }
        const bcast = wol.broadcastIp || '255.255.255.255';
        wolBroadcastInput.value = wol.adapterName ? `${wol.adapterName} · ${bcast}` : bcast;
        if (wol.macAddress) {
            wolStateBadge.textContent = wol.macIsManual ? 'Manual MAC' : 'Ready';
            wolStateBadge.className = 'state-chip open';
        } else {
            wolStateBadge.textContent = 'No MAC';
            wolStateBadge.className = 'state-chip';
        }
    }

    btnSaveSettings.addEventListener('click', () => {
        socket.emit('admin_update_settings', {
            pcName: settingPcName.value.trim(),
            defaultRole: settingDefaultRole.value
        });
    });

    if (toggleAutostart) {
        toggleAutostart.addEventListener('change', () => {
            socket.emit('admin_update_settings', { autoStart: toggleAutostart.checked });
        });
    }

    btnSavePublicUrl.addEventListener('click', () => {
        socket.emit('admin_update_settings', { publicUrl: settingPublicUrl.value.trim() || null });
    });

    btnClearPublicUrl.addEventListener('click', () => {
        settingPublicUrl.value = '';
        socket.emit('admin_update_settings', { publicUrl: null });
    });

    btnSaveWolMac.addEventListener('click', () => {
        socket.emit('admin_update_settings', { wolMac: settingWolMac.value.trim() || null });
    });

    btnAutoWolMac.addEventListener('click', () => {
        settingWolMac.value = '';
        socket.emit('admin_update_settings', { wolMac: null });
    });

    btnCopyWolMac.addEventListener('click', () => {
        if (!settingWolMac.value.trim()) {
            showToast('No MAC address detected yet', true);
            return;
        }
        copyText(settingWolMac, 'MAC address');
    });

    btnSetPassword.addEventListener('click', () => {
        const pw = settingNewPassword.value;
        if (pw.length < 4) {
            showToast('Password must be at least 4 characters', true);
            return;
        }
        socket.emit('admin_set_password', { newPassword: pw });
        settingNewPassword.value = '';
    });

    btnRemovePassword.addEventListener('click', async () => {
        const ok = await openConfirm('Remove Admin Password', 'Anyone who can reach /admin will be able to open it without a password.');
        if (ok) socket.emit('admin_set_password', { remove: true });
    });

    btnCopyFirewall.addEventListener('click', () => copyText(firewallCmdInput, 'Firewall command'));
    btnCopyTunnel.addEventListener('click', () => copyText(tunnelCmdInput, 'Cloudflare Tunnel command'));
    if (btnCopyWolPs) {
        btnCopyWolPs.addEventListener('click', () => copyText(wolPsCmdInput, 'PowerShell WoL command'));
    }
});
