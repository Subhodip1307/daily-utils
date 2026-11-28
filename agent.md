# AGENTS.md: Daily Utils

A guide for any coding agent working on this project. Read it fully before making changes.

---

## 1. What this app is

**Daily Utils** is an Android app (React Native + Expo) that collects everyday media tools in one place: download videos, extract or cut audio, compress, convert or reshape images, make PDFs and QR codes.

- **App name:** Daily Utils
- **Android package:** `in.divergentcs.detailsutils`
- **URL scheme:** `dailyutils`
- **Project folder:** `daily-utils`
- **Target platform:** Android only (iOS is not supported; the native module is Android-only)
- **Everything runs on the device.** There is no backend server. Heavy work (yt-dlp, ffmpeg) runs locally through a custom native module.

---

## 2. Tech stack

| Area | Choice |
|---|---|
| Framework | Expo (latest SDK) + React Native, TypeScript |
| Navigation | `expo-router` (file-based), typed routes enabled |
| React Compiler | enabled (`experiments.reactCompiler: true`) |
| Icons | `@expo/vector-icons` (Ionicons only) |
| Safe areas | `react-native-safe-area-context` |
| Keyboard | `react-native-keyboard-controller` (`KeyboardProvider` + `KeyboardAwareScrollView`) |
| Files | `expo-file-system/legacy` (**always the legacy import**: download progress, SAF, base64) |
| Gallery saving | `expo-media-library` (through `src/utils/media.ts` only) |
| Picking | `expo-image-picker` (images/videos), `expo-document-picker` (audio) |
| Images | `expo-image-manipulator` (new API: `ImageManipulator.manipulate(uri)...renderAsync()`), `@shopify/react-native-skia` (aspect ratio canvas) |
| PDF | `expo-print` (HTML → PDF) |
| Audio playback | `expo-audio` (`useAudioPlayer`, `useAudioPlayerStatus`) |
| Sharing | `expo-sharing` |
| Clipboard | `expo-clipboard` |
| QR | `react-native-qrcode-svg` + `react-native-svg` |
| Video/audio engine | **youtubedl-android 0.18.1** (bundles yt-dlp, Python, ffmpeg), wrapped by a local Expo module `YtDlp` |
| Build config | `expo-build-properties`, `expo-dev-client` |

**The app does NOT run in Expo Go.** It uses a development build (custom native code).

---

## 3. Developer environment

- **OS:** Kali Linux, shell is **zsh** (`~/.zshrc`)
- **Emulator:** Genymotion (x86_64 image). ADB is set to use the Android SDK's adb.
- **JDK 17** and **Android SDK** at `~/Android/Sdk`. Required in `~/.zshrc`:
  ```bash
  export JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64   # or Android Studio's jbr folder
  export ANDROID_HOME=$HOME/Android/Sdk
  export PATH=$PATH:$ANDROID_HOME/platform-tools
  ```
- **Editor:** VS Code

### Commands

| Task | Command |
|---|---|
| Daily development (JS changes only) | `npx expo start` → open the installed **Daily Utils** app on the emulator |
| After changing native code, `app.json`, or installing a package with native code | `npx expo run:android` |
| Regenerate the `android/` folder from `app.json` | `npx expo prebuild --clean --platform android` |
| Release APK (real phones) | `cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a && cd ..` |
| APK output | `android/app/build/outputs/apk/release/app-release.apk` |
| Install on connected phone | `adb install -r android/app/build/outputs/apk/release/app-release.apk` |
| Crash logs | `adb logcat -c` → reproduce → `adb logcat -d -s AndroidRuntime:E ReactNativeJS:* ReactNative:* \| tail -60` |
| Native module logs | `adb logcat -s YtDlp:E AndroidRuntime:E` |

- Always install packages with `npx expo install <pkg>` (never plain `npm install`) so versions match the SDK.
- `prebuild --clean` **deletes `android/local.properties`**. If Gradle says "SDK location not found", run `echo "sdk.dir=$HOME/Android/Sdk" > android/local.properties` (or make sure `ANDROID_HOME` is exported).
- The release APK is currently signed with the **debug key**. Proper signing for Play Store has not been set up yet.

