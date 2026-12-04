# Releasing the Deskzo app on the App Store

The iPhone app is the same app as Android's (mobile/), built on a Mac. What it does there: signing in, Today
(clocking in, tasks, what waits for a decision, leave), Sales, chat, visits, expense claims, the calendar, and every
other Deskzo page under More. What it doesn't (iOS gives an app no way, or it isn't built yet) is at the end.

## Once: on the Mac

Xcode (the App Store's latest — open it once and let it install the iOS platform), then:

```
sudo xcode-select -s /Applications/Xcode.app
brew install node@22 cocoapods gh
brew link --overwrite --force node@22
gh auth login
gh repo clone schauhan1992/deskzo
cd deskzo/mobile && npm install
npx expo run:ios            # a development build on the Simulator, to see it works
```

## Once: Apple's side

1. **Apple Developer Program** (developer.apple.com/programs, $99 a year). Enrol as an **organisation** so the App
   Store shows the company as the seller, not a person — that needs the company's D-U-N-S number (free, from Apple's
   lookup page; a few days if it has none). A free Apple ID can't upload, and can't even sign the app for a phone:
   the app has push notifications, which free accounts don't get.
2. In Xcode › Settings › Accounts, add the Apple ID that is in the program.
3. **App Store Connect** (appstoreconnect.apple.com) › Apps › **+ New App**: platform iOS, name **Deskzo**, primary
   language English, bundle ID **com.deskzo.app** (Xcode registers it on the first build with your team; or add it in
   Certificates, Identifiers & Profiles › Identifiers, with Push Notifications ticked), SKU `deskzo-ios`.

## Each release

1. Raise the version in `app.config.ts`: `version` (shared with Android, e.g. 0.6.0) and `ios.buildNumber` (a whole
   number, one more than the last upload — App Store Connect refuses a number it has seen for that version).
2. From `mobile/`, make the iOS project afresh:

   ```
   npm install
   npx expo prebuild --platform ios --clean
   ```

3. Open `ios/Deskzo.xcworkspace` in Xcode. Deskzo target › **Signing & Capabilities**: tick *Automatically manage
   signing*, Team: the company's.
4. At the top, choose the device **Any iOS Device (arm64)**, then **Product › Archive**. A few minutes.
5. The Organizer opens: **Distribute App › App Store Connect › Upload**. Apple processes it in 10–30 minutes and emails.
6. App Store Connect › the app › **TestFlight**: add yourselves as internal testers, install it with the TestFlight
   app, and try it against the live site — sign in, Today, clock in, a lead, chat, an expense claim with a receipt.
7. App Store Connect › **App Store** tab › the version: pick the build, fill in what's new, **Add for Review**, then
   **Submit**. A review usually takes one to three days.

## First release only — App Store Connect

- **App Information**: category **Business**; content rights: no third-party content; age rating questionnaire —
  all "None" (4+).
- **Pricing and Availability**: free; India first, or wherever your customers are.
- **App Privacy** — privacy policy `https://deskzo.com/privacy/app`; no tracking. Data collected, all **linked to the
  user**, none used for tracking, purpose **App Functionality** (from `data-safety.md`, less what the iPhone doesn't do —
  no call history, no recordings):
  - Location › Precise Location — clocking in and out, a visit's check-in and out, signing in where the company asks.
  - User Content › Photos or Videos — receipts on expense claims, photos sent in chat.
  - User Content › Other User Content — tasks, notes, visits, leave, decisions, chat messages.
  - Financial Info › Other Financial Info — expense claims (no card or bank details).
  - Identifiers › User ID — the phone's own sign-in to the person's Deskzo account.
  - Contact Info › Email Address — signing in, in the browser.
- **Screenshots**: iPhone 6.9" — from the Simulator (an iPhone Pro Max), ⌘S saves one. Three to five: Today, Sales, a
  lead, chat, an expense claim.
- **Text**: name, subtitle (30), promotional text and description — adapt `listing.md`, leaving out calling.
- **App Review Information** — the demo account from `review-access.md` (the same workspace and user; leave out its
  calling steps), a phone number, and these notes:

  > Deskzo is a business app for companies that use Deskzo. Accounts are made by the company's administrator, not in
  > the app, so the app has no sign-up and no account deletion (5.1.1(v)); signing in is to the company's own Deskzo
  > workspace with its business account (4.8). Sign in: type appreview.deskzo.com, tap Sign in, and use the account
  > above in the page that opens.

- **Export compliance** is answered by the build itself (`ios.config.usesNonExemptEncryption: false`): it uses only
  the phone's own HTTPS.
- Once it's live, set `DESKZO_APP_IOS_URL` on the server (the App Store address, `https://apps.apple.com/app/id…`) —
  Settings › Deskzo app then points iPhone users to it.

## What the iPhone app doesn't do

- **Calls**: no call log, caller ID, after-call card for phone calls, or call recordings — iOS lets no app read them.
- **Notifications with the app closed**: they need Apple's push service (APNs) on the server — not built yet.
- **Updates over the air**: `npm run app:update` and the server publish for Android only, so an iPhone runs the
  screens it was built with until the next App Store release.
- **The company's screenshot rules**: iOS doesn't let an app block screenshots.
