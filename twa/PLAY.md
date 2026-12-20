# Payday Pay on Google Play (Trusted Web Activity)

The Android app is a thin Trusted Web Activity shell around https://payday-pay.vercel.app.
Everything the user sees is this website, so web updates reach the app without a new release.

- `twa-manifest.json`: Bubblewrap config (package `au.com.everyvoice.paydaypay`, targets Android 16 / API 36).
- `assetlinks.template.json`: becomes `/.well-known/assetlinks.json` once the app signing key exists.

## Steps that need the owner
1. Create the Google Play developer account and app (package name above is permanent once uploaded).
2. Generate the project and upload key: `bubblewrap init --manifest https://payday-pay.vercel.app/manifest.json`
   (or copy this twa-manifest.json into an empty folder and run `bubblewrap update`), then `bubblewrap build`.
   Keep the keystore and passwords safe; losing them blocks updates unless Play App Signing is on.
3. Upload the .aab to a closed test track. New personal accounts need 12 testers opted in for 14 days in a row.
4. In Play Console > Setup > App signing, copy the SHA-256 of the **app signing key**, paste it into
   `assetlinks.template.json`, save it as `.well-known/assetlinks.json` in this repo and deploy.
   Without this file the app shows a browser address bar.
