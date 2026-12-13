# mobile - the Android and iOS app

One job: the same tracker as a phone app, built with Capacitor (SPEC R32-R33).

## Inputs
- Reference (every run): `../_dev/SPEC.md` (the rules; R32 says which ones the app covers)
- Working (this run): `src/core.js` (rules), `src/views.js` (screens), `src/app.js` (storage, camera, routing)
- Working (this run): `test/core.test.js`, `test/views.test.js`, `test/browser_test.py`

Do NOT load: `node_modules/`, `android/` and `ios/` build files unless changing a permission or signing.

## Process
1. Change `../_dev/SPEC.md` first, then the test named after the R-id, then the code. The new test must fail first.
2. Run `npm test` (rules and screens), then `npm run build` and `python -I test/browser_test.py` (the app in a browser).
3. Push. GitHub builds the APK and posts it at the `mobile-latest` release (`../.github/workflows/mobile.yml`).

## Outputs
- `www/app.js` (built, not committed), the APK at the `mobile-latest` release

## Check
All tests pass on GitHub and the `mobile-latest` release has `equipment-tracker.apk`. The test signing key in `android/app/` is public: fine for testing, never for the Play Store.
