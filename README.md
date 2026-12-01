# Cinder Code

A private, single-user coding workspace with an independent, warm minimal interface inspired by conversational coding tools. Next.js talks to the **real, official OpenCode 2.4.3 server**, through an authenticated backend. No mock answers, generated activity, paid-model fallback, Claude subscription, external model API key or Ollama installation.

## What is included

- Password login, signed HttpOnly cookies, same-origin mutation checks and SQLite-backed rate limiting/session ownership.
- Saved coding conversations, session search/deletion, server status, dynamic strict free-only model selection and native Plan/Build agents.
- Markdown, highlighted code, expandable real tool calls, live SSE events, permission approvals, interruption and provider errors/retry details.
- Optional resizable Files / Code / Preview / Terminal / Changes workspace; locally served Monaco editor/diff editor, file uploads, file creation/editing/deletion and approved commands.
- Dark/light themes, keyboard shortcuts, responsive mobile layouts and reduced-motion support. The prompt does not autofocus or open the mobile keyboard on launch.
- Separate Docker services for the frontend and project agent; persistent SQLite metadata and project/agent state; Railway configuration.
- Redacted API inspector with endpoint, timestamp, latency, request data, session events and token usage when OpenCode returns it.

## Important limits

**Free does not mean unlimited.** OpenCode can change model prices, availability, authentication requirements, client eligibility and rate limits. Railway compute and storage have separate costs. Cinder never switches to a paid model. When no eligible free model exists, sending is disabled.

Official documentation says **free-tier chat models require OpenCode; other clients must use paid models or Go**. Cinder therefore runs the unmodified official OpenCode coding agent and calls its documented server API. It does **not** call free inference endpoints directly, impersonate another client, forge headers or bypass verification. The server API is documented for clients, but this alone is not a blanket legal permission for every hosted/resold service. Before enabling a deployment, its owner must review the current terms and, where unclear, obtain clarification from OpenCode. Until then leave `OPENCODE_FREE_TERMS_VERIFIED=false`; Cinder blocks model use and explains why. This flag records an operator review; it does not grant provider permission.

