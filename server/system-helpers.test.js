const test = require('node:test');
const assert = require('node:assert/strict');
const {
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
    formatSystemVitalsParts
} = require('./system-helpers');

test('clampPercentage clamps and rounds bounds', () => {
    assert.equal(clampPercentage(-10), 0);
    assert.equal(clampPercentage(142.6), 100);
    assert.equal(clampPercentage(48.4), 48);
    assert.equal(clampPercentage('not-a-number', 50), 50);
});

test('normalizeSleepTimerRequest enforces durations and RBAC permissions', () => {
    const memberPerms = { canLockSleep: true, canShutdown: false };
    const guestPerms = { canLockSleep: false, canShutdown: false };
    const ownerPerms = { canLockSleep: true, canShutdown: true };

    assert.deepEqual(
        normalizeSleepTimerRequest({ minutes: 0, action: 'sleep' }, guestPerms),
        { ok: true, cancel: true, minutes: 0, action: null }
    );

    const memberSleep = normalizeSleepTimerRequest({ minutes: 30, action: 'sleep' }, memberPerms);
    assert.equal(memberSleep.ok, true);
    assert.equal(memberSleep.minutes, 30);
    assert.equal(memberSleep.action, 'sleep');

    const memberDisplayOff = normalizeSleepTimerRequest({ minutes: 20, action: 'display_off' }, memberPerms);
    assert.equal(memberDisplayOff.ok, true);
    assert.equal(memberDisplayOff.action, 'display_off');

    const memberShutdown = normalizeSleepTimerRequest({ minutes: 15, action: 'shutdown' }, memberPerms);
    assert.equal(memberShutdown.ok, false);
    assert.equal(memberShutdown.denied, true);

    const ownerShutdown = normalizeSleepTimerRequest({ minutes: 45, action: 'shut_down' }, ownerPerms);
    assert.equal(ownerShutdown.ok, true);
    assert.equal(ownerShutdown.action, 'shutdown');

    const overMax = normalizeSleepTimerRequest({ minutes: 600, action: 'sleep' }, ownerPerms);
    assert.equal(overMax.ok, false);

    const memberRestart = normalizeSleepTimerRequest({ minutes: 15, action: 'restart' }, memberPerms);
    assert.equal(memberRestart.ok, false);
    assert.equal(memberRestart.denied, true);

    const ownerRestart = normalizeSleepTimerRequest({ minutes: 25, action: 'restart' }, ownerPerms);
    assert.equal(ownerRestart.ok, true);
    assert.equal(ownerRestart.action, 'restart');

    const memberLock = normalizeSleepTimerRequest({ minutes: 10, action: 'lock' }, memberPerms);
    assert.equal(memberLock.ok, true);
    assert.equal(memberLock.action, 'lock');

    const guestLock = normalizeSleepTimerRequest({ minutes: 10, action: 'privacy_lock' }, guestPerms);
    assert.equal(guestLock.ok, false);
    assert.equal(guestLock.denied, true);
});

test('buildSleepTimerPayload calculates remaining seconds and clears expired timers', () => {
    const now = 1_700_000_000_000;
    const active = buildSleepTimerPayload({
        endsAtMs: now + 95_000,
        action: 'privacy_lock',
        setBy: 'Phone'
    }, now);
    assert.equal(active.active, true);
    assert.equal(active.action, 'privacy_lock');
    assert.equal(active.setBy, 'Phone');
    assert.equal(active.remainingSeconds, 95);

    const expired = buildSleepTimerPayload({
        endsAtMs: now - 1000,
        action: 'sleep',
        setBy: 'Phone'
    }, now);
    assert.equal(expired.active, false);
    assert.equal(expired.remainingSeconds, 0);
});