---

## 4. Project structure

```
daily-utils/
├── app.json                          # Expo config (see section 9)
├── modules/
│   └── yt-dlp/                       # LOCAL EXPO NATIVE MODULE (Kotlin) - see section 7
│       ├── expo-module.config.json
│       └── android/
│           ├── build.gradle          # youtubedl-android dependencies added at the end
│           └── src/main/java/expo/modules/ytdlp/YtDlpModule.kt
└── src/
    ├── app/                          # expo-router routes
    │   ├── _layout.tsx               # KeyboardProvider > FeedbackProvider > Stack; calls warmUpDownloader()
    │   ├── index.tsx                 # Home: search, featured banner, tool grid by category
    │   └── tool/
    │       ├── [id].tsx              # Generic placeholder page for tools not built yet ("Coming soon")
    │       ├── video-downloader.tsx
    │       ├── extract-audio.tsx
    │       ├── audio-cutter.tsx
    │       ├── image-compressor.tsx
    │       ├── image-converter.tsx
    │       ├── aspect-ratio.tsx
    │       ├── images-to-pdf.tsx
    │       └── qr-generator.tsx
    ├── components/
    │   ├── ToolHeader.tsx            # Back button + centered title
    │   ├── PrimaryButton.tsx         # solid/outline, icon, loading, disabled
    │   ├── Feedback.tsx              # FeedbackProvider + useFeedback(): showToast, showDialog, confirm
    │   ├── FileNameInput.tsx         # Rename output file, fixed extension badge, Reset
    │   ├── ChipGroup.tsx             # Labeled chip selector (generic over string keys)
    │   ├── IconButton.tsx            # Small round icon button
    │   └── KeyboardScroll.tsx        # KeyboardAwareScrollView with app defaults
    ├── constants/
    │   ├── theme.ts                  # colors, radius, shadow
    │   ├── tools.ts                  # TOOLS list + CATEGORIES (drives the home screen)
    │   └── config.ts                 # API_BASE (leftover from old server approach, unused)
    ├── services/                     # All logic. Screens only call these.
    │   ├── videoDownloader.ts        # YtDlp native wrapper + fetchVideoInfo/downloadMedia; exports YtDlp, ensureReady, cleanError
    │   ├── ffmpeg.ts                 # runFfmpeg(args, {onTime, signal}), getWaveform(uri), uriToPath(uri)
    │   ├── audioExtractor.ts         # extractAudio() via yt-dlp --enable-file-urls -x
    │   ├── audioCutter.ts            # cutAudio() via ffmpeg (trim, fades, mp3/m4a/wav)
    │   ├── imageCompressor.ts        # quality mode + target-size (binary search on quality, then downscale)
    │   ├── imageConverter.ts         # JPG/PNG/WEBP via expo-image-manipulator
    │   ├── aspectRatio.ts            # Skia canvas: blur or solid background, no cropping
    │   ├── imagesToPdf.ts            # expo-print HTML → PDF, SAF folder save
    │   └── qr.ts                     # buildQrValue() (link/text/wifi/phone) + qrToPngFile()
    └── utils/
        ├── format.ts                 # formatBytes, formatDuration, sanitizeFileName, stripExtension
        └── media.ts                  # saveToGallery(uri), handles old + new expo-media-library APIs
```

**Imports are relative** (`../../components/...`). Do not use the `@/` alias.

---

## 5. Routing rules

- The home screen (`src/app/index.tsx`) lists tools from `src/constants/tools.ts` and navigates with:
  ```ts
  router.push({ pathname: '/tool/[id]', params: { id } })
  ```
- **A static file `src/app/tool/<id>.tsx` takes priority over `[id].tsx`.** To build a new tool, create `src/app/tool/<tool-id>.tsx` where `<tool-id>` matches the `id` in `tools.ts`. No other routing change is needed.
- Tools without their own file fall back to `[id].tsx`, which shows a design-only page with a "Coming soon" dialog.