The current [hosted-service terms](https://opencode.ai/legal/terms-of-service), effective 2026-11-25, limit use to your own internal purposes and require OpenCode's written approval before making hosted services or credentials available to third parties. The self-hosted open-source agent has its own license, but that does not remove conditions on OpenCode-hosted inference. This deployment is therefore a private, authenticated single-owner workspace. Do not turn it into a public AI service, resell free inference or share its login without the required provider permission. Account eligibility and model-provider terms still apply.

Sources checked 2026-12-01:

- [Official repository](https://github.com/anomalyco/opencode), inspected revision `82fba138b072613a7e450a4407a8eb5ee9baf2cb`.
- [Official HTTP API](https://opencode.ai/docs/api/) and [OpenAPI document](https://opencode.ai/docs/openapi.json).
- [Console models, free access and privacy](https://opencode.ai/docs/console/models/).
- Source: `packages/core/src/model.ts`, `plugin/provider/opencode.ts`, `config.ts`, `managed-policy.ts`, `packages/schema/src/config/*`, `packages/server/src/handlers/*` and `SECURITY.md`.

The OpenCode API is experimental. This project pins the official npm package `@opencode/cli` to **2.4.3**; it uses the v2 `/api/...` API, not old v1 examples. Re-test integration before updating. DeepSeek V4.1 Flash is prioritized only if present and eligible in the server's live catalog. No model identifiers are hardcoded.

For a short German Railway guide, read [START-DE.md](START-DE.md).

## Quick local setup

Use Node.js 24 and Docker Compose. This is a server application; the iPhone/iPad uses its website. Building the server does not require a Mac.

```bash
cp .env.example .env
openssl rand -hex 32  # APP_AUTH_SECRET
openssl rand -hex 32  # CINDER_WORKER_TOKEN
```

Edit `.env`: set those two independent secrets and a strong `APP_LOGIN_PASSWORD` (at least 12 characters). The local Compose file supplies the frontend-to-worker credentials automatically from `CINDER_WORKER_TOKEN`. Set `APP_ORIGIN=http://localhost:3000`. Review OpenCode's current terms before setting `OPENCODE_FREE_TERMS_VERIFIED=true`.

```bash
docker compose up --build
```

Open http://localhost:3000 and sign in. Three named volumes hold metadata, the project and OpenCode state. Only the frontend port is published. Do not mount the Docker socket, host home directory, SSH credentials or frontend database in the agent service.

For UI development with an existing isolated worker:

```bash
npm ci
npm run dev
```

Copy the relevant `.env` values into `.env.local` for Next.js development. `npm ci` copies Monaco assets locally; no editor CDN is required. The root Dockerfile uses Next.js standalone output in production.

## Railway: step by step, including from an iPad

1. Put this directory at the root of a GitHub branch/repository. Open [Railway New Project](https://railway.com/new) → **Deploy from GitHub repo** and choose that repository and branch. Name the service `web`. Its config is `/railway.json`, Dockerfile `Dockerfile`.
2. Add another service from the same repo/branch, called `agent`. Set its **Config File Path** to `/worker/railway.json` (or its Dockerfile path to `worker/Dockerfile`). Keep its root directory `/`; do not change it to `/worker`, because the Docker build needs the repository context.
3. Give `web` a persistent volume mounted at `/data`. Give `agent` a separate persistent volume mounted at `/data`. These are **different volumes**. Set a volume size appropriate for dependencies and generated projects. The sample requires two persistent services; Railway Free plan's storage/resource limits may not support it. Review [current Railway pricing](https://docs.railway.com/pricing/free-plan) before enabling paid resources. Nothing in this repository makes hosting unlimited or free.
4. Configure `agent` variables:

   | Variable              | Value                                                        |
   | --------------------- | ------------------------------------------------------------ |
   | `CINDER_WORKER_TOKEN` | A new random secret, at least 32 characters                  |
   | `PORT`                | `4097`                                                       |
   | `WORKSPACE_ROOT`      | `/data/project`                                              |
   | `AGENT_STATE_ROOT`    | `/data/agent-state`                                          |
   | `PROJECT_MAX_MB`      | Your project disk quota, e.g. `1024`, below your volume size |

5. Configure `web` variables:

   | Variable                       | Value                                                                        |
   | ------------------------------ | ---------------------------------------------------------------------------- |
   | `APP_AUTH_SECRET`              | Another independent random secret, at least 32 characters                    |
   | `APP_LOGIN_PASSWORD`           | Your private login password, at least 12 characters                          |
   | `APP_ORIGIN`                   | Exact public HTTPS origin generated in step 6, without a trailing slash      |
   | `APP_DATA_DIR`                 | `/data`                                                                      |
   | `OPENCODE_SERVER_URL`          | `http://agent.railway.internal:4097` (use the actual agent private DNS name) |
   | `OPENCODE_CONNECTION_KIND`     | `gateway`                                                                    |
   | `OPENCODE_SERVER_USERNAME`     | `opencode`                                                                   |
   | `OPENCODE_SERVER_PASSWORD`     | The same value as `agent.CINDER_WORKER_TOKEN`                                |
   | `OPENCODE_PROJECT_DIRECTORY`   | `/data/project`                                                              |
   | `OPENCODE_FREE_TERMS_VERIFIED` | `false` until usage terms/eligibility have been reviewed                     |
   | `PROJECT_NAME`                 | Your project name                                                            |

6. In `web` → Networking, generate a public domain. Set `APP_ORIGIN` to `https://YOUR-DOMAIN.up.railway.app` and redeploy. **Do not generate a public domain or TCP proxy for `agent`.** The worker binds IPv6 with dual-stack support for Railway private networking. Keep both services in the same project/environment/region.
7. Configure Railway CPU/RAM limits, volume quota, spending alerts and a hard spending limit if available on your plan. Docker Compose limits are local configuration; Railway does not inherit them. Start with one project and one user. Monitor cold-start memory before choosing a service size; do not assume 0.5 GB is sufficient for a coding agent plus builds.
8. Open your `web` domain, log in, inspect **Settings → OpenCode connection**, then **Model management → Refresh**. When eligible free models appear, select one. Start in Plan mode, review the plan, then switch to Build. Approve only the actions you want.

No account credentials are built into the source. Deploying requires access to your Railway account and its GitHub repository authorization. Never put secrets in `NEXT_PUBLIC_*`, Git commits, browser settings, chat messages, or a generated project's source.

### Existing OpenCode deployment

Use the existing server URL and its Basic auth username/password, set `OPENCODE_CONNECTION_KIND=direct`, and provide its working directory. It must expose the matching OpenCode v2 API and be isolated from unrelated data. Sessions, prompts, native tool permissions, events and model discovery work through that API. The custom editor, uploads and user-issued shell endpoint require the included **gateway**; direct connections intentionally do not expose arbitrary filesystem-write APIs. Configure a native `plan` agent on existing servers if one is absent; the provided worker supplies one using OpenCode's native agent configuration.

### Additional projects

Only the deployment owner can register projects. Deploy a **new agent service with a separate volume and token** per project; set `OPENCODE_PROJECTS_JSON` on `web` to an array of objects containing `id`, `name`, `url`, `directory`, `kind`, `username`, `password`, optional `previewUrl`, and `termsVerified`. See `.env.example`. The browser never supplies a server URL or arbitrary working directory. Do not point multiple project registrations at sibling directories in the same untrusted agent container.

## Security boundary and limitations

OpenCode's own security policy says permissions **are not a sandbox**. The intended boundary here is a **dedicated disposable container per project**, not a list of shell commands. Approved commands can install packages and run arbitrary project code inside that container. The frontend database, app auth secret, gateway token and other project volumes must remain outside it.

The gateway starts as root, then starts OpenCode and file helpers under UID/GID 1001. Its token remains in the root process; the OpenCode child receives a whitelist of non-secret environment values. Root-owned managed configuration under `/etc/opencode` restricts providers/plugins/integrations and cannot be changed by project code. File helpers reject traversal, protected files and symlinks, open final paths with `O_NOFOLLOW`, limit file size and run without gateway secrets. Never run the worker directly on your personal computer with valuable files; use its Docker container for production. Local integration tests use non-production processes solely in temporary test directories.

This is **single-user software**, not an audited multi-tenant hosting system. Do not enable public signups. Shared-kernel containers are not a defense against kernel vulnerabilities; hostile tenants require stronger VM/microVM isolation, network controls, filesystem policies and independent security testing. Approved programs share their project's writable agent state. Do not place private credentials there. Gateway file checks are defense in depth; do not rely on them alone against malicious concurrent filesystem manipulation.

The worker bounds upload/editor sizes (2 MB), request sizes, agent steps, and monitors project disk use. The disk monitor is periodic and stops the worker; it is **not** an atomic filesystem quota. Enforce actual resource limits with the hosting platform. Review external network access before running untrusted packages. The gateway's native API is allowlisted and authenticated. Filesystem administration is not exposed as a generic OpenCode proxy.

Plan mode has native deny-by-default mutation permissions, and the backend refuses file writes, uploads, command execution and action approval until Build mode. Build tool actions require one-time approval. Subagents, question tools (which would need a separate form workflow), skills and paid web-search tools are disabled in this focused deployment. No Anthropic/OpenAI/Groq secrets are needed or included.

App previews are sandboxed iframes, with no forwarded auth. Set `PROJECT_PREVIEW_URL` to a **separate HTTPS origin** deployed for the generated app. An opened HTML file can also be previewed in an opaque sandbox. There is no unsafe public reverse proxy into an arbitrary development port. Starting a dev server alone does not publish it; deploy its preview origin separately. Fullscreen and responsive preview widths are included. Keep preview content on another origin, never an authenticated Cinder path.

Debug metadata is limited to 200 redacted entries. Prompt text is private data and may remain in redacted local debug request payloads and in OpenCode's session storage. Back up/protect volumes, rotate secrets, and review each model's retention/training policy before sending private source. Logs are not a substitute for provider-level billing/usage records.

## Tests and verification

```bash
npm test
npm run typecheck
npm run build
npm run test:integration
# Optional: one actual provider request, only when free usage is permitted:
RUN_FREE_MODEL_TEST=1 npm run test:integration
```

Unit tests check strict free eligibility (including paid tiers/cache), path traversal/protected files, Plan mode restrictions, credential redaction, signed authentication and origin checks. Integration tests start the **actual pinned OpenCode binary and production Next server**, discover real models and test login, ownership, native sessions, Plan/Build, file writes/uploads, symlink rejection, approved shell output and session deletion. The optional model check requires an actual assistant response and a text delta over SSE. A network restriction is reported as **BLOCKED**, not a successful model response.

Verification: TypeScript, unit tests and the production build pass locally and in GitHub Actions. The actual catalog returned 10–11 eligible models in different environments, including DeepSeek V4.1 Flash Free. Local inference was blocked by this environment's DNS (`EAI_AGAIN opencode.ai`); **GitHub Actions successfully received `CINDER_OK` from the real free DeepSeek model and verified its text deltas over authenticated SSE**. Desktop/mobile browser checks, session navigation and the locally served Monaco editor also pass there.

Both Docker images build successfully in CI. Production container smoke checks verify UID 1001 execution, mounted SQLite storage, actual agent shell execution without app/gateway secrets, denial of root process environment access, file helper operations and project volume persistence after worker restart. This is validation of these specific controls, not a general security audit. Railway account deployment itself is not yet verified.

The gateway initializes a Git repository when a workspace has none, because OpenCode's native snapshots/diffs require a Git-backed location; existing repositories are preserved. An optional `RUN_AGENT_WRITE_TEST=1` integration check asks the actual agent to create a specific test file, approves only that file's native edit request and validates the real file diff. CI runs this alongside the free response test. Inspect the [latest workflow results](https://github.com/jontehettesheimer5-collab/particle-rose/actions?query=branch%3Acinder-code) rather than assuming any future provider request is guaranteed to work.

## Troubleshooting

| Problem                                  | What to check                                                                                                                                                                     |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No free models                           | Review the terms flag, allow the catalog a few seconds to initialize, Refresh, check upstream availability and server logs. Missing price metadata fails closed.                  |
| OpenCode rate limit / verification error | Wait for the advertised retry time or follow the provider's legitimate authentication instructions. Do not rotate accounts or spoof clients. Cinder will not choose a paid model. |
| `EAI_AGAIN`, transport error             | Check DNS/outbound HTTPS from the agent container. This is not a login/password error. The catalog can still come from OpenCode's bundled snapshot while inference is offline.    |
| 401 from worker                          | `OPENCODE_SERVER_PASSWORD` must match `CINDER_WORKER_TOKEN`; username is `opencode`.                                                                                              |
| Login origin rejected                    | Set `APP_ORIGIN` exactly to the current HTTPS origin; no trailing slash. Check strong login password/auth secret.                                                                 |
| Connection refused on Railway            | Check agent private DNS, port 4097, both services in the same environment, IPv6 binding, volume permissions and worker logs.                                                      |
| Files unavailable                        | Use gateway mode and the included worker; match frontend directory to `WORKSPACE_ROOT`.                                                                                           |
| Modifications blocked                    | Switch the session to Build mode, then review the native permission request.                                                                                                      |
| Pending stream                           | Check the API inspector, native retry/error state and agent logs. Stop interrupts the native session; transport heartbeats are not agent progress.                                |
| Preview empty                            | Open an HTML file or configure a separate HTTPS preview deployment.                                                                                                               |
| Worker stops                             | Check RAM/process limits, configured project disk quota, actual volume usage and deployment logs.                                                                                 |

The frontend is independently branded. OpenCode and model names belong to their respective owners; this project is not endorsed by Anthropic, OpenCode or Railway.

## Optional single-service deployment

`Dockerfile.single` and `railway.single.json` support a private, single-project service with one volume mounted at `/data`. This is a different isolation arrangement from the default two-container architecture: the container contains both services. The agent runs as UID 1001, Next.js as UID 2000, and a root supervisor/gateway initializes separate mode-0700 data directories. Agent processes receive no web/gateway secrets and cannot read the app database or change application code. Only port 3000 should be public. Never use this mode for multiple users or projects. Shared-container Unix permissions are defense in depth, not VM isolation.

Set `APP_AUTH_SECRET`, `APP_LOGIN_PASSWORD`, `CINDER_WORKER_TOKEN`, `APP_ORIGIN` and, after the documented terms review, `OPENCODE_FREE_TERMS_VERIFIED`. The supervisor configures all internal addresses. The project limit is 256 MB to reserve space within a 500-MB volume for agent state and metadata. One 0.5-GB service has limited memory: small projects may work, while package installs or large builds can run out of memory. It is not unlimited hosting. CI tests login, persistence across restart, UID/credential separation and file access under a 512-MB container limit. Do not mount the volume at `/app` or run project code as root.
