# Daily Utils

**A free, open-source Android toolkit for the small media tasks everyone does every day.**

No ads. No accounts. No tracking. Your files never leave your phone.

---

## Features

| | Tool | What it does |
|---|---|---|
| 🎬 | **Video Downloader** | Save videos or audio from a link, in the quality you choose |
| 🎵 | **Extract Audio** | Pull the music or sound out of any video (MP3, M4A, WAV) |
| ✂️ | **Audio Cutter** | Trim songs and ringtones with a waveform, preview, and fade in/out |
| 🗜️ | **Image Compressor** | Shrink photos by quality or to a target size (e.g. under 100 KB) |
| 🔁 | **Image Converter** | Convert between JPG, PNG and WEBP, one or many at once |
| 📐 | **Aspect Ratio** | Fit photos to 1:1, 4:5, 9:16, 16:9 or any pixel size, without cropping |
| 📄 | **Images to PDF** | Turn photos into a clean PDF, with page size and margins |
| 📉 | **PDF Compressor** | Make PDFs smaller for email, forms and uploads |
| 🔳 | **QR Generator** | Create QR codes for links, text, Wi-Fi and phone numbers |
| 💬 | **Status Saver** | Save WhatsApp statuses you have already viewed |

## Privacy first

- **Everything runs on your device.** Downloading, converting, compressing and cutting all happen on your phone. Your files are never uploaded to any server.
- **No ads, no analytics, no tracking.** The app doesn't collect or send any personal data.
- **No sign-up.** Open the app and use it.
- **Open source.** Every line of code is here for anyone to read and check.

### Permissions, and why they're needed

| Permission | Used for |
|---|---|
| Internet | Video Downloader, and keeping the download engine up to date |
| Photos and media | Saving your results to the gallery and picking files |
| All files access *(optional)* | Status Saver only, to read WhatsApp's status folder. You can skip it if you don't use that tool. |

## Install

Download the latest APK from the [Releases](../../releases) page and open it on your Android phone. If Android asks, allow "Install unknown apps".

Requires Android 7.0 or newer.

## Build from source

**Requirements:** Node.js (LTS), JDK 17, Android SDK, and an Android phone or emulator.

```bash
git clone https://github.com/Subhodip1307/daily-utils.git
cd daily-utils
npm install

# Run a development build on a connected device or emulator
npx expo run:android

# Build a release APK
cd android && ./gradlew assembleRelease
```

The APK is saved to `android/app/build/outputs/apk/release/`.

## Built with

- [Expo](https://expo.dev) and React Native (TypeScript)
- [youtubedl-android](https://github.com/yausername/youtubedl-android) (yt-dlp and FFmpeg on device)
- [PdfBox-Android](https://github.com/TomRoush/PdfBox-Android)
- [React Native Skia](https://shopify.github.io/react-native-skia/)

## Responsible use

Only download or save content you have the right to use. Respect copyright and the terms of the sites you download from, and ask people before saving their WhatsApp statuses.