test('media actions, shortcuts, URL validation, launch targets, tap coordinates, and protected processes validate strictly', () => {
    assert.equal(sanitizeMediaAction('PLAY_PAUSE'), 'play_pause');
    assert.equal(sanitizeMediaAction('next'), 'next');
    assert.equal(sanitizeMediaAction('rm -rf'), null);

    assert.equal(sanitizeShortcutName('desktop'), 'desktop');
    assert.equal(sanitizeShortcutName('AltTab'), 'alttab');
    assert.equal(sanitizeShortcutName('powershell'), null);

    assert.equal(normalizeSafeHttpUrl('youtube.com/watch?v=1&t=42s'), 'https://youtube.com/watch?v=1&t=42s');
    assert.equal(normalizeSafeHttpUrl('http://localhost:8080/test'), 'http://localhost:8080/test');
    assert.equal(normalizeSafeHttpUrl('javascript:alert(1)'), null);
    assert.equal(normalizeSafeHttpUrl('https://example.com/"bad'), null);
    assert.equal(normalizeSafeHttpUrl('not a url'), null);

    assert.equal(isSafeLaunchTarget('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12s'), true);
    assert.equal(isSafeLaunchTarget('shell:AppsFolder\\Microsoft.WindowsTerminal_8wekyb3d8bbwe!App'), true);
    assert.equal(isSafeLaunchTarget('notepad&calc.exe'), false);
    assert.equal(isSafeLaunchTarget('%COMSPEC%'), false);
    assert.equal(isSafeLaunchTarget('file:///C:/Windows/System32/calc.exe'), false);

    assert.deepEqual(
        computeScreenTapCoords(0.5, 0.5, 1920, 1080, 0, 0),
        { x: 960, y: 540, nx: 0.5, ny: 0.5 }
    );
    assert.deepEqual(
        computeScreenTapCoords(-0.2, 1.5, 1000, 500, 100, 50),
        { x: 100, y: 549, nx: 0, ny: 1 }
    );
    assert.equal(computeScreenTapCoords('bad', 0.5, 1920, 1080), null);

    assert.equal(isProtectedProcessName('explorer'), true);
    assert.equal(isProtectedProcessName('SVCHOST'), true);
    assert.equal(isProtectedProcessName('chrome'), false);

    assert.equal(isValidAppPid(4), false);
    assert.equal(isValidAppPid(0), false);
    assert.equal(isValidAppPid(1234), true);
});

test('local admin access checks and lastSeen write throttling enforce boundaries', () => {
    assert.equal(isLoopbackIp('127.0.0.1'), true);
    assert.equal(isLoopbackIp('::ffff:127.0.0.1'), true);
    assert.equal(isLoopbackIp('::1'), true);
    assert.equal(isLoopbackIp('192.168.1.40'), false);

    assert.equal(isLocalAdminRequest({ remoteAddress: '::ffff:127.0.0.1', forwardedFor: '' }), true);
    assert.equal(isLocalAdminRequest({ remoteAddress: '127.0.0.1', forwardedFor: '203.0.113.5' }), false);
    assert.equal(isLocalAdminRequest({ remoteAddress: '192.168.1.25', forwardedFor: '' }), false);

    assert.equal(shouldPersistLastSeen(0, 100000, 30000), true);
    assert.equal(shouldPersistLastSeen(90000, 100000, 30000), false);
    assert.equal(shouldPersistLastSeen(70000, 100000, 30000), true);
});

test('countdown and system vitals formatting stay readable', () => {
    assert.equal(formatCountdown(95), '1:35');
    assert.equal(formatCountdown(3661), '1:01:01');

    const parts = formatSystemVitalsParts({
        ok: true,
        cpuPct: 14,
        ramUsedGb: 8.2,
        ramTotalGb: 16,
        diskFreeGb: 120.5,
        batteryPct: 88,
        batteryCharging: true,
        uptimeSeconds: 5400
    });
    assert.deepEqual(parts, [
        'CPU 14%',
        'RAM 8.2/16 GB',
        'C: 120.5 GB free',
        'Bat 88% +',
        'Up 1h 30m'
    ]);
});
