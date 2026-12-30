/* Shared multi-select PC App Picker for Relay (Mobile + Admin) */
(function () {
    const BUILTIN_WEBSITES = [
        { label: 'YouTube', value: 'https://www.youtube.com', source: 'Website', category: 'web' },
        { label: 'Spotify Web', value: 'https://open.spotify.com', source: 'Website', category: 'web' },
        { label: 'GitHub', value: 'https://github.com', source: 'Website', category: 'web' },
        { label: 'Gmail', value: 'https://mail.google.com', source: 'Website', category: 'web' },
        { label: 'Google Calendar', value: 'https://calendar.google.com', source: 'Website', category: 'web' },
        { label: 'Notion', value: 'https://www.notion.so', source: 'Website', category: 'web' },
        { label: 'Figma', value: 'https://www.figma.com', source: 'Website', category: 'web' },
        { label: 'Netflix', value: 'https://www.netflix.com', source: 'Website', category: 'web' },
        { label: 'Twitch', value: 'https://www.twitch.tv', source: 'Website', category: 'web' },
        { label: 'Reddit', value: 'https://www.reddit.com', source: 'Website', category: 'web' },
        { label: 'Google Drive', value: 'https://drive.google.com', source: 'Website', category: 'web' },
        { label: 'Discord Web', value: 'https://discord.com/app', source: 'Website', category: 'web' }
    ];

    const BUILTIN_SYSTEM = [
        { label: 'VS Code', value: 'code', source: 'Quick app', category: 'system' },
        { label: 'Chrome', value: 'chrome', source: 'Quick app', category: 'system' },
        { label: 'Microsoft Edge', value: 'msedge', source: 'Quick app', category: 'system' },
        { label: 'Discord', value: 'discord', source: 'Quick app', category: 'system' },
        { label: 'Steam', value: 'steam', source: 'Quick app', category: 'system' },
        { label: 'Slack', value: 'slack', source: 'Quick app', category: 'system' },
        { label: 'Telegram', value: 'telegram', source: 'Quick app', category: 'system' },
        { label: 'File Explorer', value: 'explorer', source: 'System', category: 'system' },
        { label: 'Terminal', value: 'wt', source: 'System', category: 'system' },
        { label: 'Settings', value: 'ms-settings:', source: 'System', category: 'system' },
        { label: 'Task Manager', value: 'taskmgr', source: 'System', category: 'system' },
        { label: 'Calculator', value: 'calc', source: 'System', category: 'system' },
        { label: 'Notepad', value: 'notepad', source: 'System', category: 'system' }
    ];

    let installedApps = [];
    let isWindowsHost = null;
    let hasScanned = false;
    let isScanning = false;
    let lastScanError = '';
    const listeners = new Set();

    function notifyLoaded() {
        listeners.forEach((fn) => {
            try { fn(); } catch { /* ignore */ }
        });
    }

    function normalizeKey(value) {
        return String(value || '').trim().toLowerCase();
    }

    function normalizeCustomInput(raw) {
        const trimmed = String(raw || '').trim();
        if (!trimmed) return null;
        if (/^https?:\/\//i.test(trimmed)) {
            return { label: cleanHostname(trimmed), value: trimmed, source: 'Website', category: 'web' };
        }
        if (/^shell:AppsFolder\\/i.test(trimmed)) {
            return { label: cleanAppsFolderLabel(trimmed), value: trimmed, source: 'PC App', category: 'installed' };
        }
        if (/^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+(\/.*)?$/.test(trimmed) && !/\.(exe|lnk)$/i.test(trimmed)) {
            const url = `https://${trimmed}`;
            return { label: cleanHostname(url), value: url, source: 'Website', category: 'web' };
        }
        if (/\.(exe|lnk)$/i.test(trimmed)) {
            return { label: cleanFileBasename(trimmed), value: trimmed, source: 'PC App', category: 'installed' };
        }
        return { label: trimmed, value: trimmed, source: 'Command', category: 'system' };
    }

    function cleanHostname(urlStr) {
        try {
            const u = new URL(urlStr);
            const host = u.hostname.replace(/^www\./i, '');
            const pretty = host.split('.')[0] || host;
            return pretty.charAt(0).toUpperCase() + pretty.slice(1);
        } catch {
            return urlStr;
        }
    }

    function cleanFileBasename(filePath) {
        const parts = String(filePath).split(/[\\/]/);
        const file = parts[parts.length - 1] || filePath;
        return file.replace(/\.(exe|lnk)$/i, '') || file;
    }

    function cleanAppsFolderLabel(uri) {
        const raw = String(uri).replace(/^shell:AppsFolder\\/i, '');
        const base = raw.split('!')[0] || raw;
        const segments = base.split(/[._\\]/).filter((s) => s && s.length > 2 && !/^[0-9a-f]{8,}$/i.test(s) && !/^microsoft$/i.test(s));
        return segments[0] || base;
    }

    function findCatalogMatch(rawValue) {
        const key = normalizeKey(rawValue);
        if (!key) return null;
        return (
            installedApps.find((a) => normalizeKey(a.value) === key) ||
            BUILTIN_WEBSITES.find((a) => normalizeKey(a.value) === key) ||
            BUILTIN_SYSTEM.find((a) => normalizeKey(a.value) === key) ||
            null
        );
    }

    function resolveDisplayMeta(rawValue) {
        const value = String(rawValue || '').trim();
        const match = findCatalogMatch(value);
        if (match) {
            return {
                label: match.label,
                subtitle: match.source || 'App',
                kind: match.category === 'web' ? 'web' : 'app',
                initial: (match.label.trim().charAt(0) || 'A').toUpperCase()
            };
        }
        if (/^https?:\/\//i.test(value)) {
            const label = cleanHostname(value);
            return {
                label,
                subtitle: value.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '').slice(0, 36),
                kind: 'web',
                initial: label.charAt(0).toUpperCase()
            };
        }
        if (/^shell:AppsFolder\\/i.test(value)) {
            const label = cleanAppsFolderLabel(value);
            return {
                label,
                subtitle: 'PC App',
                kind: 'app',
                initial: label.charAt(0).toUpperCase()
            };
        }
        if (/^[a-zA-Z]:\\/.test(value) || /\.(exe|lnk)$/i.test(value)) {
            const label = cleanFileBasename(value);
            return {
                label,
                subtitle: 'PC App',
                kind: 'app',
                initial: label.charAt(0).toUpperCase()
            };
        }
        return {
            label: value || 'Custom item',
            subtitle: /^ms-settings:/i.test(value) ? 'System' : 'Command',
            kind: 'system',
            initial: (value.charAt(0) || '?').toUpperCase()
        };
    }

    function createIconTile(meta) {
        const tile = document.createElement('span');
        tile.className = `picker-icon-tile kind-${meta.kind}`;
        if (meta.kind === 'web') {
            tile.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>';
        } else {
            tile.textContent = meta.initial || 'A';
        }
        return tile;
    }

    function fetchPcApps(socket, forceRefresh = false) {
        if (!socket || isScanning) return Promise.resolve();
        isScanning = true;
        lastScanError = '';
        return new Promise((resolve) => {
            let done = false;
            const finish = () => {
                if (done) return;
                done = true;
                isScanning = false;
                hasScanned = true;
                notifyLoaded();
                resolve();
            };
            const timer = setTimeout(() => {
                lastScanError = 'Scan timed out. Showing quick apps & websites.';
                finish();
            }, 15000);

            socket.emit('get_pc_apps', { refresh: Boolean(forceRefresh) }, (res) => {
                clearTimeout(timer);
                if (res && res.ok) {
                    installedApps = Array.isArray(res.apps) ? res.apps : [];
                    isWindowsHost = Boolean(res.isWindows);
                    lastScanError = res.error || '';
                } else {
                    lastScanError = (res && res.error) || 'Could not load PC apps.';
                }
                finish();
            });
        });
    }

    function createPickerController(config) {
        const {
            modal,
            titleEl,
            searchInput,
            tabsContainer,
            statusEl,
            rescanBtn,
            listContainer,
            summaryEl,
            doneBtn,
            closeBtn,
            getSocket
        } = config;

        let activeFilter = 'all';
        let selectedMap = new Map(); // normalizedValue -> originalValue
        let onApplyCallback = null;

        function buildAvailableItems() {
            const seen = new Set();
            const merged = [];
            const push = (item) => {
                const k = normalizeKey(item.value);
                if (!k || seen.has(k)) return;
                seen.add(k);
                merged.push(item);
            };
            installedApps.forEach(push);
            BUILTIN_WEBSITES.forEach(push);
            BUILTIN_SYSTEM.forEach(push);
            return merged;
        }

        function updateStatusText() {
            if (!statusEl) return;
            if (isScanning) {
                statusEl.textContent = 'Scanning apps installed on your PC…';
                return;
            }
            if (lastScanError) {
                statusEl.textContent = lastScanError;
                return;
            }
            if (isWindowsHost === true) {
                statusEl.textContent = installedApps.length > 0
                    ? `${installedApps.length} installed app${installedApps.length === 1 ? '' : 's'} found on your PC`
                    : 'No installed apps detected yet — tap Rescan or add a website below.';
                return;
            }
            if (isWindowsHost === false) {
                statusEl.textContent = 'Preview mode — on your Windows PC this lists every installed app automatically.';
                return;
            }
            statusEl.textContent = 'Loading PC apps…';
        }

        function updateSelectionSummary() {
            const count = selectedMap.size;
            if (summaryEl) {
                summaryEl.textContent = count === 0
                    ? 'Tap apps to add them'
                    : `${count} item${count === 1 ? '' : 's'} selected`;
            }
            if (doneBtn) {
                doneBtn.textContent = count === 0 ? 'Done' : `Save ${count} item${count === 1 ? '' : 's'}`;
            }
        }

        function updateTabs() {
            if (!tabsContainer) return;
            tabsContainer.querySelectorAll('.picker-tab').forEach((btn) => {
                const active = btn.dataset.filter === activeFilter;
                btn.classList.toggle('active', active);
                btn.setAttribute('aria-selected', String(active));
            });
        }

        function toggleSelection(itemValue) {
            const key = normalizeKey(itemValue);
            if (!key) return;
            if (selectedMap.has(key)) {
                selectedMap.delete(key);
            } else {
                selectedMap.set(key, String(itemValue).trim());
            }
            updateSelectionSummary();
            renderList();
        }

        function renderRow(item) {
            const key = normalizeKey(item.value);
            const isSelected = selectedMap.has(key);
            const row = document.createElement('button');
            row.type = 'button';
            row.className = `picker-row${isSelected ? ' selected' : ''}`;
            row.setAttribute('aria-pressed', String(isSelected));

            const meta = {
                label: item.label,
                subtitle: item.source || 'App',
                kind: item.category === 'web' ? 'web' : (item.category === 'system' ? 'system' : 'app'),
                initial: (item.label.trim().charAt(0) || 'A').toUpperCase()
            };

            const info = document.createElement('span');
            info.className = 'picker-row-info';
            const name = document.createElement('span');
            name.className = 'picker-row-name';
            name.textContent = item.label;
            const sub = document.createElement('span');
            sub.className = 'picker-row-sub';
            sub.textContent = item.source || 'PC App';
            info.appendChild(name);
            info.appendChild(sub);

            const check = document.createElement('span');
            check.className = 'picker-check';
            check.setAttribute('aria-hidden', 'true');
            check.innerHTML = isSelected
                ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>'
                : '';

            row.appendChild(createIconTile(meta));
            row.appendChild(info);
            row.appendChild(check);
            row.addEventListener('click', () => toggleSelection(item.value));
            return row;
        }

        function renderList() {
            if (!listContainer) return;
            listContainer.innerHTML = '';
            updateStatusText();
            updateTabs();
            updateSelectionSummary();

            const qRaw = String(searchInput?.value || '').trim();
            const q = qRaw.toLowerCase();
            const allItems = buildAvailableItems();

            // Custom URL or app entry right from search bar
            if (qRaw.length >= 2) {
                const exactExists = allItems.some(
                    (a) => normalizeKey(a.label) === q || normalizeKey(a.value) === q
                );
                const parsed = normalizeCustomInput(qRaw);
                const looksCustom = parsed && (
                    /^https?:\/\//i.test(parsed.value) ||
                    /\.(exe|lnk)$/i.test(qRaw) ||
                    qRaw.includes('.') ||
                    qRaw.includes('\\')
                );
                if (looksCustom && !exactExists) {
                    const addCustomBtn = document.createElement('button');
                    addCustomBtn.type = 'button';
                    addCustomBtn.className = 'picker-row picker-row-custom';
                    const meta = resolveDisplayMeta(parsed.value);
                    const info = document.createElement('span');
                    info.className = 'picker-row-info';
                    const name = document.createElement('span');
                    name.className = 'picker-row-name';
                    name.textContent = `Add "${parsed.label}"`;
                    const sub = document.createElement('span');
                    sub.className = 'picker-row-sub';
                    sub.textContent = parsed.value;
                    info.appendChild(name);
                    info.appendChild(sub);
                    const plus = document.createElement('span');
                    plus.className = 'picker-check custom-plus';
                    plus.textContent = '+';
                    addCustomBtn.appendChild(createIconTile(meta));
                    addCustomBtn.appendChild(info);
                    addCustomBtn.appendChild(plus);
                    addCustomBtn.addEventListener('click', () => {
                        toggleSelection(parsed.value);
                        if (searchInput) searchInput.value = '';
                        renderList();
                    });
                    listContainer.appendChild(addCustomBtn);
                }
            }

            if (isScanning && allItems.length === 0) {
                const loading = document.createElement('p');
                loading.className = 'empty-state';
                loading.textContent = 'Scanning installed apps on your PC…';
                listContainer.appendChild(loading);
                return;
            }

            let filtered = allItems.filter((item) => {
                if (activeFilter === 'installed' && item.category !== 'installed') return false;
                if (activeFilter === 'web' && item.category !== 'web') return false;
                if (activeFilter === 'system' && item.category !== 'system') return false;
                if (!q) return true;
                return (
                    item.label.toLowerCase().includes(q) ||
                    item.value.toLowerCase().includes(q) ||
                    (item.source || '').toLowerCase().includes(q)
                );
            });

            // Float currently selected items to the top when no search filter is active
            if (!q) {
                filtered = filtered.sort((a, b) => {
                    const aSel = selectedMap.has(normalizeKey(a.value)) ? 0 : 1;
                    const bSel = selectedMap.has(normalizeKey(b.value)) ? 0 : 1;
                    if (aSel !== bSel) return aSel - bSel;
                    return a.label.localeCompare(b.label, undefined, { sensitivity: 'base' });
                });
            }

            if (filtered.length === 0) {
                const empty = document.createElement('p');
                empty.className = 'empty-state';
                if (activeFilter === 'installed' && isWindowsHost === false) {
                    empty.textContent = 'No Windows PC apps in preview mode. Switch to Websites or System, or type any URL above.';
                } else {
                    empty.textContent = 'No matches. Type any website (like netflix.com) or app path above to add it.';
                }
                listContainer.appendChild(empty);
                return;
            }

            const frag = document.createDocumentFragment();
            filtered.forEach((item) => frag.appendChild(renderRow(item)));
            listContainer.appendChild(frag);
        }

        if (tabsContainer) {
            tabsContainer.querySelectorAll('.picker-tab').forEach((btn) => {
                btn.addEventListener('click', () => {
                    activeFilter = btn.dataset.filter || 'all';
                    renderList();
                });
            });
        }

        if (searchInput) {
            searchInput.addEventListener('input', () => renderList());
        }

        if (rescanBtn) {
            rescanBtn.addEventListener('click', async () => {
                const sock = typeof getSocket === 'function' ? getSocket() : null;
                if (!sock) return;
                rescanBtn.disabled = true;
                rescanBtn.textContent = 'Scanning…';
                await fetchPcApps(sock, true);
                rescanBtn.disabled = false;
                rescanBtn.textContent = 'Rescan';
                renderList();
            });
        }

        if (closeBtn) {
            closeBtn.addEventListener('click', () => modal.classList.add('hidden'));
        }

        if (doneBtn) {
            doneBtn.addEventListener('click', () => {
                if (typeof onApplyCallback === 'function') {
                    onApplyCallback(Array.from(selectedMap.values()));
                }
                modal.classList.add('hidden');
            });
        }

        listeners.add(() => {
            if (!modal.classList.contains('hidden')) renderList();
        });

        return {
            open({ workspaceName, currentItems, onApply }) {
                selectedMap = new Map();
                (currentItems || []).forEach((raw) => {
                    const val = String(raw || '').trim();
                    if (val) selectedMap.set(normalizeKey(val), val);
                });
                onApplyCallback = onApply;
                if (titleEl) {
                    titleEl.textContent = workspaceName
                        ? `Choose apps for ${workspaceName}`
                        : 'Choose apps from PC';
                }
                if (searchInput) searchInput.value = '';
                activeFilter = installedApps.length > 0 ? 'installed' : 'all';
                modal.classList.remove('hidden');
                renderList();

                const sock = typeof getSocket === 'function' ? getSocket() : null;
                if (sock && (!hasScanned || isWindowsHost === null)) {
                    fetchPcApps(sock, false).then(() => {
                        if (activeFilter === 'all' && installedApps.length > 0 && !searchInput?.value) {
                            activeFilter = 'installed';
                        }
                        renderList();
                    });
                }
            },
            preload(socket) {
                if (socket && !hasScanned && !isScanning) {
                    fetchPcApps(socket, false);
                }
            }
        };
    }

    window.RelayAppPicker = {
        createPickerController,
        resolveDisplayMeta,
        createIconTile,
        normalizeCustomInput,
        fetchPcApps,
        onCatalogUpdate(fn) {
            listeners.add(fn);
        }
    };
})();
