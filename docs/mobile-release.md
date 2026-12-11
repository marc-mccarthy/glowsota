# Mobile release

Created: 2026-12-11 · Last updated: 2026-12-11

A step-by-step setup for publishing Lit & Found, and every later app from the same LLC, to Android phones, iPhones, Google Play and the App Store. Checked against the Expo, Apple and Google docs on 2026-12-11. Where a screen label might differ slightly on the website, the step names the page to open.

Every command is one line. Paste it into a terminal. In Claude Code, put `!` in front of it.

Placeholders used below. Replace them with your own values:

| Placeholder | Meaning | Example |
|---|---|---|
| `<LLC>` | The LLC's exact legal name, as registered with the state | `McCarthy Labs LLC` |
| `<domain>` | The LLC's own website domain | `mccarthylabs.com` |
| `<app>` | One app's short name (lowercase, dashes) | `lit-and-found` |

The Expo organization is set: `mccarthy-labs` (https://expo.dev/accounts/mccarthy-labs). Lit & Found's project is `@mccarthy-labs/lit-and-found`.

---

## The plan in one picture

```mermaid
flowchart LR
  subgraph Company["Once, for the whole LLC"]
    DUNS[D-U-N-S number] --> APPLE[Apple Developer<br/>organization account]
    DUNS --> PLAY[Google Play Console<br/>organization account]
    EXPO[Expo organization]
    OP[1Password vault<br/>for store keys]
  end
  subgraph PerApp["For each app"]
    REPO[Git repository] --> PROJ[Expo project<br/>owned by the organization]
    PROJ --> BUILD[EAS Build<br/>Android + iPhone]
    BUILD --> SUBMIT[EAS Submit]
  end
  SUBMIT --> PLAY
  SUBMIT --> APPLE
  APPLE -. Team API key .-> EXPO
  PLAY -. service account key .-> EXPO
  EXPO -. backups .-> OP
```

What you set up **once** and every app reuses:

| Thing | Lives in | Used for |
|---|---|---|
| D-U-N-S number | Dun & Bradstreet | Proves the LLC exists to Apple and Google |
| Apple Developer account (organization) | Apple | Publishing every iPhone app; the LLC shows as the seller |
| App Store Connect **Team API key** | Uploaded to Expo, backup in 1Password | Lets Expo build and submit every iPhone app without your password |
| Apple **push key** (APNs) | Uploaded to Expo, backup in 1Password | Push alerts for every iPhone app (one key serves all apps) |
| iPhone **distribution certificate** | Created and kept by Expo | Signs every iPhone app (one certificate serves all apps) |
| Google Play Console account (organization) | Google | Publishing every Android app |
| Google Play **service account key** | Uploaded to Expo, backup in 1Password | Lets Expo submit every Android app |
| Expo **organization** | expo.dev | Holds every app's project and the shared keys above |
| Expo **robot token** | 1Password | Lets scripts and CI run Expo commands without your login |

What each **app** gets on its own:

| Thing | Lives in | Notes |
|---|---|---|
| Git repository | GitHub | One per app |
| Expo project | The Expo organization | Created by `eas init` |
| App id (bundle id and package name) | The app's config | Permanent once published, for example `com.litandfound.app` |
| Android upload key | Created and kept by Expo, backup in 1Password | One per app; Google holds the real signing key |
| iPhone provisioning profiles | Created and kept by Expo | One per app; renewed automatically |
| Firebase project and `google-services.json` | Firebase, file in the repo | Android push alerts |
| The app's own secrets | The app's 1Password vault | For example its Supabase keys |
| App Store and Play Store listings | App Store Connect and Play Console | Name, screenshots, privacy answers |

---

## Phase 0. This Mac (done)

Xcode 27.2 is switched on and Java is found. To check again later:

```sh
xcodebuild -version && java -version
```

Log in to Expo. If pnpm first asks "Choose which packages to build" (`dtrace-provider`, `protobufjs`), press Enter with nothing selected; neither is needed:

```sh
pnpm dlx eas-cli@latest login
```

Check the login (it prints your Expo username):

```sh
pnpm dlx eas-cli@latest whoami
```

---

## Phase 1. Company identity (once; can take a week or more)

Apple and Google both verify the LLC. They need all four of these to match **exactly**, spelling and punctuation included:

1. **Legal name.** Use the name on the LLC's state registration, with "LLC". Apple does not accept a DBA or trade name.
2. **Address.** The registered headquarters address.
3. **Website.** A real, public site on `<domain>`. Apple rejects a social media page or a "coming soon" placeholder. One page describing the LLC and its apps is enough.
4. **Work email on `<domain>`.** For example `marc@<domain>`. Apple requires the email to match the domain.

Then get the **D-U-N-S number** (free; never pay a third-party site for it):

1. Open https://developer.apple.com/enroll/duns-lookup/ and search for the LLC.
2. If it is listed, note the 9-digit number.
3. If not, submit the request on the same page. Dun & Bradstreet may phone or email you; keep the LLC's formation papers handy. Expect a few days to two weeks.

Save the number in 1Password (Phase 4) as soon as you have it.

---

## Phase 2. Apple Developer account for the LLC ($99 a year)

### 2.1 Enroll

1. On the Mac or an iPhone, install the **Apple Developer** app, or go to https://developer.apple.com/programs/enroll/
2. Sign in with an Apple Account you will keep for the business. Use your `<domain>` email if possible; this person becomes the **Account Holder**.
3. Choose **Organization**, then enter the legal name, D-U-N-S number, address, phone, website, and confirm you can sign for the LLC.
4. Apple reviews it and emails you, often within a few days. Apple may ask for notarized business documents.
5. When approved, accept the agreement and pay the $99.

### 2.2 Make the Team API key (one key for every app)

This lets Expo create certificates, register devices and upload builds without asking for your Apple password.

1. Open https://appstoreconnect.apple.com and go to **Users and Access** > **Integrations** > **App Store Connect API**.
2. The first time, click **Request Access** and accept the terms (Account Holder only).
3. On the **Team Keys** tab, click **Generate API Key** (or **+**).
4. Name it `Expo` and choose the **Admin** role. A team key with Admin can also manage certificates and devices, which an individual key cannot.
5. Click **Generate**. Note the **Key ID** and the **Issuer ID** shown at the top of the page.
6. Click **Download** to get the `.p8` file. **Apple lets you download it only once.** Store it in 1Password right away (Phase 4).

### 2.3 Make the push key (one key for every app)

1. Open https://developer.apple.com/account/resources/authkeys/list (Certificates, Identifiers & Profiles > **Keys**) and click **+**.
2. Name it `Push`, tick **Apple Push Notifications service (APNs)**, click **Configure**, choose **Sandbox & Production** and **Team Scoped**, then **Continue** and **Register**.
3. **Download** the `.p8` file (only once) and note its **Key ID**. Store both in 1Password.

Apple allows only two push keys per account, so one key serving every app is the normal setup.

---

## Phase 3. Google Play Console for the LLC ($25 once)

### 3.1 Create the developer account

1. Sign in to Google with an account you will keep for the business, ideally a `<domain>` Google Workspace account.
2. Open https://play.google.com/console/signup and choose **An organization or business**.
3. Create or pick a **Google payments profile** for the LLC. The D-U-N-S number, organization name and address come from this profile, so they must match Phase 1.
4. Enter the developer name shown on Google Play (it can be the brand), the contact and developer emails and phones, and the website.
5. Pay the $25 and complete identity verification. Google may ask for documents.

An **organization** account skips the rule that makes new personal accounts run a 12-tester, 14-day closed test before publishing.

### 3.2 Make the service account key (one key for every app)

This lets Expo upload Android builds to Play.

1. Open https://console.cloud.google.com/projectcreate and create a project named `mccarthy-labs-play`.
2. Open https://console.cloud.google.com/apis/library/androidpublisher.googleapis.com and click **Enable** (the Google Play Android Developer API).
3. Open https://console.cloud.google.com/iam-admin/serviceaccounts, click **Create Service Account**, name it `expo-submit`, and finish without adding roles.
4. Click the new account > **Keys** > **Add key** > **Create new key** > **JSON** > **Create**. A `.json` file downloads. Store it in 1Password right away.
5. Copy the service account's email (it ends in `iam.gserviceaccount.com`).
6. In Play Console open **Users and permissions** > **Invite new users**, paste that email, and on the **Account permissions** tab tick:
   - **View app information (read-only)**
   - **Edit and delete draft apps**
   - **Release to production, exclude devices, and use Play App Signing**
   - **Release apps to testing tracks**
   - **Manage testing tracks and edit tester lists**
   - **Manage store presence**
7. Click **Invite user**. Granting these on the account tab covers every future app automatically.

---

## Phase 4. 1Password layout

One **company vault** for things every app shares, and one **vault per app** for that app's own secrets. Nothing from either goes in a repository.

Create the company vault (pick your own name):

```sh
op vault create "McCarthy Labs Stores"
```

Items to keep in the company vault:

| Item | What to store |
|---|---|
| `Company identity` | Legal name, address, D-U-N-S number, website, work email |
| `Apple Developer` | Account Holder Apple Account login, Team ID (shown in the developer account under Membership) |
| `App Store Connect API key` | The `.p8` file as an attachment, Key ID, Issuer ID |
| `Apple push key` | The `.p8` file as an attachment, Key ID |
| `Google Play Console` | Login, developer account id |
| `Google Play service account` | The `.json` file as an attachment, the service account email |
| `Expo` | Your Expo login, and the robot token (Phase 5.3) |

Each app's vault (for example `Lit and Found`) keeps that app's own secrets, plus a backup of its Android upload key (Phase 6.4) and its Firebase push key (Phase 6.5).

---

## Phase 5. Expo organization

### 5.1 Create it

1. Open https://expo.dev and sign in.
2. Click your username at the top > **Create Organization**.
3. Enter the name (for example `McCarthy Labs`) and set the slug to `mccarthy-labs`. The slug appears in every project's address, so pick it once.
4. Click **Create**. You are the **Owner**.

Expo's free plan is enough to start. Check https://expo.dev/pricing for the current build limits before you rely on it for frequent builds.

### 5.2 Upload the shared keys once

The first app's setup (Phase 6.3) uploads them through `eas credentials`. After that, each new app picks the saved key from a list instead of uploading again.

### 5.3 Robot token for scripts and CI

1. Open https://expo.dev/accounts/mccarthy-labs/settings/access-tokens
2. Under **Robot users**, add a robot named `ci` with the **Developer** role, then create a token for it.
3. Copy the token into the `Expo` item in 1Password as `robot token`.

To run any Expo command with it instead of your login:

```sh
op run --env-file=<(echo 'EXPO_TOKEN=op://McCarthy Labs Stores/Expo/robot token') -- pnpm dlx eas-cli@latest whoami
```

For Expo Workflows started from GitHub, install the Expo GitHub app from the project's **GitHub** settings page; Expo adds its own robot for those runs.

---

## Phase 6. Each new app (repeat for every app)

Run these inside the app's folder.

### 6.1 Choose permanent app ids

Use one id per variant. Once an id is in a store it can never change:

| Variant | Example id | Who sees it |
|---|---|---|
| production | `com.litandfound.app` | The stores |
| preview | `com.litandfound.app.preview` | Testers' phones |
| development | `com.litandfound.app.dev` | Your phone while building |

The usual pattern is `com.<brand or company>.<app>`.

### 6.2 Point the app at the organization and create the Expo project

Set `owner` to `mccarthy-labs` in the app config (`app.config.ts` or `app.json`), then:

```sh
pnpm dlx eas-cli@latest init
```

It creates the project under `mccarthy-labs` and writes `extra.eas.projectId` into `app.json`. It may also copy settings that plugins already add (such as `extra.router`); delete those and keep only `owner` and `extra.eas.projectId`. Check where it landed (it prints `@mccarthy-labs/<app>`):

```sh
pnpm dlx eas-cli@latest project:info
```

Commit the change.

To move a project that already lives in your personal Expo account: Project settings > **Advanced** > **Transfer project**, choose `mccarthy-labs`, then change `owner` in the config.

### 6.3 Connect the shared Apple key

```sh
pnpm dlx eas-cli@latest credentials --platform ios
```

Choose `production`, sign in to Apple when asked, then **App Store Connect: Manage your API Key** > **Set up your project to use an API Key for Expo Submit**. For the first app, upload the `.p8` from 1Password with its Key ID and Issuer ID. For later apps, pick the saved key.

In the same menu choose **Push Notifications: Manage your Apple Push Notifications Key** and upload or pick the shared push key.

### 6.4 Connect the shared Google key, and back up the upload key

```sh
pnpm dlx eas-cli@latest credentials --platform android
```

Choose `production` > **Google Service Account** > **Manage your Google Service Account Key for Play Store Submissions**. Upload the `.json` for the first app; pick the saved key for later apps.

After the first Android build exists, come back to this menu, choose **Keystore** > **Download**, and put the file in the app's 1Password vault.

### 6.5 Android push alerts (Firebase)

1. Open https://console.firebase.google.com, create a project named `<app>`, and add an **Android app** with the production package name (for example `com.litandfound.app`). Add the preview and dev ids too if you test alerts on them.
2. Download `google-services.json`, put it in the app's root folder, and set `android.googleServicesFile` to `./google-services.json` in the app config. This file holds only public ids and may be committed.
3. In Firebase: **Project settings** > **Service accounts** > **Generate new private key**. Store the `.json` in the app's 1Password vault.
4. Upload it to Expo: run `eas credentials --platform android`, choose `production` > **Google Service Account** > **Manage your Google Service Account Key for Push Notifications (FCM V1)** > upload. This is a different slot from the Play Store key; uploading to the wrong slot does nothing.

### 6.6 Create the store records

- **Google Play:** in Play Console click **Create app**, enter the name, language, app or game, free or paid, and accept the declarations. It must exist before the first Android submit.
- **App Store:** nothing to do now. The first `eas submit` creates the App Store Connect record.

---

## Phase 7. On your own phones

### Android phone

Build an installable test app in the cloud:

```sh
pnpm dlx eas-cli@latest build --platform android --profile preview
```

When it finishes, scan the QR code on the build page with the phone and install it. If Android warns about an unknown app, choose **Install anyway**. Or plug the phone in by USB, turn on **USB debugging** under Developer options, download the APK, and run:

```sh
adb install ~/Downloads/app.apk
```

### iPhone

Register the iPhone once. Choose **Website**, open the link on the iPhone, and install the profile in Settings:

```sh
pnpm dlx eas-cli@latest device:create
```

On the iPhone turn on **Settings > Privacy & Security > Developer Mode** and restart when asked. Then build:

```sh
pnpm dlx eas-cli@latest build --platform ios --profile preview
```

Scan the QR code on the build page with the iPhone camera and install. A phone registered after a build was made needs a new build, or a re-sign of the old one:

```sh
pnpm dlx eas-cli@latest build:resign
```

### Simulators on this Mac

```sh
pnpm expo run:ios
```

```sh
pnpm expo run:android
```

---

## Phase 8. Testers

Build for the stores and send each build straight to the testers:

```sh
pnpm dlx eas-cli@latest build --platform android --profile production --auto-submit
```

```sh
pnpm dlx eas-cli@latest build --platform ios --profile production --auto-submit
```

- **Android:** lands on Play's **Internal testing** track. In Play Console > **Test and release** > **Internal testing** > **Testers**, add an email list. Testers open the opt-in link on their phones.
- **iPhone:** lands in **TestFlight** after 10 to 15 minutes of Apple processing. In App Store Connect > the app > **TestFlight**, add **Internal Testing** users (people on your team, no review needed) or an **External Testing** group (anyone by email or public link, after a short Apple review).

---

## Phase 9. Publish

### Google Play

In Play Console, finish everything on the app's **Dashboard** under "Set up your app": privacy policy link, app access (give reviewers a test login if sign-in is needed), ads, content rating questionnaire, target audience, Data safety form, and the store listing (short and full description, icon 512x512, feature graphic 1024x500, at least two phone screenshots). Then **Test and release** > **Production** > **Create new release**, add the build from internal testing, and **Send for review**.

### App Store

In App Store Connect > the app > **App Store** tab: screenshots for the required iPhone sizes, description, keywords, support URL, privacy policy URL, the **App Privacy** questionnaire, age rating, and a reviewer test login if sign-in is needed. Under **Build**, pick the TestFlight build, then **Add for Review** > **Submit**.

Both reviews usually take one to three days for a first app.

---

## Phase 10. Automate releases (once per app)

Write the release workflow. On a push to `main` it fingerprints the native code; if it changed, it builds and submits both apps, and if not, it sends an over-the-air update to the installed apps:

```sh
pnpm dlx eas-cli@latest workflow:create --template deploy
```

Run it by hand:

```sh
pnpm dlx eas-cli@latest workflow:run .eas/workflows/deploy.yml
```

Lit & Found's web app keeps its own pipeline (GitHub Actions to Cloudflare); see `README.md`.

---

## Lit & Found: the exact steps left

Already done: this Mac (Phase 0), the Expo organization `mccarthy-labs` (Phase 5.1), the project `@mccarthy-labs/lit-and-found` (Phase 6.2), the three variant ids in `app.config.ts`, the build profiles in `eas.json`.

1. Phase 1: D-U-N-S number, website and `<domain>` email for the LLC.
2. Phases 2 and 3: Apple and Google organization accounts, the Team API key, the push key, the Play service account key.
3. Phase 4: the company vault in 1Password.
4. Phase 5.3: the robot token.
5. Phase 6 in this repository: `eas credentials` for both platforms, then the Firebase project with `com.litandfound.app`. Then push the app's public settings to Expo:

```sh
pnpm eas:env
```

6. Phase 7 on your own iPhone and Android phone, then Phases 8 and 9.

---

## Sources

- https://docs.expo.dev/accounts/account-types
- https://docs.expo.dev/accounts/programmatic-access
- https://docs.expo.dev/app-signing/app-credentials
- https://docs.expo.dev/app-signing/managed-credentials
- https://docs.expo.dev/submit/ios
- https://docs.expo.dev/submit/android
- https://expo.fyi/creating-google-service-account
- https://docs.expo.dev/push-notifications/fcm-credentials
- https://docs.expo.dev/build/internal-distribution
- https://docs.expo.dev/eas/workflows/get-started
- https://developer.apple.com/help/account/membership/program-enrollment
- https://developer.apple.com/help/account/membership/D-U-N-S
- https://developer.apple.com/documentation/appstoreconnectapi/creating-api-keys-for-app-store-connect-api
- https://developer.apple.com/help/account/keys/create-a-private-key
- https://support.google.com/googleplay/android-developer/answer/13628312
- https://support.google.com/googleplay/android-developer/answer/14151465
