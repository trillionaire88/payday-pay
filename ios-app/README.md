# Payday Pay for iPhone

A native iPhone app built with Capacitor. The bill tracker itself is the same code as the
website (`../index.html`, `../lib.js`), copied into the app so it works with no internet. The
iPhone layer in `native/native.js` adds:

- **Bill reminders** from the phone at 9am the day before each due date (up to 60 ahead)
- **Backup and calendar files** through the iPhone share sheet
- **A second saved copy** in the app's own storage, restored if iOS clears web storage

Apple rejects apps that are only a repackaged website (guideline 4.2), so keep these features.

Bundle ID: `au.com.everyvoice.paydaypay` (permanent once it's on App Store Connect).
iPhone only, iOS 16 or later, no accounts, no tracking, no data collected.

## Check it
`.github/workflows/ios.yml` builds the app unsigned, runs it in a simulator, tests the iPhone
layer and saves screenshots at App Store size.

## Release (needs the owner's Apple Developer membership)
1. On a Mac with Node 24 and Xcode: `cd ios-app && npm ci && npm run sync`
2. Open `ios/App/App.xcodeproj`, pick the team under Signing, then Product > Archive > Distribute.
3. In App Store Connect: App Privacy is "Data Not Collected". Encryption is already answered in
   `Info.plist`. The privacy policy address must be public, so unpause the website first.
4. From April 2027 Apple needs a build made with the iOS 27 SDK (Xcode 27).
