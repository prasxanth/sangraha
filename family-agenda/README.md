# Family Agenda

Family Agenda displays a private Google Doc using the version 1 JSON format from the original dashboard. The user chooses the document in Google Picker. Docs access uses only `https://www.googleapis.com/auth/drive.file`. Google Drive sharing controls who can view the agenda and who can sync checklist changes.

## Deployment

Host the app at the root of a dedicated HTTPS origin you control, such as a dedicated Firebase Hosting site. Use a single canonical hostname. A subdirectory on the existing Sangraha origin shares its browser storage and trust boundary.

Copy `index.html`, `styles.css`, `app.js`, `agenda.js`, `sw.js`, `manifest.webmanifest`, and the three PNG icons to the host's public directory. In that deployment copy of `index.html`, set the `family-agenda-origin` meta value to the exact HTTPS origin, without a path or trailing slash. The committed value is blank, which keeps OAuth disabled if the source is served from the main repository site. Loopback is available for local testing.

Serve `.webmanifest` as `application/manifest+json` and `.js` as JavaScript. For the Google popup, use `Cross-Origin-Opener-Policy: same-origin-allow-popups` or omit that header. Serve the HTML, service worker, and JS with revalidation so fixes propagate. When changing the shell file list or contents, bump the cache version in `sw.js`. The service worker caches only the public app shell. The agenda requires an internet connection.

## Google Cloud

1. Create a dedicated Google Cloud project and enable the **Google Docs API**, **Google Drive API**, and **Google Picker API**.
2. In Google Auth Platform, configure the app branding and audience. For an External app in Testing, add the account or accounts that will use the private agenda. Add only the `drive.file` scope under Data Access.
3. Create an OAuth client of type **Web application**. Add the exact canonical HTTPS origin under **Authorized JavaScript origins**. The Google Identity Services popup token flow uses no app redirect URI or client secret.
4. Create a browser API key in the same project. In website restrictions include the canonical HTTPS origin with `/*` and `https://docs.google.com/*`, which Google Picker uses for its iframe. Under API restrictions allow **Google Picker API**. This app calls the Docs API with the OAuth bearer token and does not send this key to Docs or call Drive REST.
5. For zero-entry setup, populate `data-client`, `data-project`, and `data-key` on the `family-agenda-origin` meta tag in the dedicated deployment copy of `index.html`. Only use a Picker-only key with the website restrictions above. A browser can inspect these deployed settings. Leave the attributes empty in Git. Never deploy OAuth client secrets, access tokens, private document IDs, or agenda data.

To keep the browser key device-local, set only the client and project on the deployment copy. The app then prompts for the key once per browser or Home Screen installation. Safari and the installed app keep separate configuration storage.

[Google Picker setup](https://developers.google.com/workspace/drive/picker/guides/web-picker) · [Google Identity Services token model](https://developers.google.com/identity/oauth2/web/guides/use-token-model) · [Firebase Hosting](https://firebase.google.com/docs/hosting/quickstart)

## Use and verify

1. Tap **Connect Google** and choose the authorized Google account. Use **Select agenda file** to choose the private version 1 agenda document. After a successful read, the app remembers the document on this browser or Home Screen installation. It reopens that document after Google authorization and offers the picker if the account cannot access it. Keep the document's sharing settings restricted.
2. Use **Refresh** after making changes in Docs. The app reads the plain JSON body of the first tab. Each editable task has a unique string `id` and an optional Boolean `completed`.
3. To verify checklist sync without changing the live agenda, select a private disposable test document with synthetic agenda data. Toggle a task, look for the verification message, and reopen or refresh the document to confirm. A concurrent document edit causes the revision-guarded write to fail and triggers a refresh before any retry.
4. Tap **Lock**. The dashboard clears and accessing it again requires Google authorization. The app also locks on page exit, token expiry, or after five minutes of inactivity. The token and agenda stay in memory for the active session. The chosen document ID stays in local browser storage. While locked, use **Forget saved agenda** to delete that ID. **Forget configuration** removes both device-local settings and the saved document ID.
5. On iPhone, open the canonical HTTPS site in Safari, then use **Share → Add to Home Screen** and enable **Open as Web App** if offered. Open the icon and check that the app launches standalone. If prompted, save the browser key after launching from the icon. Connect Google, choose the agenda, refresh, and lock. Repeat the checklist test with the synthetic document from the installed app. [Apple’s installation steps](https://support.apple.com/guide/iphone/bookmark-a-website-iph42ab2f3a7/ios)

Run `node tests/family_agenda.cjs` from the repository root with Playwright, Chromium or Chrome, and Playwright WebKit available. The test uses synthetic documents and mocked Google authorization, Picker, and Docs calls.
