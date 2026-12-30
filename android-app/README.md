# Relay — Android App

Open the `android-app` folder in **Android Studio** to build and install the native Android app (`.apk`).

## Features
- **Modern obsidian UI & adaptive icon** (including Android 13+ themed monochrome icon)
- Built-in **Scan QR code** button (works offline via camera — connects and pairs in one scan)
- Deep-link support (`relay://pair`, legacy `pccc://pair`, port `3000` LAN links, and Cloudflare/Tailscale/ngrok HTTPS links)
- First-launch **PC Address Setup** with live `/api/health` verification
- Works over local LAN HTTP (`http://192.168.x.x:3000`) via `network_security_config.xml`
- Persistent device pairing token (`domStorageEnabled`) and native haptic feedback via `window.AndroidApp`
- **Wake PC (Wake-on-LAN):** Acquires a Wi-Fi `MulticastLock`, binds UDP sockets directly to Wi-Fi, sends a 5-round magic packet burst on ports `9` & `7` to broadcast and last known IP, and polls automatically until your PC wakes up

## How to Build in Android Studio
1. Open **Android Studio** → **Open** → select the `android-app/` folder.
2. Wait for Gradle Sync to complete.
3. Connect your Android phone (USB Debugging enabled) or start an emulator.
4. Click **Run ▶** to install the updated app (`v2.3.0`).
5. On first launch, tap **Scan QR code** and point at the QR code on `http://localhost:3000/admin` (or enter your PC address manually).
