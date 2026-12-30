# Relay — Android App (`v2.4.0`)

Open the `android-app` folder in **Android Studio** to build and install the native Android app (`.apk`).

## Features
- **Privacy Lock & Fingerprint Unlock PC:** Full-screen black privacy overlay on your Windows PC that unlocks immediately using your Android phone's **fingerprint, face unlock, or phone PIN** (`androidx.biometric:biometric:1.1.0`). Emergency local exit on Windows: `Ctrl + Alt + Shift + U`.
- **Live Volume & Mute:** Real Windows CoreAudio master volume slider, step buttons, and mute toggle.
- **Remote Trackpad & Keyboard:** Low-lag multi-touch trackpad (drag to move, tap left-click, 2-finger tap right-click, 2-finger swipe scroll), full-screen mode, remote text typing, and quick keys (`Space`, `Enter`, `Bksp`, `Tab`, `Esc`, arrows).
- **Real PC App Picker:** Scans installed Windows Start Menu, Microsoft Store, and Desktop apps with a searchable multi-select sheet.
- **Built-in QR Scanner:** Accessible on Setup, Pairing, Dashboard footer, and Offline screens.
- **Modern Obsidian UI & Adaptive Icon** (including Android 13+ themed monochrome icon).
- **Deep-link support:** `relay://pair`, legacy `pccc://pair`, port `3000` LAN links, and Cloudflare/Tailscale/ngrok HTTPS links.

## Release & Export Checklist (GitHub + Windows + Android Studio)
1. Push / sync the repo to GitHub (runtime files like `config.json`, `paired_devices.json`, `node_modules/`, and Android build caches stay gitignored).
2. On your Windows PC, pull the latest changes and run **`start-server.bat`**.
3. Open **`android-app/`** in **Android Studio** → wait for **Gradle Sync** (downloads `androidx.biometric:1.1.0`).
4. Connect your phone and click **Run ▶** to install **Relay `v2.4.0`**.
5. Pair once using **Scan QR code** (point at `http://localhost:3000/admin`), then test **Privacy Lock → Unlock PC (Fingerprint)**, **Volume**, and **Trackpad & Keys**.
