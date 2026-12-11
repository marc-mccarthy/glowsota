# Mobile release

Created: 2026-12-11 · Last updated: 2026-12-11

How Lit & Found, and any later app under the same LLC, goes from this Mac to an Android phone, an iPhone, Google Play and the App Store. Checked against the Expo, Apple and Google docs on 2026-12-11.

Every command is one line. Paste it into a terminal. In Claude Code, put `!` in front of it.

## Key idea

Expo (EAS) builds **both** phone apps in the cloud and submits **both** to the stores. Xcode is only for the iPhone simulator on this Mac and for occasional debugging. One workflow covers both phones.

## 1. Set up this Mac (once)

Switch Xcode on (Xcode 27.2 is installed, but the Mac points at the command-line tools):

```sh
sudo xcode-select -s /Applications/Xcode.app/Contents/Developer && sudo xcodebuild -license accept && xcodebuild -runFirstLaunch
```

Check it worked (it should print `Xcode 27.2`):

```sh
xcodebuild -version
```

Let Android builds find Java (Android Studio includes one):

```sh
echo 'export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"' >> ~/.zshrc && source ~/.zshrc && java -version
```

Log in to Expo. If pnpm first asks "Choose which packages to build" (`dtrace-provider`, `protobufjs`), press Enter with nothing selected; neither is needed:

```sh
pnpm dlx eas-cli@latest login
```

Check the login:

```sh
pnpm dlx eas-cli@latest whoami
```

## 2. Accounts: one of each, shared by every app

| Account | Cost | Notes |
|---|---|---|
| Apple Developer Program, as an organization (the LLC) | $99 a year | The LLC shows as the seller. Needs a free D-U-N-S number, a public website on the LLC's domain, and an email on that domain. |
| Google Play Console, as an organization | $25 once | Needs the D-U-N-S number. Organization accounts skip the "12 testers for 14 days" rule that new personal accounts must meet before publishing. |
| Expo organization (for example `mccarthy-labs`) | Free to start | Holds every app's project. Signing keys and store keys are shared across projects. |

Get the D-U-N-S number first; it is free and can take days. Look it up or request it at https://developer.apple.com/enroll/duns-lookup/

Each app gets its own repository, its own Expo project in the organization (the `owner` field in its app config), and its own permanent app id such as `com.litandfound.app`. App ids can never change once an app is in a store.

## 3. Where account details and keys live

- **Expo** stores each app's signing files: the iPhone certificates and provisioning profiles, and the Android upload key. Let EAS create them. Nothing goes in a repository.
- **Two store keys, made once, used by every app:**
  - An App Store Connect **Team API key** (App Manager role). Make it in App Store Connect under Users and Access > Integrations, then upload it to Expo.
  - A Google Play **service account** JSON key. Upload it to Expo once; for each later app choose "Choose saved key".
- **1Password** keeps the master copies in one company vault (for example "McCarthy Labs Stores"):
  - Apple Developer login
  - App Store Connect API key (`.p8` file and key ID)
  - Apple push key (APNs `.p8`)
  - Google Play Console login
  - Google Play service account JSON
  - Firebase (FCM) key for Android push
  - An Expo robot access token for automation
  - A backup of each app's Android upload key
- **Each app's own vault** (for example "Lit and Found") holds only that app's secrets, such as its Supabase keys.

Download an app's Android upload key to back it up in 1Password (run inside the app's folder, then pick Android, production, then Download):

```sh
pnpm dlx eas-cli@latest credentials --platform android
```

## 4. Link an app to Expo (once per app)

Run inside the app's folder. It creates the Expo project and writes its project id into the app config:

```sh
pnpm dlx eas-cli@latest init
```

For Lit & Found, push the app's public settings to Expo:

```sh
pnpm eas:env
```

## 5. Day-to-day on this Mac

Android emulator:

```sh
pnpm expo run:android
```

iPhone simulator (needs step 1):

```sh
pnpm expo run:ios
```

## 6. On your own phones

### Android phone

Build an installable APK in the cloud:

```sh
pnpm dlx eas-cli@latest build --platform android --profile preview
```

Install it by scanning the QR code the build page shows, through Expo Orbit, or over USB (turn on USB debugging on the phone first):

```sh
adb install path/to/app.apk
```

### iPhone

Needs the paid Apple Developer account. Register the phone once, then open the link it gives on the iPhone and install the profile:

```sh
pnpm dlx eas-cli@latest device:create
```

On the iPhone, turn on Settings > Privacy & Security > Developer Mode, and restart when asked.

Build for your registered phones:

```sh
pnpm dlx eas-cli@latest build --platform ios --profile preview
```

Install by scanning the QR code on the build page, or through Expo Orbit.

## 7. Testers (TestFlight and Play internal testing)

Build for the stores and send each build straight to the testers' track:

```sh
pnpm dlx eas-cli@latest build --platform android --profile production --auto-submit
```

```sh
pnpm dlx eas-cli@latest build --platform ios --profile production --auto-submit
```

- Android lands on Google Play's **internal testing** track. Create the app in Play Console before the first submit.
- iPhone lands in **TestFlight** about 10 to 15 minutes later. `eas submit` creates the app in App Store Connect if it does not exist yet.

## 8. The stores

- **Google Play:** in Play Console fill in the store listing, the Data safety form and the content rating, then promote the release from internal testing to production.
- **App Store:** in App Store Connect add screenshots and the app details, pick the TestFlight build and submit it for review.

## 9. Automate releases (once per app)

Write one release workflow. On a push to `main` it rebuilds and resubmits both apps when native code changed, or sends an over-the-air update when it did not:

```sh
pnpm dlx eas-cli@latest workflow:create --template deploy
```

Run it by hand:

```sh
pnpm dlx eas-cli@latest workflow:run .eas/workflows/deploy.yml
```

The web app keeps its own pipeline (GitHub Actions to Cloudflare); see `README.md`.

## Lit & Found: what is left

1. Section 1 on this Mac.
2. The D-U-N-S number, then the Apple and Google organization accounts and the Expo organization (section 2).
3. Confirm the app ids `com.litandfound.app`, `com.litandfound.app.dev` and `com.litandfound.app.preview`; they cannot change later.
4. Sections 4 and 6, then test on a real iPhone and a real Android phone.
5. Push alerts: add the APNs key and the FCM key to Expo, then rebuild.

## Sources

- https://docs.expo.dev/deploy/submit-to-app-stores
- https://docs.expo.dev/build/internal-distribution
- https://docs.expo.dev/submit/android
- https://docs.expo.dev/accounts/account-types
- https://docs.expo.dev/eas/workflows/get-started
- https://developer.apple.com/help/account/membership/program-enrollment
- https://developer.apple.com/documentation/appstoreconnectapi/creating-api-keys-for-app-store-connect-api
- https://support.google.com/googleplay/android-developer/answer/13628312
- https://support.google.com/googleplay/android-developer/answer/14151465