---

## 6. Tool status

| id (in tools.ts) | Title | Status | How it works |
|---|---|---|---|
| `video-downloader` | Video Downloader | ✅ Done | yt-dlp on device: `getInfo` → list qualities (video heights + MP3 320/128) → `download` with progress → save to gallery. Direct file links also work. |
| `extract-audio` | Extract Audio | ✅ Done | Pick video → yt-dlp with `--enable-file-urls -x --audio-format` → rename → save/share |
| `audio-cutter` | Audio Cutter | ✅ Done | Real waveform (ffmpeg PCM peaks), draggable handles, ±0.1s nudges, "set to playhead", preview selection/first 3s/last 3s, fades, MP3/M4A/WAV, plays result |
| `image-compressor` | Image Compressor | ✅ Done | Quality presets or target size (KB/MB), max resolution, JPG/WEBP, batch |
| `image-converter` | Image Converter | ✅ Done | Batch JPG/PNG/WEBP, quality, transparency warning, before/after sizes |
| `aspect-ratio` | Aspect Ratio | ✅ Done | Presets (1:1, 4:5, 9:16, 16:9, 3:2, 4:3, 2:3) or custom px, blur/solid background, no cropping, live preview |
| `images-to-pdf` | Images to PDF | ✅ Done | Multi-pick, reorder/remove, A4/Letter, orientation, margin, fit/fill, images resized to 1600px, save via folder picker (SAF) |
| `qr-generator` | QR Generator | ✅ Done | Live preview, Link/Text/Wi-Fi/Phone, colors, save PNG/share |
| `video-compressor` | Video Compressor | ⏳ Not built | Planned: `runFfmpeg` (H.264, CRF, scale, optional `-an`) |
| `video-to-gif` | Video to GIF | ⏳ Not built | Planned: `runFfmpeg` with palettegen/paletteuse |
| `audio-converter` | Audio Converter | ⏳ Not built | Planned: `runFfmpeg` (reuse audioCutter codec args) |
| `text-scanner` | Text Scanner (OCR) | ⏳ Not built | Needs an OCR library (e.g. ML Kit), not decided yet |

Image cropping is intentionally **not** a feature; phones have it built in.

---

## 7. Native module `YtDlp` (modules/yt-dlp)

A local Expo module (Kotlin) wrapping **youtubedl-android 0.18.1** (`io.github.junkfood02.youtubedl-android:library` + `:ffmpeg`).

JS name: `requireOptionalNativeModule('YtDlp')`. It returns `null` in Expo Go, and code must handle that.

### Functions
| Function | Purpose |
|---|---|
| `init()` | Unpacks Python + yt-dlp + ffmpeg (first run takes a few seconds) |
| `update()` | Updates yt-dlp to latest stable (keeps YouTube working) |
| `getInfo(url)` | Returns yt-dlp `--dump-single-json` output (string) |
| `download(url, args[], processId)` | Runs yt-dlp into `cacheDir/ytdlp/<processId>/`, returns the largest output file path. Emits `onProgress` `{id, progress 0-100, eta}` |
| `cancel(processId)` | Kills a yt-dlp process |
| `ffmpeg(args[], processId)` | Runs the bundled ffmpeg directly (`-hide_banner -nostdin -y` added). Emits `onFfmpegProgress` `{id, time}` (seconds parsed from `time=`) |
| `cancelFfmpeg(processId)` | Kills an ffmpeg process |
| `waveform(path, buckets)` | Decodes to mono 2 kHz PCM and returns `buckets` peak values (0..1) |

