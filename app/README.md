# DanteKnows for iPhone

A [Capacitor](https://capacitorjs.com) app that opens danteknows.com full screen, with a few native extras.
Because it loads the live site, every change pushed to main shows up in the app straight away, with no new
App Store release. You only need a new release to change the icon, the name or the native parts.

What the app adds on top of the website (all in `public/native.js` on the site, switched on only inside the app):

- **Share** button on every listing, with the iPhone share sheet.
- **Add to calendar** opens Apple's "Add to Calendar" sheet (the website's file download doesn't work inside apps).
- Links to other websites open in a Safari sheet over the app; directions open in Google Maps (the app if installed, otherwise Safari).
- Its own launch screen and a "You're offline" screen with a Try again button when there is no signal.
- iPhone only (no iPad), dark mode, portrait and landscape.

## What you need

1. **A Mac with Xcode** (free from the Mac App Store, version 26 or newer) and Node.js 24 or newer (`brew install node`).
2. **An Apple Developer Program membership**, $99 a year: https://developer.apple.com/programs/enroll/.
   Enrolling as an individual is quickest (a day or two). Enrolling as a company needs a D-U-N-S number and takes longer,
   but shows the company name instead of yours as the seller on the App Store.
3. An iPhone for a quick test (optional; the simulator works too).

## Build and run it

    cd app
    npm install
    npx cap sync ios
    npx cap open ios

Xcode opens. Then:

1. Click **App** in the left column, then **Signing & Capabilities**. Tick "Automatically manage signing" and pick
   your team (your Apple developer account; add it under Xcode > Settings > Accounts if it isn't listed).
   The bundle ID is `com.danteknows.app`; keep it unless Xcode says it is taken.
2. Pick a simulator (e.g. iPhone 17) or your plugged-in iPhone at the top, and press the play button.

## Put it on the App Store

1. **Create the app** in App Store Connect (https://appstoreconnect.apple.com > Apps > +): platform iOS,
   name "DanteKnows" (or "DanteKnows: Florence" if the name is taken), bundle ID `com.danteknows.app`, SKU `danteknows`.
2. **Upload a build**: in Xcode pick "Any iOS Device (arm64)" at the top, then Product > Archive. When it finishes,
   click **Distribute App > App Store Connect > Upload**. The build appears in App Store Connect after 10 to 30 minutes.
3. **TestFlight** (optional, recommended): add yourself as a tester and try it on your phone before submitting.
4. **Fill in the listing** (text suggestions below), then **Add for Review** and **Submit**. Review usually takes 1 to 3 days.

Things App Store Connect asks for:

- **Screenshots**: 6.9" iPhone screenshots (1320 x 2868), at least 3. Run the app on the "iPhone 17 Pro Max" simulator
  and press Cmd+S on the simulator window to save one.
- **Privacy policy URL**: https://danteknows.com/privacy
- **App Privacy** questionnaire: "Data Not Collected" is accurate except for the optional email in suggestions. Answer:
  Contact Info > Email Address, used for "App Functionality", not linked to identity, not used for tracking.
- **Support URL**: https://danteknows.com/?p=about
- **Age rating**: answer "None" to everything (4+).
- **Category**: Travel (secondary: Entertainment).
- **Encryption**: already answered in the app ("No"), so it won't ask.

### Listing text (edit as you like)

- **Subtitle** (30 chars): Florence, finally in one place
- **Promotional text**: Markets, concerts, theatre, film and museums in Florence, day by day, in English and Italian.
- **Description**:
  DanteKnows puts everything that's on in Florence in one place: weekly and Christmas markets, concerts, theatre,
  films in original language, exhibitions, talks, festivals and which museums are open today.
  Browse by day or month, search, filter by type, add anything to your calendar and share it with friends.
  Listings are gathered from Florence's venues and event sites and refreshed several times a day, in English and Italian.
- **Keywords** (100 chars): florence,firenze,events,markets,concerts,museums,theatre,cinema,tuscany,things to do,italy

### Notes for the reviewer

Apple rejects apps that are "just a website" (guideline 4.2), so say what the app does natively. Paste this in
App Review Information > Notes:

> DanteKnows is a day-by-day guide to markets, events and museums in Florence, Italy, in English and Italian.
> Native features: iOS share sheet on every listing, Add to Calendar through the system calendar sheet, external
> links in an in-app Safari view, Google Maps for directions, and an offline screen. No sign-in is needed; every feature
> is available without an account.

If it is rejected under 4.2 anyway, reply in Resolution Center and ask what they would like to see; the usual
next step is push notifications (for example "remind me" on an event, or a weekly "this weekend in Florence"),
which is the native feature reviewers accept most readily. That needs server work and an APNs key; ask Claude.

## Changing things later

- Website changes: just push to main as usual. The app shows them on next open.
- App icon or launch screen: replace `assets/icon-only.png` (1024 x 1024, no transparency) or `assets/splash.png`,
  run `npm run assets`, then archive and upload a new build with a higher version number (App > General > Version).
- The current icon was upscaled from the 512 px site icon. A sharper 1024 px original from the Dante illustration would look better on the App Store page.
- Native plugins (Capacitor 9): after adding one with npm, run `npx cap sync ios`.
