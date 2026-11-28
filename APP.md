# Lo-fi Your Life — phone app

The phone page (`mobile.html`) is wrapped as a native app with [Capacitor](https://capacitorjs.com):
the same code runs on the web, on Android and on iPhone.

| Path | Cost | Time | What you get |
| --- | --- | --- | --- |
| **Home-screen web app** | free | now | Open the site on the phone → Share / ⋮ → *Add to Home Screen*. Full screen, own icon. |
| **Android APK** | free | now | Every push to `main` builds one (GitHub → Actions → *Android app* → Artifacts). Install it on any Android phone. |
| **Google Play** | $25 once | ~2–3 weeks | See below. |
| **Apple App Store** | $99 / year | ~1–2 weeks | Needs a Mac (or a cloud Mac). See below. |

## Install on Android (and stay up to date)

1. On the phone, open
   **https://github.com/JacobKjaerulffFurberg/music-voice-memo/releases/download/android-latest/lofi-your-life.apk**
   and allow Chrome to install apps when Android asks.
2. Updates, from inside the app: **More → Update now** (or tap the *New version* sticker that
   appears on launch). The new version downloads in a few seconds and the app restarts into it.
   Your takes stay.
3. When the app shell itself changes (a new native plugin or permission), the button says
   *Get the new app*: it downloads inside the app and Android shows its own *Update* prompt
   (the first time, Android asks once to allow this app to install updates). Nothing lands in
   Downloads, and the file is deleted afterwards.

How it works: every deploy publishes `app/version.json` and a zip of the app next to the website
(`scripts/app-update.mjs`); every Android build replaces the APK on the `android-latest` release.
Both are stamped with the commit's time. **Bump `versionCode` in `android/app/build.gradle`** whenever
you add a native plugin or permission: that's how the app knows a web update isn't enough.
All APKs are signed with `android/app/sideload.p12`, a testing key that's committed on purpose so
updates install over each other. It isn't secret, so don't use it for the Play Store.

## Day to day

```
npm run app:sync      # build the site, copy it into android/ and ios/
npm run app:android   # …and open Android Studio (needs Android Studio installed)
npm run app:ios       # …and open Xcode (Mac only)
node scripts/icons-server.mjs   # then in the dev page console: (await import("/src/dev/icons.ts")).makeIcons()
```

`dist-app/` is the site with the phone page as `index.html` (the app always opens `index.html`).
App id: `app.lofiyourlife.hum`, name: *Lo-fi Your Life* — both in `capacitor.config.json`.
Change the id **before** the first store upload; it can never change afterwards.

## Google Play

There are two Android builds of the same app (`productFlavors` in `android/app/build.gradle`):

| Build | What | Locked? |
| --- | --- | --- |
| **sideload** | the APK on the `android-latest` release; installs its own updates | no, everything open |
| **play** | the `.aab` for Google Play; no `REQUEST_INSTALL_PACKAGES` (`android/app/src/play/AndroidManifest.xml`) | free: Cool vibe + 3 ideas; 10 kr unlock |

The website is open too. Add `?locked` to the address (`mobile.html?locked`) to try the paywall there
(on the web, "Unlock" simply opens it, nothing is charged). The unlock code is `src/unlock.ts`.

### The upload key (done once)

The private upload key lives **outside the repo** in `C:\Users\furbe\lofi-play-key\`
(`upload.p12`, its password, and a base64 copy). Back that folder up. Then give it to GitHub once:

```powershell
cd C:\Users\furbe\Repositories\music-voice-memo
Get-Content C:\Users\furbe\lofi-play-key\upload.p12.base64.txt -Raw | gh secret set PLAY_KEYSTORE_BASE64
Get-Content C:\Users\furbe\lofi-play-key\upload-password.txt -Raw | gh secret set PLAY_KEYSTORE_PASSWORD
gh secret list
```

From then on every push to `main` also builds the signed bundle: GitHub → Actions → *Android app* →
the run → Artifacts → **lofi-your-life-play-aab**. Its `versionCode` goes up by itself
(shell version × 1000 + run number), so every bundle can be uploaded.
With Play App Signing (the default) Google keeps the real signing key; a lost upload key can be reset.

### Store steps

1. Developer account at play.google.com/console ($25 once; the ID check takes a few days).
2. **Create app** → name *Lo-fi Your Life*, app, free.
3. **Closed testing** → create a track, upload the `.aab`, add **12+ testers** (a Google Group or a list of
   Gmail addresses). They must stay opted in for **14 days** before you can apply for production.
   Start this first: it's the slowest part.
4. **Monetize → Products → In-app products** (needs a payments profile): create `full_unlock`,
   one-time, 10 kr (Play fills in other countries' prices). Activate it.
5. **Store listing**: icon `public/icons/icon-512.png`, feature graphic 1024×500, 2+ phone screenshots,
   short + full description.
6. **App content**: privacy policy URL
   **https://jacobkjaerulfffurberg.github.io/music-voice-memo/privacy.html** (`public/privacy.html`),
   data safety ("no data collected"; audio stays on the device), content rating, target audience, ads: none.
7. After the 14 days: apply for production, then roll out.

Bump `versionCode` (the `7` in `defaultConfig`) whenever you add a native plugin or permission.

## Apple App Store

1. Apple Developer Program ($99/year), at developer.apple.com.
2. A Mac with Xcode: `npm run app:ios`, pick your team under *Signing & Capabilities*, then
   *Product → Archive → Distribute → App Store Connect*. No Mac: a cloud build service
   (Codemagic, or a GitHub Actions `macos` runner) can archive and upload it for you.
3. In App Store Connect: screenshots (6.7" and 6.5" iPhone), description, privacy policy URL,
   privacy questionnaire ("audio data, not collected" if nothing leaves the phone).
4. TestFlight first (testers install it the same day), then *Submit for Review* (usually 1–3 days).

Review tip: Apple rejects apps that feel like "just a website". This one records, works offline,
has its own share sheet for exports and native icons/splash, which is the usual bar.

In App Store Connect, add `full_unlock` as a **non-consumable** in-app purchase (10 kr tier).
The iPhone app is a store build, so it's locked like the Play one.