### Rules
- All work runs on background threads (`kotlin.concurrent.thread`) and resolves a `Promise`. **Always `catch (e: Throwable)`**, not `Exception`, so failures never crash the app. Errors go through `describe(e)` (full cause chain) and are also logged with `Log.e("YtDlp", ...)`.
- ffmpeg is `nativeLibraryDir/libffmpeg.so`, and `LD_LIBRARY_PATH` must include every `noBackupFilesDir/youtubedl-android/packages/*/usr/lib`.
- ffmpeg needs **file system paths**, not `file://` URIs. Use `uriToPath()` from `services/ffmpeg.ts`.
- JS init: `ensureReady()` (in `videoDownloader.ts`) runs `init()` then `update()` once per session; `warmUpDownloader()` starts it at app launch from `_layout.tsx`.
- **Any change to Kotlin or `modules/yt-dlp/android/build.gradle` requires `npx expo run:android`.**
- For new audio/video tools, use `runFfmpeg()` from `services/ffmpeg.ts`. Don't add new native libraries for media processing.

---

## 8. Conventions for building a tool

### Structure
- **One screen file per tool** in `src/app/tool/<id>.tsx`, and **logic in `src/services/<name>.ts`**. Screens call services; services never import UI.
- Keep code **simple and minimal**. No over-engineering, no extra abstraction layers or state libraries. Plain `useState`/`useRef`.
- Reuse shared components; don't duplicate them per screen.

### Standard screen layout
```
<SafeAreaView edges={['top','bottom']} style={{flex:1, backgroundColor: colors.background}}>
  <ToolHeader title="..." />
  <KeyboardScroll contentContainerStyle={{ padding: 20, paddingBottom: 32 }}>
     dropzone (dashed border, icon circle, "Browse" pill)  → when nothing picked
     item card / list (thumb, name, meta, Change/remove)
     section labels (uppercase, muted, letterSpacing 0.8)
     options card (ChipGroup rows with dividers) / format cards
     FileNameInput ("Save as")
     result card (big icon, title, name, badges, "Adjust • Start over" links)  → when done
  </KeyboardScroll>
  footer (white, top border): main PrimaryButton | progress bar + Cancel | Share (outline) + Save (solid)
</SafeAreaView>
```

### State pattern
- `status: 'idle' | 'working' | 'done'`, plus `progress` (0..1), `result`, `busy: 'save' | 'share' | null`.
- Cancellable work uses `AbortController` in a ref; Cancel asks with `confirm({... destructive: true})` first.
- Long work shows a determinate progress bar when possible; otherwise an indeterminate animated bar (see `IndeterminateBar` in `extract-audio.tsx`).

### Feedback (never use `Alert`)
```ts
const { showToast, showDialog, confirm } = useFeedback();
showToast({ variant: 'success', message: 'Saved to your gallery' });   // after success only
showDialog({ variant: 'error', title: "Couldn't save", message });      // errors
const ok = await confirm({ title: 'Stop?', confirmLabel: 'Stop', cancelLabel: 'Keep going', destructive: true });
```
Show the success toast **only after the awaited work finishes** (an early toast was a past bug).

### Files
- Work in `FileSystem.cacheDirectory`. Build URIs as `cacheDirectory + encodeURIComponent(name)` so spaces and non-English names work.
- Every output gets a user-editable name via `FileNameInput` (default = original name + suffix). Clean it with `sanitizeFileName()`.
- Images, videos, audio → `saveToGallery(uri)` from `utils/media.ts`. PDFs/other docs → Storage Access Framework folder picker (see `savePdfToFolder`). Android won't allow the root Download folder, so the user picks a subfolder.
- Sharing: `Sharing.shareAsync(uri, { mimeType, dialogTitle })`.

### Design
- Light theme. Colors from `constants/theme.ts`: background `#F4F6FB`, surface `#FFFFFF`, text `#0F172A`, muted `#64748B`, border `#E5E7EB`, primary `#4F46E5`.
- Each tool has its own `ACCENT` color constant at the top of the screen file (soft tints via hex alpha, e.g. `ACCENT + '1A'`).
- Cards: `radius.lg` (20) + `shadow`. Inputs: height 50–56, `radius.md`. Chips: pill shape, active = filled accent.
- Width percentages need `as const`, e.g. `` { width: `${pct}%` as const } ``.

