# PC Command Center — Android Companion App

Open the `android-app` folder in **Android Studio** to build and install the native Android app (`.apk`).

## Features
- Built-in **Scan QR Code** button (works offline via camera — connects and pairs in one scan!)
- Deep-link support (`pccc://pair`, port `3000` LAN links, and Cloudflare/Tailscale/ngrok HTTPS links) so Android can open QR links directly in the app
- Dark `#050507` UI matching the PC Command Center glassmorphism design
- First-launch **PC Address Setup** with live `/api/health` verification (saves automatically)
- Works over local LAN HTTP (`http://192.168.x.x:3000`) via `network_security_config.xml`
- Persistent device pairing token (`domStorageEnabled`)
- Native haptic feedback on power & workspace actions via `window.AndroidApp`
- **Switch PC** option built into the mobile UI for multi-PC setups
- **Wake PC (Wake-on-LAN):** Sends real UDP magic packets over Wi-Fi to wake your sleeping PC — works even from the offline **Cannot Reach PC** screen and auto-reconnects when your PC wakes up
- Back button closes modals before exiting the app
- Clean dark retry screen when your PC is asleep or unreachable (with **Wake PC** and **Scan New QR Code** buttons)

## How to Build in Android Studio
1. Open **Android Studio** → **Open** → select the `android-app/` folder.
2. Wait for Gradle Sync to complete.
3. Connect your Android phone (USB Debugging enabled) or start an emulator.
4. Click **Run ▶** to install directly, or go to **Build → Build Bundle(s) / APK(s) → Build APK(s)** to export an installable `.apk`.
5. On first launch, tap **Scan QR Code** and point at the QR code on `http://localhost:3000/admin` (or type your PC address manually).
