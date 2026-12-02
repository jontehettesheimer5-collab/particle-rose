# 32e4 code for iPhone and iPad

A native SwiftUI client for a **self-hosted 32e4-code server**. Each user supplies their own server URL and workspace password. No centrally hosted AI service or paid model key is bundled. This is not a raw OpenCode-server client: use the authenticated 32e4-code proxy included in this repository.

## Get the IPA without a Mac

1. Open this repository's **Actions → Build 32e4 code IPA** workflow.
2. Select the `cinder-code` branch and **Run workflow**, or open the latest successful run.
3. Download **32e4-code-unsigned-IPA** from Artifacts and extract the ZIP.
4. Sign `32e4-code-unsigned.ipa` with your own valid iOS signing credentials using your preferred signing tool. An unsigned IPA cannot be opened directly on iOS. Signing accounts, certificates and their availability are separate from this free build workflow.
5. Install and launch **32e4 code**. Enter your server's HTTPS root URL and its `APP_LOGIN_PASSWORD`.

The app supports iOS/iPadOS 17+, portrait and landscape, dark/light/system appearance. The keyboard appears only after tapping an input.

## Host your own backend

Follow the repository README's single-service Docker/Railway instructions. Deploy `Dockerfile.single`, mount `/data`, configure strong independent `APP_AUTH_SECRET`, `APP_LOGIN_PASSWORD`, and `CINDER_WORKER_TOKEN`, and set `APP_ORIGIN` to the exact public HTTPS origin. Review OpenCode's current hosted-model terms before enabling `OPENCODE_FREE_TERMS_VERIFIED`. Every owner must use their own backend and comply with provider terms; the IPA does not redistribute unrestricted hosted inference.

The app calls the existing authenticated `/api/auth`, `/api/projects`, `/api/models`, `/api/connection`, `/api/sessions`, and session prompt/events/permission/files/upload/changes/command/stop/mode endpoints. Native URLSession sets the server origin header; no CORS relaxation or authentication bypass is needed. A raw `opencode serve` URL will not work.

## Included

- Native server connection and login; session token in device-only Keychain, no saved plaintext password.
- Multiple server-side sessions and projects, free model discovery/refresh, Plan/Build selection.
- Real SSE-driven conversation updates, actual tool details and approval/reject controls.
- Files and photo-library attachments (2 MB each; images require a model supporting image input).
- File explorer and source editing, actual diff JSON, reviewed terminal commands and cancellation.
- No default developer URL, embedded API key, invented model list, paid fallback, fake terminal, or on-device Linux runtime.

## Security and limits

Only HTTPS is accepted, system TLS verification stays enabled, and redirects are refused so a password/session is never forwarded to another host. API sessions expire after 12 hours; disconnect/reconnect to sign in again. Switching servers logs out and removes the current device token. The app's session cookie is isolated from Safari. Uploads and edits remain subject to server-side ownership and permissions.

The native client cannot sandbox a remote host: isolation and resource controls are the server owner's responsibility. Keep your deployment private and single-user. Free AI models and Railway hosting have limits and may become unavailable. Streaming pauses in the background and reconnects in the foreground; iOS does not keep a coding terminal alive locally. A server job may continue remotely while the app is backgrounded.

Changes display the server's real diff response as text/JSON; this version does not embed Monaco or an application-preview browser. Text editing is native. Server-generated Markdown uses native formatting and selectable code sections.

## Build locally with a Mac

Install Xcode and XcodeGen, then run `cd mobile && xcodegen generate`. Open `Code32e4.xcodeproj`, or use the exact unsigned `xcodebuild` command in `.github/workflows/ios.yml`. CI compiles for a real iOS device, then packages the actual `.app` in `Payload/`.

## Troubleshooting

- **401 / expired session:** disconnect and sign in again using the server workspace password.
- **Request origin rejected:** `APP_ORIGIN` must exactly match the HTTPS URL's scheme, host and port, without a trailing slash.
- **No projects / models:** check the host's OpenCode connection and free-model terms setting; no paid fallback is attempted.
- **Attachment rejected:** use Build mode and a file no larger than 2 MB. Archives are uploaded as files, not automatically unpacked.
- **Can’t install IPA:** build success is not a signing certificate. Sign with a valid certificate/profile compatible with your device.

The workflow's compile result verifies Swift/Xcode compatibility. Remote login, free-model availability and coding actions additionally depend on each user's deployed backend; test those against your own server after signing.

## Release 1.0.2

Original app icon, custom Claude-style sidebar and serif welcome screen, restrained warm colors, bounded-width composer on iPad, inline retry errors, automatic cold-start recovery and model refresh. A deterministic native transport test verifies retry recovery and paid-model exclusion; it does not pretend to be a live agent test. Live server login, model discovery and an actual free DeepSeek response were checked separately.

`mobile/VERSION` is the release version source. Before shipping each subsequent update, run `python3 mobile/bump-version.py` (or explicitly set the next major/minor/patch). CI embeds that version and an increasing GitHub run number as the build number. The app displays its embedded version in Settings and the sidebar. Run `python3 prepare.py` before XcodeGen to build the icon assets from the original brand image.