### Adding a new tool checklist
1. Make sure the tool exists in `src/constants/tools.ts` (id, title, icon, color, category).
2. Create `src/services/<name>.ts` with the logic (use `runFfmpeg` for media).
3. Create `src/app/tool/<id>.tsx` following the layout above.
4. If a package with native code was added → `npx expo run:android`.
5. Test in Genymotion, then build a release APK and test on a real phone (release builds use R8; see section 9).

---

## 9. Important config & gotchas (lessons learned)

**app.json essentials** (do not remove):
```json
"plugins": [
  "expo-router",
  ["expo-splash-screen", { "backgroundColor": "#4F46E5", "image": "./assets/images/splash-icon.png", "imageWidth": 76 }],
  ["expo-build-properties", {
    "android": {
      "useLegacyPackaging": true,
      "extraProguardRules": "-keep class com.yausername.** { *; }\n-keep class com.fasterxml.jackson.** { *; }\n-dontwarn com.fasterxml.jackson.**\n-keep class org.apache.commons.compress.** { *; }\n-dontwarn org.apache.commons.compress.**\n-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod"
    }
  }]
]
```
- **`useLegacyPackaging: true` is required.** Without it, yt-dlp fails with "failed to initialize". Check: `grep -i legacy android/gradle.properties` must show `true`.
- **The ProGuard rules are required for release builds.** Without them the release APK crashes on start (`class X is not a concrete class` from Jackson via R8).
- After editing `app.json` plugins, run `npx expo prebuild --clean --platform android` and rebuild.
- **Keyboard:** the app is edge-to-edge, so the window does not resize. Every scrollable screen with inputs must use `KeyboardScroll`, not `ScrollView`.
- **Home screen bottom padding** uses `useSafeAreaInsets().bottom` so the last cards aren't under the nav bar.
- **Genymotion hides the on-screen keyboard** by default (typing works from the PC keyboard). Enable "Use virtual keyboard for text input" in Genymotion if needed.
- **expo-media-library API changed** between versions; always save via `saveToGallery()`, which supports both `Asset.create` and `createAssetAsync`.
- **expo-file-system:** use `expo-file-system/legacy` (`createDownloadResumable`, `StorageAccessFramework`, `EncodingType.Base64`).
- **expo-image-manipulator:** use the new context API (`manipulate().resize().renderAsync()` then `saveAsync({format, compress, base64})`). It also fixes EXIF rotation.
- **Lists inside ScrollViews** with drag gestures (audio cutter) disable scrolling while dragging (`scrollEnabled={!dragging}`).
- **yt-dlp output** is a downloaded file path; prepend `file://` before passing it to expo APIs.
- **Distribution:** Google Play rejects apps that download from YouTube. youtubedl-android is **GPL-3.0**, so distributing the app requires releasing its source. Plan to distribute the APK directly.

---

## 10. Known leftovers / cleanup TODO

- `src/services/videoDownloader.ts`:
  - Has debug logging from troubleshooting (`console.log('YTDLP ...')` in `ensureReady` and the raw-error catch in `fetchVideoInfo`). It can be restored to `throw new Error(cleanError(e, "Couldn't read this link. Make sure it's a public video."))`.
  - Has its own private `saveToLibrary`; should use `saveToGallery` from `utils/media.ts`.
- `src/app/tool/images-to-pdf.tsx` still defines local `IconButton` and `ChipGroup`; should import the shared ones (and pass `accent={ACCENT}`).
- `src/constants/config.ts` (`API_BASE`) is unused since the server approach was dropped; it can be deleted.
- Release signing (keystore) is not configured.
- Some tool entries in `tools.ts` still describe options from the original design mock; update them when each tool is built.

---

## 11. How to verify a change

1. `npx expo start` → reload (`r`) → open the tool on Genymotion and run the full flow (pick → options → run → save/share).
2. Watch the Metro terminal for `LOG`/`ERROR` lines.
3. For native or config changes: `npx expo run:android` first.
4. Before calling it done: build the release APK, install it on a real phone, open the tool, and check `adb logcat` for crashes.
