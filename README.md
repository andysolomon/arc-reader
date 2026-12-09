<img src="assets/icon.svg" width="64" height="64" alt="">

# ReadAloud

Paste anything. Hear it read. A Vite PWA, moving from React to Foldkit, that streams text-to-speech passage by passage, highlights the sentence being read, remembers your place, and works offline with a local voice.

## Layout

```
apps/web          The app (Vite + TypeScript, PWA): a Foldkit shell and Practice screen, the other screens still React 18 + Zustand
apps/cadence      Cadence: Reading Practice as an app of its own, on the same practice engine (Foldkit + Effect, no React)
packages/practice The practice engine both apps share: passages, the judge, scoring, progress, the live coach
packages/ui       Component library (Tailwind + Morphicons + Lucide) with Storybook
packages/tokens   CSS variables for all 8 themes, a Tailwind preset, and a WCAG contrast check
deploy/kind       Terraform-managed local kind cluster and deployment helper
deploy/aws        Private EC2 + k3s target and ECR deployment helper
deploy/terraform  Shared Kubernetes module and environment mapping
```

The [hosting explainer](docs/kind-cluster-explainer.html) shows ingress routing, runtime components, Terraform ownership, deployment flow, storage, and the private AWS target. Its performance charts are explicitly historical. The [VoiceStudio integration record](docs/plans/voicestudio-integration.html) includes the updated runtime and speech request diagrams; its original planning estimates remain marked as history. See the [Studio guide](docs/voicestudio-studio.md) for current voice features and verification notes.

## Scripts

```sh
pnpm install
npm run dev          # app on http://127.0.0.1:5181 (strict port, .ts.net allowed); also prints the Tailnet URL from `tailscale serve`
pnpm build            # production build → apps/web/dist
pnpm --filter @readaloud/web preview   # serve the build on :4173
pnpm storybook        # Storybook on :6006 (dark / light / all Omarchy themes in the toolbar)
pnpm typecheck
pnpm test             # tokens contrast check + vitest unit tests
pnpm test:e2e         # Playwright: keyboard flow, responsive, axe per screen per theme
pnpm cadence          # Cadence on http://127.0.0.1:5183, using the deployed ReadAloud's API (see Cadence below)
pnpm test:e2e:cadence # Playwright: Cadence's screens, its /cadence path and its access gate
pnpm contrast         # WCAG 2.2 AA table for every theme
docker compose up -d  # VoiceStudio + the built app on :4179 (see Voices below)
```

Copy `apps/web/.env.example` to `.env` to point the app at a TTS backend.

## iOS app

Capacitor 8 wraps the web app in a native app. The Xcode project is `apps/web/ios/App/App.xcodeproj` and uses Swift Package Manager (no CocoaPods). `webDir` is `apps/web/dist`. What the web view loads is decided when `ios:sync` builds the app:

- **From a ReadAloud server**, when `READALOUD_PUBLIC_URL` is set (in the environment, `apps/web/.env.local`, or the root `.env`). The app opens that address, so it is the deployed web app with the device plugins added: every deploy reaches the phone without rebuilding, and the speech proxy, the shared library and background preparation all work as they do in a browser. See [Load the app from the server](#load-the-app-from-the-server).
- **From its own files**, when the setting is empty. The web view loads the bundle copied into the app and never opens a remote URL. It works with no network, and each web change needs a new `ios:sync` and Xcode build.

| | |
|---|---|
| Bundle id | `dev.andrewsolomon.arcreader` |
| Home-screen name | ReadAloud |
| Deployment target | iOS 15.0 |
| Signing | Automatic, team `7RRX4APJYW` |

ReadAloud is the name on the web app's home screen and window title. The bundle id stays `arcreader`. iOS 15.0 is Capacitor 8's minimum, so Xcode 27.2 can build it.

The shell pads `env(safe-area-inset-*)`: the status bar overlays the web view, the top of every screen clears the notch, and the home indicator is owned by the tab bar (or by the player, when focus mode hides the tab bar). The status-bar text follows the theme.

### Load the app from the server

Set the address once, where the deploy also reads it, then build and install the app:

```sh
# root .env (or apps/web/.env.local)
READALOUD_PUBLIC_URL=https://<machine>.<tailnet>.ts.net:8449
```

`ios:sync` writes it into the app as Capacitor's `server.url`, so changing the address means building and installing the app again. The local kind deployment owns the other end: with the same setting, Terraform has Tailscale serve the cluster's web port at that address, and `deploy/kind/deploy.sh` fails unless the address ends up serving the build it just deployed (see [the kind cluster](#or-run-it-in-a-local-kind-cluster)).

- The phone must be on the tailnet to open the app, unless it uses the public address below. When the server cannot be reached, the app shows a page stored inside it that names the server. The page checks for the server every few seconds and opens the app by itself once it answers, so reconnecting Tailscale is enough. **Try again** opens it at once, and gives the button back after 10 seconds if the connection hangs. If the server answers with an error instead (for a few seconds while a deploy restarts the web pod), that error is what the web view shows; close and reopen the app.
- iOS keeps the page alive for days, so the app asks the server which build it serves each time it comes to the foreground, and reloads once nothing is playing when a deploy has happened.
- The app's storage belongs to the address it loads from. Documents saved in an app that ran its own files stay with that build; the server's shared library takes their place.
- The speech server setting described below is hidden. Speech goes through the server's `/api/vs` proxy, and the Local voice still reads with the iPhone's own voices.

#### Without Tailscale on the phone

The iOS Tailscale client can stall (the app then shows "Can't reach ReadAloud" until the VPN is toggled). To avoid it, the kind deployment can also publish the app to the internet through [Tailscale Funnel](https://tailscale.com/kb/1223/funnel), and the phone loads it from there with no VPN:

```sh
# root .env
READALOUD_FUNNEL_PORT=10000                              # 443, 8443 or 10000
READALOUD_ACCESS_TOKEN=<openssl rand -base64 32>
READALOUD_APP_URL=https://<machine>.<tailnet>.ts.net:10000  # what the iOS app loads
```

Funnel needs the `funnel` node attribute in the tailnet policy. The next deploy rolls out the web server with the token, and only then opens the Funnel (`deploy/kind/terraform/app/funnel.tf`). It refuses to open one without a token of at least 32 characters.

Tailscale marks every request that arrives through Funnel (`Tailscale-Funnel-Request`, which a client cannot forge or remove), and the web server refuses those unless they carry the token (`apps/web/vite.gate.ts`). Tailnet requests are not affected. Opening any page with `?access=<token>` stores a 400-day HttpOnly cookie and redirects to the same page without the token. `ios:sync` builds the app to start at `READALOUD_APP_URL/?access=<token>`, so the phone never asks. To revoke access, change the token, deploy, and rebuild the app. The one exception is the icon the offline page checks for, which is public.

### Voices on device

This section describes the app running its own files. The browser build sends speech to the Vite proxy at `/api/vs`, which holds the VoiceStudio key. That proxy is not in the iOS bundle, so a relative `/api/vs` is ignored and passages are read with **AVSpeechSynthesizer** (the iPhone's installed voices) through a small plugin in the app target. WKWebView's Web Speech API is not used for this: it often stays silent, and it stops when the app leaves the foreground. Word highlighting follows the synthesizer's word ranges, with the same estimated clock the browser voice uses between ranges.

To use VoiceStudio or a ReadAloud server instead, open Settings → Speech server and paste an absolute URL:

- VoiceStudio itself: `https://<mac>.<tailnet>.ts.net:3900`, plus the API key if the server requires one. The key is stored on the device and sent only to that absolute URL.
- A ReadAloud server that already proxies VoiceStudio and holds the key: `https://<host>.<tailnet>.ts.net:8449/api/vs`. Leave the key empty.

Those requests use Capacitor's native HTTP stack, so the server does not need to allow the `capacitor://` origin. `localhost` is the phone, not the Mac. Background preparation, the shared library, and OpenAI/Fish proxies stay on the web server; they are not part of the bundled shell. Cached clips still play offline.

The audio session is playback, and the app declares the audio background mode, so the current passage keeps playing when the screen locks. There is no lock-screen play/pause button. iOS can suspend the app in a gap between sentences, and the orange background-audio indicator is the cost of letting a reader continue while locked. The browser PWA is unchanged.

The service worker is registered only in the browser. The native shell unregisters any worker, so a cached PWA shell cannot intercept the bundled files or hide a deploy from an app that loads from the server.

Paste into the composer works as a normal text paste.

### Build on a Mac

Xcode 27 and this repo. From the repository root:

```sh
pnpm install
pnpm ios:sync     # production web build, then copy dist/ into the Xcode project
pnpm ios:open     # opens apps/web/ios/App/App.xcodeproj
```

`pnpm --filter @readaloud/web ios:sync` and `ios:open` do the same thing. Run `ios:sync` before the first Xcode build. An app that runs its own files needs it again after any web change; an app that loads from the server needs it only when the address, a plugin or the native project changes. Check `server.url` in the generated `capacitor.config.json` to see which one a sync built. The copied web bundle (`apps/web/ios/App/App/public`) and the generated `capacitor.config.json` are gitignored.

The first Xcode build downloads the Capacitor Swift package from `https://github.com/ionic-team/capacitor-swift-pm.git`. That needs a network connection once. Swift packages resolve through the pnpm symlinks in `apps/web/node_modules`.

Then in Xcode:

1. The App target is already set to team `7RRX4APJYW` with automatic signing. If that Apple ID is not signed in yet, add it under Xcode → Settings → Accounts, then confirm the team under the App target → Signing & Capabilities. Xcode creates the provisioning profile.
2. Simulator: choose an iPhone or iPad simulator and press Run.
3. A device: connect the iPhone or iPad, choose it, and press Run. On the device, turn on Developer Mode (Settings → Privacy & Security) and trust the certificate (Settings → General → VPN & Device Management). A free personal-team profile expires after 7 days; press Run again to refresh it.

Version in Xcode is 1.0 (build 1), separate from the web app's package version. The icon and launch screen come from `apps/web/public/icons`.

For parallel worktrees, give each Playwright run separate ports, for example `E2E_PORT=4184 E2E_VOICE_PORT=3987 E2E_OPENAI_PORT=3986 E2E_PHONON_PORT=3985 pnpm test:e2e`. Each run uses temporary server library storage; UI tests isolate their libraries while the shared-library test uses independent browsers against the real HTTP API.

## Shared library

Documents, selected document voices, saved Patois adaptations and summaries, and listening progress are shared by all clients of the same web server through `/api/library/sync`. There are no separate user accounts or private libraries: everyone who can reach that server uses the same library. Keep using the same Tailscale URL on each device.

The server stores the library atomically in `LIBRARY_DATA_DIR/library.json` (default: `apps/web/.readaloud-library` when started from the app directory). The library has no expiry. Back up that directory; use a stable absolute `LIBRARY_DATA_DIR` when switching checkouts. Docker Compose mounts a persistent `library-data` volume.

On first connection, each browser automatically merges its existing documents and listening positions into the server library. Existing IDs are retained; for conflicting edits or positions, the newest `updatedAt` wins, so client clocks should be accurate. Different IDs remain separate documents, even if their text is identical. Deletions are permanent across devices: the server retains tombstones so an offline browser cannot re-import a removed document.

IndexedDB remains the offline copy. Local edits and deletions are committed alongside a persistent outgoing queue, retried after reconnecting, on focus, and every five seconds while the app is visible. The Library shows whether it has synced or is waiting. A fresh device can open a document link after syncing. Downloaded audio, app preferences, usage totals, and cloud-provider preparation queues remain local to each browser. Sync does not interrupt active playback; shared progress is used the next time a document opens.

Every sync also reconciles the cached documents and positions with the server, even after the initial browser import is complete. Local records missing from the server (or newer than its copy) are queued again without changing their timestamps; server deletion tombstones still win. “Synced” requires matching document IDs and an empty outgoing queue. The Library shows the synced document count beside its title, a cloud icon that is the **Sync now** button, and any sync error directly on the page.

Preparation yields to live speech: while a reader or voice preview is sending speech requests through the web server to the same VoiceStudio, background passages pause there, and resume fifteen seconds after the last live request. VoiceStudio runs one GPU worker with a one-deep queue, so this keeps live requests from being refused as busy and keeps two engines from evicting each other from memory.

VoiceStudio preparation jobs and server-rendered audio are discovered through `GET /api/preparations`. Other devices see the same server coverage, machine assignments, and queued work without starting generation or downloading the audio. Playback fetches an existing server clip when needed; **Prepare audio** can download an existing reading for offline use. Cancelling a shared job cancels it on the server. Audio that existed only in another browser's cache is not counted as server-ready. Server audio retains the preparation service's seven-day retention; a locally downloaded copy can outlive it.

When an older preparation skipped clips already cached on one device, that device shares those existing clips to the server in batches of eight per refresh. Leave it open while **Sharing saved audio** is displayed. These uploads use `PUT /api/preparations/:id/audio/:index`, preserve cached audio, and never start synthesis. Other clients discover the newly shared clips on their next refresh.

Run a single Vite dev or preview server per library directory. Static hosting needs an equivalent library API; without it, the app retains local changes and reports that sync is unavailable.

## Playback engine (`apps/web/src/engine`)

- One audio clip per passage (a paragraph, or up to about 60 words of one); about a minute of listening ahead is prefetched (at least two passages, at most two requests at a time), so long paragraphs bank time for runs of short ones; OpenAI and Fish prefetch only the next passage, since they keep up and bill audio a pause or skip never plays. The reader still moves sentence by sentence: each clip's sentence starts are located from its pauses (or from word timings when enabled), clips are level-matched and their edge silences trimmed at the joins. One request per sentence made generative voices shift tone at every sentence; see `planPassages` in `src/lib/segment.ts`.
- Advances with `requestAnimationFrame` on real elapsed time. With audio, `audio.currentTime` is the clock. Without provider timestamps, word timing is estimated at 2.83 words/s × speed.
- Chunks are cached in IndexedDB (`audio` store, keyed by engine + voice + text) so documents replay offline. Positions persist per document (`positions` store) and drive the Library progress rings.
- Saved audio is limited by size. **Settings → Storage → Keep up to** chooses 1, 2, 5, 10 or 20 GB, or Max (1 GB by default); no amount takes more than half of what the browser allows the site, and Max is that half (on iOS 17 and later that is usually many GB). Choosing less than is already saved asks first, then removes the oldest clips straight away. Past the limit the oldest clips are removed and a message says how many. **Settings → Storage** shows how much audio is saved, how much the site uses in all and what the browser allows, and removes the saved audio on request (documents and positions stay). A save the device refuses does not stop playback; the app says once that the device is out of space.
- Browsers may clear a site's storage when the device runs low on space unless the site was granted persistent storage. The app asks for it the first time a reading is prepared, and **Settings → Storage** shows whether it was granted and asks again on request. The browser decides: an installed app or a much-used site is usually granted.
- Provider chain: cache → speech server → browser voice. When the server is unreachable, a banner appears and the browser speech engine reads instead.

## Voices: VoiceStudio

ReadAloud talks to [VoiceStudio](https://github.com/debpalash/VoiceStudio) through its OpenAI-compatible audio API. The browser never contacts VoiceStudio directly: the Vite dev and preview servers proxy `/api/vs/*` to it and inject the API key, so the key stays out of the bundle and only the proxy talks to VoiceStudio.

### 1. Run VoiceStudio and ReadAloud (Docker Compose)

Your user needs access to the Docker socket (`sudo usermod -aG docker $USER`, then log in again). `compose.yaml` defines VoiceStudio (CPU) with its `voicestudio-data` volume, [Phonon](#phonon-voices), and the web app, built and served by `vite preview` with its proxies. It reads settings from `.env` in the repo root (gitignored):

```sh
echo "VOICESTUDIO_API_KEY=$(openssl rand -hex 32)" > .env
# optional: OPENAI_API_KEY=sk-...   FISH_API_KEY=...   VOICESTUDIO_TAG=sha-...   WEB_PORT=4179
docker compose up -d
```

If you already have `apps/web/.env.local`, `ln -s apps/web/.env.local .env` uses it as-is; the variable names match. The app is at http://127.0.0.1:4179 and VoiceStudio at http://127.0.0.1:3900, both on loopback only. Both containers restart with Docker. OpenAI and Fish voices appear when their keys are set. Model names and the default engine (`VITE_DEFAULT_ENGINE`, `VITE_OPENAI_TTS_MODEL`, `VITE_PATOIS_MODEL`, `VITE_FISH_TTS_MODEL`) can also go in `.env`. Provider choices are baked in at build time, so run `docker compose up -d --build` after changing `.env` or pulling new code. To publish on the tailnet, run `tailscale serve --bg --https=<port> http://127.0.0.1:4179`.

#### VoiceStudio on another machine

Cloned and designed voices use OmniVoice, which runs about 10× slower than real time on a laptop CPU. On an Apple Silicon Mac it uses the GPU (MPS); actual speed also depends on passage length, reference encoding, and synthesis steps. ReadAloud requests VoiceStudio's normal 16-step preset. See [Mac preparation tuning](docs/voicestudio-studio.md#mac-preparation-tuning-2026-11-05) for the isolated-worker fixes used on the Mac mini. To use VoiceStudio on such a machine, run its backend there from source with the same API key, and publish it on the tailnet:

```sh
git clone --depth 1 --branch v0.5.7 https://github.com/debpalash/VoiceStudio.git && cd VoiceStudio
uv sync --locked --python 3.11 --managed-python && uv run --no-sync python scripts/setup.py
OMNIVOICE_API_KEY=<VOICESTUDIO_API_KEY> OMNIVOICE_SERVER_MODE=1 .venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 3900
tailscale serve --bg --https=3900 http://127.0.0.1:3900
```

Then set `VOICESTUDIO_REMOTE_URL=https://<machine>.<tailnet>.ts.net:3900` in `.env` and run `docker compose up -d`. The web container uses the remote server as its preferred machine; the local VoiceStudio container can prepare one compatible overflow reading while the remote machine is occupied. For `npm run dev`, set `VOICESTUDIO_URL` to the same address. Each server keeps its own voices and licence acceptances: accept the OmniVoice licences on the remote machine. The local container prepares a reading only when it has the same voice: same profile id, settings and reference audio. Create voices on the remote machine, then copy them all to the local container with `apps/web/scripts/sync-voices.sh [ssh-host]` (it uses `ssh` and `docker`, backs up the local voice database, and never deletes local-only voices). Persona export/import can't be used for this because import assigns a new id. Compose pins the local speech-to-text model to Whisper large-v3 Turbo (`VOICESTUDIO_ASR_MODEL`); install it from the Model Manager.

The volume has a fixed name, so models downloaded by an earlier `docker run -v voicestudio-data:…` carry over. Remove the old container first (`docker rm -f voicestudio`). Compose then warns once that the volume already exists; that is expected.

Open http://127.0.0.1:3900, pick **KittenTTS** in the Model Manager (about 80 MB, runs on any CPU), and let it download. Pin the image with `VOICESTUDIO_TAG=sha-…` in `.env` once it works; the project ships often.

Measured on this laptop (Intel i7, 12 threads, CPU only, KittenTTS warm; the first request after a cold start also downloads the 80 MB model and took about 19 s):

| Sentence | Words | First byte | MP3 size |
|---|---|---|---|
| "Simplicity, simplicity, simplicity!" | 3 | 0.87 s | 60 KB |
| "I went to the woods because I wished to live deliberately." | 11 | 1.2 s | 240 KB (WAV) |
| "The quick brown fox … begin to call." | 22 | 2.3 s | 156 KB |

Generation runs at roughly 3–4× real time, so the prefetch keeps up once playback starts (the numbers above are per sentence; a passage request is a few sentences long). MP3 is the cheapest format; WAV and PCM save nothing on latency. Saved profiles require an active cloning engine; ReadAloud checks this before requesting speech and reports an explicit browser fallback if it is unavailable. KittenTTS cannot clone. Re-measure with `apps/web/scripts/measure-tts.sh`:

```sh
VOICESTUDIO_API_KEY=… apps/web/scripts/measure-tts.sh   # three runs, first-byte and total time; or reads apps/web/.env.local
```

Select the engine without the UI if you prefer:

```sh
set -a; . ./.env; set +a
curl -X POST -H "Authorization: Bearer $VOICESTUDIO_API_KEY" -H "Content-Type: application/json" \
  -d '{"family":"tts","backend_id":"kittentts"}' http://127.0.0.1:3900/engines/select
```

#### Or run it in a local kind cluster

`deploy/kind` runs the same services (VoiceStudio, Phonon and the web app) in a single-node [kind](https://kind.sigs.k8s.io/) cluster (context `kind-readaloud`, namespace `readaloud`). It reads the same root `.env` and replaces Compose: the cluster binds 127.0.0.1:4179 (web) and 127.0.0.1:3900 (VoiceStudio) and mounts the Compose volumes (`readaloud_library-data`, `readaloud_preparation-data`, `voicestudio-data`), so the library, prepared audio, models, and voices carry over unchanged. Both host ports lead to a [Traefik](https://doc.traefik.io/traefik/) ingress controller (namespace `traefik`), and an Ingress routes each port to its app's ClusterIP Service.

Terraform owns all of it in two stages: `deploy/kind/terraform/cluster` creates the kind cluster (ports, mounts, node image) and `deploy/kind/terraform/app` calls the shared `deploy/terraform/modules/readaloud` module for everything in it (Traefik, the Deployments, Services, Ingresses, config and secrets from `.env`). The state lives in `~/.local/state/readaloud/terraform`, outside the repository, so every checkout deploys the same cluster; the app state holds the `.env` secrets.

Set `READALOUD_PUBLIC_URL=https://<machine>.<tailnet>.ts.net:<port>` in `.env` and Terraform also has Tailscale serve the web port at that address (`deploy/kind/terraform/app/public-url.tf`): it runs `tailscale serve` when the address is first set or changes, runs it again if Tailscale has stopped serving it, and refuses an address that names another machine. Each deploy then ends by checking that the address serves the new build, and fails if it does not. The iOS app can be built to load from the same address ([iOS app](#load-the-app-from-the-server)), which makes this deploy the way the phone is updated. Without the setting, Terraform leaves Tailscale alone. `READALOUD_FUNNEL_PORT` also opens the app to the internet through Tailscale Funnel, behind `READALOUD_ACCESS_TOKEN` ([without Tailscale on the phone](#without-tailscale-on-the-phone)).

[Cadence](#cadence) runs in the same cluster, in its own namespace `cadence`: `deploy/kind/terraform/app/cadence.tf` calls the `deploy/terraform/modules/cadence` module (Deployment, Service, Secret and an Ingress for `/cadence` on the web port). With `CADENCE_PUBLIC_URL=https://<machine>.<tailnet>.ts.net:<port>` in `.env`, Tailscale serves that port from `http://127.0.0.1:4179/cadence`, so the address opens Cadence at its root.

```sh
deploy/kind/deploy.sh   # build the web and Cadence images, load them into kind, roll out
kubectl --context kind-readaloud -n readaloud get pods
kubectl --context kind-readaloud -n cadence get pods
kubectl --context kind-readaloud -n readaloud logs deploy/web
kubectl --context kind-readaloud -n traefik logs deploy/traefik   # routing errors, 404s while a pod restarts
deploy/kind/terraform.sh app plan       # what a deploy would change (keeps the running images)
deploy/kind/terraform.sh cluster plan   # cluster changes; applying one recreates the cluster
```

Needs `kind`, `kubectl` and `terraform` (`mise use -g terraform`) on the PATH. The first run stops Compose (volumes are kept), creates the cluster, and loads the 17 GB VoiceStudio image into it, which takes a few minutes; later runs only rebuild and reload the web image. The node container restarts with Docker, like the Compose services did. Each app runs as exactly one pod and updates with `Recreate`: the shared library and the preparation queue are single-process state, so a second web pod would overwrite the first one's files and double-book the speech workers. A deploy therefore still drops the app for a few seconds while the new pod starts. Configuration changes in `.env` restart only the pods that use them. Don't run Compose alongside the cluster. kind cannot change a running cluster, so `deploy.sh` only applies the cluster stage when the cluster is missing and otherwise warns when it has drifted; apply such a change by hand with `deploy/kind/terraform.sh cluster apply`. To go back to Compose, `deploy/kind/terraform.sh cluster destroy` (the volumes stay) and `docker compose up -d`.

**Existing kind cluster cutover:** the kind provider cannot import a cluster created by the old YAML scripts. Deploy stops if that cluster exists without Terraform state. Schedule downtime, back up the Docker volumes, run `kind delete cluster --name readaloud`, then run `deploy/kind/deploy.sh` to recreate it under Terraform. Deleting the kind node keeps the named Docker volumes, but loading VoiceStudio and starting its models takes several minutes. Do not remove the volumes or use `docker compose down -v`. If Terraform previously managed the cluster, restore its state backup instead of treating it as a fresh migration.

The Omarchy `readaloud` cluster completed this cutover on 6 Nov 2026. Terraform now owns its cluster and app resources; the original Docker volumes remain mounted, and the pre-cutover backups are kept outside the repository under `~/.local/state/readaloud/backups`. The AWS target below remains unprovisioned.

#### Or host it privately on AWS

`deploy/aws` runs the same web app and Traefik module on one EC2 host with k3s. VoiceStudio stays on the Mac mini (or another tailnet machine); the only speech model on EC2 is [Phonon](#phonon-voices), which runs on the host's CPU. Access is through Tailscale Serve at `https://readaloud-aws.tail1b9428.ts.net`. The AWS security group admits only Tailscale's UDP port; HTTP, SSH and the Kubernetes API have no public inbound rule. Tailnet policy controls who can reach the app, the API on TCP 6443, and the remote VoiceStudio.

Terraform has two independent stages:

- `deploy/aws/terraform/infra`: a VPC, public subnet with outbound internet, EC2 (`t3a.medium`, amd64), ECR, IAM, an encrypted 10 GB EBS data volume, and seven daily snapshots. The 30 GB root disk is disposable. The data disk holds the library, preparations, k3s state, and Tailscale identity.
- `deploy/aws/terraform/app`: the shared Kubernetes module, with the web app, Phonon and Traefik. The host pulls the Phonon image from ghcr.io and the model from Hugging Face on first start. A [CoreDNS zone override](https://docs.k3s.io/advanced#coredns-custom-configuration-imports) forwards tailnet DNS to Tailscale so the web pod can find the Mac; ordinary DNS uses the [VPC resolver](https://docs.aws.amazon.com/vpc/latest/userguide/AmazonDNS-concepts.html). ECR pulls use the instance role through a [kubelet credential provider](https://kubernetes.io/docs/tasks/administer-cluster/kubelet-credential-provider/); there is no expiring registry password to renew manually.

Prerequisites: Docker with Compose, Terraform, `kubectl`, AWS CLI v2 with a working profile or SSO session, and Tailscale on the deployment machine. AWS credentials need permission to manage the resources above, pass the instance and backup roles, push to ECR, and use SSM Run Command. Enable MagicDNS and HTTPS certificates in the tailnet; its policy must permit the AWS host to reach VoiceStudio and this machine to reach the host's Kubernetes API. A first-boot Tailscale auth key must be approved for the intended tailnet and any required tags.

Put the server settings in the root `.env`, as for kind. At minimum:

```sh
VOICESTUDIO_REMOTE_URL=https://andrews-mac-mini.tail1b9428.ts.net:3900
VOICESTUDIO_API_KEY=<the remote server's key>
# Optional second remote server; AWS does not invent a local fallback.
# VOICESTUDIO_SECONDARY_REMOTE_URL=https://another-host.example.ts.net:3900
```

Create the infrastructure, then deploy the app:

```sh
aws sso login --profile your-profile
export AWS_PROFILE=your-profile
aws sts get-caller-identity

# Read a first-boot key without placing it in shell history.
read -rsp 'Tailscale auth key: ' TF_VAR_tailscale_auth_key; echo
export TF_VAR_tailscale_auth_key
deploy/aws/terraform.sh infra plan
deploy/aws/terraform.sh infra apply
unset TF_VAR_tailscale_auth_key

deploy/aws/deploy.sh
```

The first deploy waits for SSM and cloud-init, fetches the admin kubeconfig through SSM into `~/.kube/readaloud-aws.yaml` (mode 600), builds and pushes a uniquely tagged image, and waits for the pods to roll out. It leaves the default kubectl context alone. The first deployment starts with an empty cloud library; local Docker volumes are not uploaded. Existing library and prepared audio require a separate data migration while their writers are stopped.

Infrastructure defaults to `us-east-1`. To override region, hostname, tailnet, instance type, or data disk size, export the corresponding `TF_VAR_*` values consistently for infrastructure commands, for example `TF_VAR_region=us-west-2`. The image build is for amd64; use an x86 instance. App settings still come from `.env`. Later deployments are simply `deploy/aws/deploy.sh`; merging locally continues to deploy kind through the existing hook.

```sh
deploy/aws/terraform.sh infra output -raw url
deploy/aws/terraform.sh infra plan
deploy/aws/terraform.sh app plan   # keeps the image currently running
kubectl --kubeconfig ~/.kube/readaloud-aws.yaml -n readaloud get pods
kubectl --kubeconfig ~/.kube/readaloud-aws.yaml -n readaloud logs deploy/web
kubectl --kubeconfig ~/.kube/readaloud-aws.yaml -n traefik logs deploy/traefik
```

For bootstrap failures, inspect `/var/log/readaloud-setup.log` and `cloud-init status --long` in an SSM session (`aws ssm start-session --target <instance_id>`; interactive sessions also need the Session Manager plugin). Infrastructure apply returning successfully means EC2 was created; it does not certify that cloud-init finished. No AWS resources are created by validation alone.

State lives in `~/.local/state/readaloud/aws`, with providers cached under `~/.cache/readaloud-aws/terraform`. Keep a protected backup of both Terraform states: the app state contains API keys, and infrastructure state and EC2 user data contain the first-boot Tailscale key. Revoke that join key after the machine joins; its persisted identity handles later boots. EBS snapshots contain private app data and the cluster and tailnet identities, and are crash-consistent rather than an application-level backup. Never boot a restored copy alongside the original host with the same identities.

AMI and user-data edits intentionally do not replace a running instance. To apply them, review `deploy/aws/terraform.sh infra plan -replace=aws_instance.host`, then apply with the same flag. This causes downtime, keeps the data disk, and reuses its Tailscale and k3s identities. The services require the data mount before starting. To refresh an expired or replaced cluster's local admin certificate, remove `~/.kube/readaloud-aws.yaml`; the next app command fetches it again. A complete loss of the data disk requires restoring a snapshot and recovering the Terraform state, not just replacing EC2.

The data volume has `prevent_destroy`, so `infra destroy` is deliberately blocked until that protection is explicitly reviewed and removed. To retire the deployment, destroy the app stage first, then review infrastructure removal and backup retention. EC2, EBS, snapshots, ECR and the public IPv4 address incur AWS charges while present.

Vercel is not a deployment target yet. The current server uses writable local files and an in-memory preparation queue. Hosting the complete app there requires moving the library and audio to durable storage, the queue to a durable worker, and the Vite middleware to functions; its access to the private VoiceStudio also needs a deliberate network design. Deploying the static frontend alone would omit those server features.

### 2. Develop against it

To run the app with `npm run dev` against the Compose VoiceStudio, create `apps/web/.env.local` with the same key:

```sh
VITE_API_BASE=/api/vs
VITE_TTS_PROVIDER=openai
VITE_DEFAULT_ENGINE=kittentts
VOICESTUDIO_URL=http://127.0.0.1:3900
VOICESTUDIO_API_KEY=<VOICESTUDIO_API_KEY from .env>
```

Then `npm run dev`. The Voices page lists KittenTTS's eight presets plus any cloned or designed profiles; Settings → Engine lists what the server reports.

### Studio

Open **Studio** to clone a voice, design one from a description, browse VoiceStudio’s designed-voice gallery, dictate, transcribe files, or dub a video. The required model terms can be reviewed and accepted in Studio. See [Studio setup and verification](docs/voicestudio-studio.md) for API details and the remaining live-render verification gate.

### OpenAI voices (the ChatGPT voices)

The same adapter talks to OpenAI's speech endpoint. Add to `apps/web/.env.local`:

```sh
VITE_OPENAI_BASE=/api/oa
VITE_OPENAI_TTS_MODEL=gpt-4o-mini-tts   # or tts-1 / tts-1-hd
OPENAI_API_KEY=sk-...                     # read by the proxy only
```

The Voices page then lists Alloy, Ash, Ballad, Coral, Echo, Fable, Nova, Onyx, Sage, Shimmer and Verse. Each voice carries its own engine, so OpenAI voices go to `/api/oa`, Phonon voices to `/api/phonon` and VoiceStudio voices to `/api/vs`; Settings → Engine selects VoiceStudio’s active engine for saved profiles or enables the browser-voice override. OpenAI requests are not serialized (it handles concurrency); clips are still cached at 1×. Settings → API usage & spending shows monthly requests, reported input/audio output tokens, and list-price cost estimates. GPT-4o mini TTS requests use speech events to retain reported usage; binary-only compatible servers remain playable, with tokens and cost marked unavailable. Every gpt-4o-mini-tts request also carries a fixed `instructions` line asking for one steady delivery, so passages match each other. Every passage sent to an OpenAI voice leaves the machine; VoiceStudio keeps everything local.

### Phonon voices

[Phonon](https://huggingface.co/gradium/phonon-31m-en) is Gradium's small English speech model. It runs on the CPU in its own server ([`ptts-openai-server`](https://github.com/gradium-ai/xn-ptts), Apache 2.0 weights), so it needs no GPU and nothing leaves the machine. On its own the server starts a thread per CPU for each clip, and the idle ones spin: on this laptop (i7-1355U, 12 threads) one clip kept about 9 cores busy and played back 5.2× faster than real time. With `RAYON_NUM_THREADS=1` the same clip renders at 7.7× on 1.5 cores, so the deployments run it single-threaded and get more speed from several clips at once instead: measured on real passages, two at once reach 10.7× on 3.2 cores, three 11.3× on 4.3, four 12.5× on 5.7, and six only 13.2× on 7.7. The server answers 429 to a request beyond `PTTS_MAX_CONCURRENT_REQUESTS` (default 1); the deployments set it to the number of preparation slots plus one, so someone listening is never refused, and cap the server at four CPUs.

Docker Compose and the kind and AWS deployments run it beside the web app and show its voices without further settings: Compose adds a `phonon` service (loopback port 8880, `PHONON_TAG` picks the image version), and each cluster adds a `phonon` pod that only the web pod can reach. The model, about 65 MB, is downloaded from Hugging Face on first start. For `npm run dev`, start the server and point the app at it in `apps/web/.env.local`:

```sh
docker run --rm -p 127.0.0.1:8880:8880 -e PTTS_LANG=en -e PTTS_QUANT=q8 ghcr.io/gradium-ai/ptts-openai-server:0.7.0
```

```sh
VITE_PHONON_BASE=/api/phonon
PHONON_URL=http://127.0.0.1:8880
```

The Voices page lists the 37 voices the server offers under **Phonon**: 12 American, 13 British and 12 character voices. The list follows the server, so a voice added there appears after a reload, and a saved document keeps its voice if the server later drops it. The proxy at `/api/phonon` forwards only the voice list and speech generation, and the server needs no key. Easton, the fastest-speaking Phonon voice, is the app's default voice until you pick another; a deployment without Phonon defaults to KittenTTS's Bella on VoiceStudio.

Phonon speaks the same OpenAI-style `POST /v1/audio/speech` as VoiceStudio and returns MP3. Each device sends it one request at a time, on a queue separate from VoiceStudio's, and asks again when another device's clip is in progress. About a minute is generated ahead as for other free voices, and clips are cached with the model name. **Prepare audio** and Library preparation run on the web server as for VoiceStudio voices: the Phonon server is a preparation machine of its own (shown as **Phonon** in the queue) that takes Phonon readings and nothing else, two whole readings at a time (`PHONON_PREPARATION_SLOTS`, default 1 for a server left at its own settings; the deployments set 2), and pauses while someone is listening to a Phonon voice. The audio is kept on the server and shared with every device. English only: other languages are read with English pronunciation.

Preparation gives way to the rest of the computer. A speech server reached by a bare service name or a loopback address (Phonon and the in-cluster VoiceStudio, not the Mac) shares the web server's computer, so before each passage the web server reads Linux's CPU pressure (`/proc/pressure/cpu`, the share of the last ten seconds in which some program waited for a CPU). Above 10% it gives up one preparation slot per ten-second check, and below 2% it takes one back; between the two it holds. The highest-ranked readings keep the slots that remain, and the queue shows the others as **Paused while this computer is busy**. On this laptop the figure stays near 0 with 6 busy threads, about 2 with 12, and about 20 with 16, so preparation only steps back once the CPU is oversubscribed. `PREPARATION_PRESSURE_HIGH`, `PREPARATION_PRESSURE_LOW` and `PREPARATION_PRESSURE_INTERVAL_MS` change the thresholds and the check interval; without pressure information (macOS, older kernels) nothing is held. The in-cluster VoiceStudio, overflow for the Mac, is capped at two CPUs, and Torch, its math libraries and its worker pool run on two threads (`voicestudio_cpus`).

### Fish Audio voices

Add to the ignored `apps/web/.env.local` and restart Vite (rebuild for preview):

```sh
VITE_FISH_BASE=/api/fish
VITE_FISH_TTS_MODEL=s2.1-pro
FISH_API_KEY=<your Fish Audio API key>
```

The key is read only by the server proxy; never put it in a `VITE_` variable or the browser's Settings API-key field. Keep `.env.local` private (`chmod 600 apps/web/.env.local`). The proxy allows voice catalogue reads and speech generation only. Static hosting needs an equivalent backend proxy; Vite dev and preview include it.

Choose a voice tagged **Fish Audio** on the Voices page. Sarah, **Jamaican English**, and **Jamaican Patois** are always included when Fish is enabled, alongside up to 12 English voices from Fish's catalogue. A failed refresh displays a retry action and keeps the existing voices available. Saved Fish voice IDs remain playable even if they fall outside the current catalogue page.

Jamaican English uses Fish's [Jamaican Accent Male](https://fish.audio/m/d7988a7138db47cc8a4876a36625dff6/) to read the original wording. **Jamaican Patois rewrites English into Jamaican Patois**, then reads the adaptation with [Jamaican Patois Male](https://fish.audio/m/0724e14ccf884007a641908722575fdf/). Use **Preview** to audition each voice, then select it globally or for an individual document.

Patois rewriting requires `VITE_OPENAI_BASE=/api/oa` and the server-side `OPENAI_API_KEY` above. It uses `gpt-4.1-mini` by default (`VITE_PATOIS_MODEL` overrides it) through the existing OpenAI proxy. Source text is sent to OpenAI in bounded chunks; adapted text goes to Fish. Text-model token charges are separate from the speech-character estimates in Settings. The reader displays and highlights the adapted text. The original and completed adaptation are stored together on this device, so repeat listening reuses the rewrite; switching to another voice restores the original. Positions reset when changing between original and adapted text. Failed, cancelled, refused, or truncated rewrites do not start speech or replace the original. The preparation banner offers cancel and retry. Adaptation quality still benefits from a fluent speaker's review.

Fish uses [`POST /v1/tts`](https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech) with the voice's `reference_id` and returns MP3 audio. Passage prefetch, playback speed, cache, and character usage work as before. Fish caches include the selected model, and cloud requests run independently of the local worker queue. Changing voices retries the connection after an offline fallback. Word highlighting uses estimated timing unless the existing optional VoiceStudio alignment is enabled.

`s2.1-pro` requires API credit; an insufficient-credit response is shown without marking all providers offline. Other models can be selected using `VITE_FISH_TTS_MODEL`; consult Fish's current model documentation before changing it. Text read with a Fish voice is sent to Fish Audio. Leave `VITE_FISH_BASE` empty to hide this provider.

### API usage & spending

Settings groups speech usage by provider and model, with monthly history and a daily spend chart. Only completed generations are recorded, including prefetch; cached playback and browser voices add no usage. OpenAI GPT-4o mini TTS uses provider-reported input and audio output tokens (almost all of the cost is audio output); TTS-1 uses Unicode character counts, and Fish uses UTF-8 bytes. Prices are snapshots of list rates checked November 5, 2026 ([OpenAI](https://developers.openai.com/api/docs/models/gpt-4o-mini-tts), [TTS-1](https://developers.openai.com/api/docs/models/tts-1), [TTS-1 HD](https://developers.openai.com/api/docs/models/tts-1-hd), [Fish Audio](https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits)). Unknown models or missing usage show unavailable costs rather than a guessed rate.

To spend less on OpenAI, set **Settings → OpenAI model** to **Standard** (`tts-1`, about a third less per character). It ignores the narration prompt, so delivery can vary between passages; accent voices stay on the steady model. Clips cached sentence by sentence before passages existed are joined into a passage locally instead of being generated again. The player menu offers **Prepare audio** for VoiceStudio voices; the Library also allows explicit preparation of paid voices, with a note that this bills uncached audio for the whole document in each voice.

Daily aggregates live in `readaloud:usage` in this browser's local storage. They contain no API keys, document text, or audio. Keys used with the same provider share totals; other devices, apps, Studio operations (including dubbing/transcription), hosting costs, tax, and credits are excluded. Failed/interrupted requests may still incur provider charges. Account links lead to actual billing information. Clearing site data clears history. Existing character counters migrate with their original month; their missing model, token, and cost data stays unavailable. Estimates are saved when generated so changing a model or rate does not reprice history.

### Slow engines (cloned voices on CPU)

Audio is prepared only when you ask. Opening or listening to a reading, from Compose, the clipboard, or a book's chapters, generates just the passages being played. To prepare a whole VoiceStudio or Phonon reading, choose **Prepare audio** in the player menu, or use the Library's **Prepare** actions. The player shows preparation progress; use **Stop preparing** in its menu to cancel.

The Library shows listening progress and a separate preparation ring for each cached voice, in both list and card views. Coverage comes from audio saved on this device and follows the selected speech model; clearing or evicting cached audio reduces it. Select documents, choose **Prepare selected**, and check one or more voices to queue every document/voice combination. Each document also has a **Prepare audio** action. VoiceStudio prepares one whole reading per machine, finishing it before starting the next voice on that machine. With only the primary configured, local readings run one at a time. The Mac mini is the preferred machine: new readings always go there whenever its single preparation slot is free. With a compatible secondary configured, Omarchy can run one overflow reading while the Mac is occupied, and the rest wait in the server queue. Each machine runs at most one preparing reading at a time, and a busy Mac takes its next queued reading as soon as its current one finishes. When the Mac frees up, it takes the oldest reading in a voice that only it has before readings Omarchy could also prepare, so those can run on Omarchy in the meantime. The queue shows the actual machine name, waiting readings (with the machine a reading is waiting for when only one can prepare it), and audio being saved on this device. Phonon readings wait for the Phonon server instead, which prepares two at a time alongside the VoiceStudio machines. This device hands the server up to 20 readings at a time. A reading leaves that count as soon as the server has made it and waits to be saved onto this device, two readings at a time, so the server keeps working while audio downloads. A download that stalls, as on a phone that went to sleep, gives up after 30 seconds and is retried. OpenAI and Fish keep independent pools of up to three readings each, generated from this device. The queue is saved on this device: reopening or refreshing the app resumes interrupted and queued readings with their original voices and model settings, reusing completed audio. Cached audio downloads bypass synthesis. Identical readings share server work, and cancelling one keeps that work running while another reading still needs it. Active VoiceStudio and Phonon readings render on the server while the app is inactive; keep the tab open to advance through queued readings or prepare paid voices. Saved audio is reused on subsequent preparations. Preparing voices does not change the document's listening voice or saved position. Browser speech is live and cannot be prepared.

Cloning engines such as OmniVoice are built for a GPU. On a CPU they can take ten times longer to generate a passage than to play it, so the reader pauses between passages while the next one renders (the player's spinner shows the wait). The app detects this and points to **Prepare audio** in the player menu (offered for VoiceStudio voices only). This submits the whole document to the web server as one background job, starting at the current passage and wrapping around. Rendering continues when the phone switches apps, locks, or closes the page. Progress reconnects when the reading is reopened, and playback reuses completed audio. **Stop preparing** cancels the remaining passages; a passage already rendering can finish.

To prepare on the Mac and Omarchy together, keep `VOICESTUDIO_URL` pointing to the Mac and set these server-side values for dev/preview:

```ini
VOICESTUDIO_NAME=Mac
VOICESTUDIO_SECONDARY_URL=http://127.0.0.1:3900
VOICESTUDIO_SECONDARY_NAME=Omarchy
```

The secondary uses `VOICESTUDIO_API_KEY` unless `VOICESTUDIO_SECONDARY_API_KEY` is set. Compose automatically uses `http://voicestudio:3900` as the secondary when `VOICESTUDIO_REMOTE_URL` selects a remote primary; `VOICESTUDIO_SECONDARY_REMOTE_URL` overrides that container address. Restart the web server after changing these values. The secondary must have the same engine and voice: saved designs are compared by recipe and seed; clones also require identical reference audio. Missing, changed, unavailable, or incompatible voices stay queued for the primary. No profiles are copied and no engine is changed automatically. The CPU machine can take substantially longer than the Mac; it handles its own reading without sharing the Mac's inference time. Jobs retain their assigned machine when the web server restarts, and cancellation releases a busy machine after its current passage finishes.

The kind deployment's in-cluster VoiceStudio uses up to 6 GiB. Set `VOICESTUDIO_REPLICAS=0` in the root `.env` to keep it stopped on a machine short of memory; readings that only Omarchy could take then wait for the Mac. `1`, the default, runs it.

Jobs, source passages, and generated audio are stored on the web server in `PREPARATION_DATA_DIR` (default: `apps/web/.readaloud-preparations` when launched from the app directory). Compose mounts a persistent `preparation-data` volume there. Running jobs resume after a web-server restart and wait for VoiceStudio to reconnect if it is also restarting. Temporary connection failures during submission or audio downloads retry automatically; cancelled and failed readings stay stopped. Files older than seven days are removed at startup. The browser downloads completed clips into IndexedDB when active again, so offline playback is ready after the app reports **Audio prepared**. Previously cached passages need no new generation. Background preparation requires the built-in `/api/vs` connection and the Vite dev or preview server; static hosting needs the equivalent job API. The player menu does not offer whole-document preparation for OpenAI or Fish; the Library offers it explicitly with its billing notice. For live reading choose a KittenTTS voice (CPU-native, faster than real time) or an OpenAI voice.

### Without VoiceStudio

`LIVE=1 pnpm test:e2e` runs the `@live` specs against a real server (URL and key from `.env.local`) and prints the measured first-sentence latency. Without the flag, `tests/stub-voicestudio.mjs` imitates the API (bearer check, two cloned profiles, sine-tone audio, word timings). Playwright starts it automatically. To develop against it:

```sh
node apps/web/tests/stub-voicestudio.mjs 3999 test-key &
VOICESTUDIO_URL=http://127.0.0.1:3999 VOICESTUDIO_API_KEY=test-key VITE_API_BASE=/api/vs npm run dev
```

### Word timings (optional)

The speech endpoint returns audio only, so the word underline is estimated. Settings → Playback → **Word timings from the server** sends each synthesized passage to `/v1/audio/transcriptions` (`verbose_json`, word granularity) and uses the result when every word aligns; the timings then also fix the sentence starts inside the clip. It costs one extra request per passage and is off by default.

### Legacy contract

With `VITE_TTS_PROVIDER=readaloud` the app instead calls `POST {VITE_API_BASE}/tts` with `{ text, voice, provider, format: "mp3" }` and accepts `audio/mpeg` (optional `X-Duration`, `X-Word-Timings` headers) or JSON `{ audio: <base64>, mime, duration, words }`. `POST /auth/magic-link` and `GET /auth/google` back the Auth screen in either mode.

## Article summaries

The Reader's **Summarize** button (sparkles, in the header) asks an LLM for a plain-prose summary of about 200 words and shows it above the text. Summaries are saved on the document and shared through library sync, so each article is summarized once; editing the text marks the summary out of date. The panel stays open across documents until you hide it, but only the button or **Summarize** starts a request. **Listen** reads the summary with the document's voice: the Reader shows and highlights the summary instead of the text, and **Read the full article** switches back. Summary audio is cached and can be prepared like any reading; listening to it leaves the article's saved place and read count untouched, and summaries are read as written (the Jamaican Patois voice reads the summary without adapting it).

It uses [OpenCode Go](https://opencode.ai/docs/go/). Paste your Go API key in **Settings → Summaries** (it is the `key` under `opencode-go` in `~/.local/share/opencode/auth.json`). The server checks it with OpenCode, then saves it as `llm.json` (mode 600) in `LIBRARY_DATA_DIR`, so Compose keeps it in the library volume. The browser only ever sees its last four characters. A saved key takes precedence over the optional server-side `LLM_API_KEY`; **Remove** falls back to it. `LLM_URL` (default `https://opencode.ai/zen/go`) points at any OpenAI-compatible base, e.g. `https://opencode.ai/zen` for pay-as-you-go Zen. Anyone who can reach the server can replace or remove the key, as with the shared library.

`/api/llm` forwards `POST /v1/chat/completions` for text and `POST /v1/responses` for image descriptions, adding the key, a `readaloud` user agent, and a per-document `x-opencode-session`, which Go requires. Settings → Summaries picks the model:

- **Muse Spark** (`muse-spark-1.3-contributor`, default): about 20 s and about $0.002 of Go allowance for a 15,000-word essay. Go only serves it once **Allow paid endpoints that train on request data** is on in the OpenCode console, so the article text may be used for training.
- **GLM 5.3** (`glm-5.3`): about a minute and about $0.20 for the same essay, against GLM 5.3's $15 monthly Go limit (shared with any coding use).

Go is designed for coding agents and OpenCode monitors its traffic for abuse. Occasional summaries are light, but if that is a concern, point `LLM_URL` at Zen and pay per token. Article text is sent to OpenCode and the model provider.

## Code in readings

Code blocks are narrated as short explanations instead of source code. Fenced Markdown, indented code, imported HTML `<pre>` blocks, and recognizable unfenced snippets are detected before sentence splitting. The reader shows an explanation card with expandable original code. Both live speech (including browser voices) and prepared/downloaded audio use the same narration.

When a summary connection is configured, opening or preparing a reading generates explanations with the model in **Settings → Summaries**. Code and a small amount of surrounding context are sent to that provider. Explanations are saved with the document and shared across voices and devices; changing a block invalidates its explanation. If the service is unavailable, the output is unusable, or an example exceeds the request limits, narration announces that the code is being skipped and continues. Raw code is never used as the fallback for a detected block. Unformatted text without recognizable code syntax may still be treated as prose; retain code fences when pasting.

Older saved positions in documents containing code restart at the beginning once, because code blocks now occupy a single seek target. Subsequent positions resume normally.

## Images and diagrams in readings

Article fetching preserves meaningful images, responsive/lazy image sources, figure captions, alt text, and inline SVG diagrams in reading order. Relative URLs are resolved against the article URL. Decorative images and tiny tracking pixels are omitted. Markdown image links are preserved too. Each visual gets one spoken explanation and an expandable **View image** or **View diagram** card. Image addresses and SVG markup are never narrated.

Opening or preparing a reading uses the saved **Settings → Summaries** connection to describe its visuals. Images use Muse Spark through the Responses API, independently of the text-summary model; set `VITE_VISUAL_MODEL` at build time to use another vision-capable Responses model on your `LLM_URL`. The provider receives the image URL (or rasterized inline diagram), caption, alt text, and nearby article context. Inline SVG is rendered as an inert image and converted to PNG for vision. Descriptions focus on a picture's subject, a diagram's relationships, or a chart's main trend, rather than reading every label.

Descriptions are saved and synced with the document, reused across voices, and used by live, browser, prepared, and downloaded audio. If vision is unavailable, the reader explicitly uses the article's caption or alt text; without either, it announces the unavailable description and continues. Broken images never stop the article. Up to eight uncached visuals are described per opening, two at a time, with a one-minute overall deadline; remaining visuals use article metadata. Previously saved descriptions remain available offline, though remote images themselves may not.

This applies to new imports. Re-import older articles whose images were already stripped. Fetching cannot recover diagrams drawn only by page JavaScript or canvas, and a provider may not be able to load protected or unsupported image URLs. Inline SVG requires a browser with canvas support. Large embedded visuals are bounded to keep the shared library small. Old positions in documents with newly recognized visual blocks restart once because sentence indices changed.
## Article covers

Every article gets a cover, as an EPUB has one, and every section under a heading gets its own, nested sections included. The Reader opens on the article's cover and shows each section's cover straight before its heading; the Library lists each article by its cover. An article with no headings has one cover. A heading that repeats the title is the article itself, and a heading with nothing under it gets no cover, because there is nothing to draw from.

A cover is the title set in type over a pen-and-ink illustration with one detail in cobalt blue. The illustration has no lettering: the app sets the words, so a title is never misspelled and a screen reader gets the heading as text and the art's description as its alt text. The art follows the `arc-article-to-images` skill's field-notes style.

Covers are made by the server, in the background. GPT-6.2 Sol draws each cover as SVG through Codex using the server’s ChatGPT subscription login. When that login is missing or the ChatGPT usage limit is reached, and when the OpenAI image API has no credits or is over its limit, the cover is drawn by Kimi K3.1 Pro at high reasoning effort on the Go subscription, using the **Settings → Summaries** key. Without that key the queue waits. For local development, use `codex login` with ChatGPT. The web container includes Codex and keeps its login on the private library volume. For the kind deployment, sign in with `kubectl --context kind-readaloud -n readaloud exec -it deploy/web -- codex login --device-auth`. Set `COVER_ARTIST=opencode` to use the Go subscription and the **Settings → Summaries** key for drawing. The server never serves the model's SVG as written: it keeps only plain drawing elements in the cover's two inks, and serves the file so that, opened on its own, it can run and load nothing. `COVER_ARTIST=openai` draws with OpenAI's image model instead, billed per picture to the `OPENAI_API_KEY` the avatars use (`gpt-image-2`, low quality, 1024×1024, kept as WebP at about 150 KB). A document gets them when it is added to the library, from any device or by a book import; one from before this feature gets them the first time it is opened. First the summaries' text model (the **Settings → Summaries** key) is asked once per article what each cover should show, so every section gets a different object drawn from its own text; without that key each cover is drawn from its text alone. Then the art is drawn one piece at a time, article covers before sections. Reading never waits: a cover shows its title at once and the art when it arrives.

Art is kept under a fingerprint of the text it was drawn from. Editing one section redraws that section and the article's cover and nothing else; importing the same article again, on any device, reuses all of it. A request that fails is shown on the cover with **Draw again**; one cut off by a restart waits for that too, since it may already have been billed. Rate limits and server errors are retried twice. When the drawing service turns every cover away (no credits, no key, or a usage limit that outlasts the retries) nothing is marked failed: the queue stands still, each cover says why (**Paused · no credits**, **Paused · no model key**), one cover tries again every minute or so, and the rest follow once it goes through. `COVER_DAILY_LIMIT` (200 by default) caps new section art in any 24 hours and `COVER_ARTICLE_DAILY_LIMIT` (20) caps article covers on their own, so a backlog of sections never holds a new import's cover; what is queued beyond a limit waits. Set `COVERS=off` to make none. **Settings → Covers** hides them on one device without stopping the server making them.

The summaries provider receives the title, headings and section excerpts to choose a subject. The drawing provider receives the illustration brief and source excerpts. Code and pictures are left out. Covers and their art are kept in `LIBRARY_DATA_DIR/covers`, with the prompt each piece was drawn from beside it. Deleting a document keeps its art for reuse. [docs/design/article-covers.md](docs/design/article-covers.md) has the API, the storage layout and how the service is built on Effect.

## Videos on X

A post on X that has a video opens with the post's words and the video's poster frame, and the Reader offers to **Transcribe** it. What is said in the video is then added to the document under a "Transcript" heading, after the post's own words, where it is read, summarized and prepared like any other text. The offer also appears on posts already in the Library, and goes away once the transcript is in. A post that is only a video now opens too.

The server does the work (`/api/transcribe?url=<post>`, `vite.transcribe.ts`): `GET` reports where a video stands and `POST` starts on it. The Reader asks every two seconds, so a phone that sleeps or changes networks picks the result up when it comes back.

1. FxTwitter names the video's files. The smallest MP4 is downloaded from `video.twimg.com`, the only host a video is ever fetched from, and piped through ffmpeg, which keeps the sound as 16 kHz mono samples in a temporary file. ffmpeg itself never opens a network address.
2. The sound goes to VoiceStudio's `/transcribe` in `fast` mode, five minutes at a time. One request for a whole video would outlast VoiceStudio's five-minute limit on a transcription. Each piece's last sentence is dropped and heard again at the start of the next piece, so no word is cut in two where pieces meet.
3. Sentences are gathered into paragraphs at the speaker's pauses, or after about 900 characters when there are none.
4. The result is kept in `LIBRARY_DATA_DIR/transcripts/<post id>.json`, so a post is transcribed once however many times it is imported. Nothing removes it when the document is deleted.

On the Mac mini (MLX Whisper Turbo) a 36-minute talk took 81 seconds, measured on 2026-11-17; a CPU-only VoiceStudio is several times slower. One video is transcribed at a time. Between pieces a transcription waits for anyone listening through the same VoiceStudio, and background audio preparation stands aside until it is done. A busy VoiceStudio (HTTP 429) is asked again for about ten minutes before the transcription fails with **Retry**. A transcription in progress does not survive a restart of the web server; the Reader says so and offers **Retry**.

- Only posts on X, and only the first video of a post. Silent loops (GIFs) are not offered. Videos longer than four hours are refused.
- The words are as Whisper heard them: names and jargon can be wrong, speakers are not told apart, and nothing is corrected or rewritten afterwards.
- The server needs ffmpeg. The Docker image carries a static build; elsewhere it is found on `PATH`, or at `FFMPEG_PATH`. Without it no video is offered.
- The app needs its server for this, so an iOS build that runs its own files gets no offer.

## Books

A book published as a website, one page per chapter, is read as a book rather than as a pile of articles. When a fetched page lists its chapters in order, the Reader offers to add them: paste the contents page and the chapters take its place, or paste any chapter and the others join it. Each chapter is its own document, so it keeps its own position, voice, prepared audio and summary.

The Library shows the book as one row with how many chapters are read and how long the whole book is; open it for the chapters in order, press play to continue at the first unfinished one, or prepare audio for all of them at once. A lone chapter stays an ordinary row that names its book. In the Reader a chapter says where it sits ("Chapter 8 of 27"), links to the chapters either side at the foot of the text, and points to the next one when it finishes. A book with chapters missing can fetch them later, from its Library row or from any of its chapters.

The web server adds the chapters, not the browser (`vite.books.ts`, `/api/books/import`): it fetches three at a time, each off its own page alone, and saves each straight into the shared library, so they keep arriving with the app closed or the phone locked. Library sync brings them to every device. The app shows how far the import has got, picking it up again when it is reopened. An import the server was running when it restarted stops there; add the rest from the Library. A book from a file or the Internet Archive already has every chapter's text, so it goes in at once, in the browser.

Detection (`src/lib/book.ts`) looks for a run of same-site links numbered 1, 2, 3… in their text or addresses, anywhere on the page including its navigation, and needs one more sign that it is a contents list: numbered addresses, "Chapter"-style labels, a `rel="next"`/`rel="prev"` link into the run, or a navigation or contents container. The page is a chapter when it is in the run and the contents page when the run sits beneath its address. Every page of a book yields the same book id (from the first chapter's address), so chapters imported at different times or on different devices still meet. Sites that number chapters only with CSS, or that list them only after running JavaScript, are not detected.

### Courses

A course page is read the same way, with lectures for chapters. When a page links a numbered series of PDFs, one per lecture (`slides/lecture01.pdf`, `lec3.pdf`, `05-trees.pdf`), the Reader offers to add them as a shelf: paste the course page and its decks take its place, in order, each read as [a slide deck](#pdfs). The files can be kept on another site than the page, and a number may be skipped (a lecture with no slides).

- A lecture is named by its row of the schedule, since its link usually says only "Slides": an element whose class says title or topic, then a heading or bold text, then the first text in the row that is not a date, a number or a label. A link that names its lecture ("Lecture 3: Trees") is used as written. Failing all of those it is "Lecture N".
- The course is named by the page's main heading.
- A course posts lectures as it runs, so its Library row has **Check for new lectures**. This reads the course page again, adds the decks that have appeared, and renumbers the ones already shelved if the list has shifted. Each lecture remembers the course page for this, because a PDF cannot list its siblings.
- A series is a course when its files or folder say so (`lecture`, `lec`, `slides`, `week`, `class`, `session`); numbered `chapter` or `part` PDFs make a book with chapters.

Lectures are numbered by their place among the decks that exist, so the deck after a skipped lecture is "Lecture 14" even if its file is `lecture15.pdf`. Only PDFs are followed: recordings, readings and PowerPoint files are left on the course page.

### Books from the Internet Archive

Paste a link to a book on [archive.org](https://archive.org) (its details page, or any page of its viewer) and the book itself is imported, not the viewer's page. The Reader opens the first chapter and offers the others, which are added at once since the whole text has already arrived. `src/lib/archive.ts` asks the Archive's metadata API which files the item has, downloads the full text (a scan's OCR, or the largest plain-text transcription), and takes title, author and date from the item's record. Links to audio, video and collections are still read as pages.

Only books that are free to download can be imported. A book the Archive lends (most in-copyright scans) keeps its text locked; the app says so and imports nothing. The same work usually has a public-domain edition, and a Project Gutenberg transcription hosted on the Archive reads far better than a scan.

`src/lib/bookText.ts` turns the one long text into chapters. It removes page numbers and running headers, rejoins lines, hyphenated words and paragraphs cut by a page break, drops Project Gutenberg's licence, Google's notice, the title page, the contents list and whatever follows "THE END", and cuts at headings such as "CHAPTER II", "Chapter 3. The Arrival", "STAVE ONE" or "LETTER IV" (parts, books and volumes when there are no chapters). Each chapter opens with its heading, which is read out. OCR misreads headings too, so numerals are corrected against the sequence ("CHAPTER XL" after X is 11), text before the first heading found is kept as the first chapter or the preface, and a heading the scan lost leaves two chapters as one. A book with no recognisable headings is cut into parts of about 25 minutes. Misread words in a scan are not corrected and are read as they stand.

### Books from files

Choose an EPUB or a plain-text book with **Upload file** and the whole book goes into the Library at once, every chapter, and opens at the first. Choosing the same book again opens the copy already shelved, where it was left: the book is known by its title, author and chapters, not by the file's name. Another edition of the same book is cut into different chapters, so it gets a row of its own. All of this happens in the browser (`src/lib/bookFile.ts`), so it also works in an iOS build that runs its own files.

- **EPUB** is cut where its table of contents says (EPUB 3's navigation document, else EPUB 2's NCX), including chapters that start partway through a file. A contents list made only of parts ("Part One", "Book II") is opened to the chapters below them. The cover, title page, copyright page, contents and Project Gutenberg's header and licence are left out. A divider or epigraph with little text under it joins the chapter after it. A book with no usable contents is cut by its files, or by its chapter headings when it is all one file. Title, author, date, publisher and description come from the book's own record. A subtitle, marked in the record or set on the title page, is added to the title ("The Farmyard: Volume 2 — Harvest"), so the volumes of a set that share one title sit apart in the Library. Pictures are left out, since image descriptions can't reach files inside the book.
- **Plain text** is cut by the same chapter headings as an Internet Archive book. A Project Gutenberg header names the title and author; otherwise the file name is the title. A text file with no chapters opens in the text box, as before.
- Copy-protected (DRM) EPUBs, which is what Kindle, Apple Books and Kobo usually sell, can't be read. The app says so and imports nothing. DRM-free shops, Standard Ebooks and Project Gutenberg all work.
- Files are limited to 60 MB.
- **A link to an EPUB** works too: paste it like any link (a release download, say). The server passes the file through `/api/fetch` unchanged, since most sites send no CORS headers, and the browser cuts it the same way. It is known by its bytes, not by the type it is served as, because downloads usually arrive as `application/octet-stream`. Like an Internet Archive book, the Reader opens the first chapter and offers the others, and the chapters keep the link. The same book chosen from the device is the same book.
- **A series** is two or more books whose titles differ only after the same name and a volume number: "The Farmyard: Volume 1 — Spring" and "The Farmyard: Volume 2 — Winter" (also "Vol.", "Book" and "Part", with Roman numerals). The Library and the sidebar list them once, under the series' name, with the volumes inside in order and the progress of them all. Start or Continue picks up in the first volume with something left to read, and the last chapter of a volume leads on to the first of the next. Nothing is saved for it: the grouping is read from the titles, so volumes already in the library join without importing them again (`series.ts`).

Imported pages keep their structure: headings are stored as Markdown headings (`## Title`) and shown as headings without the marker being read out, callouts written as `<aside>` notes are kept while sidebars are dropped, and tables are read row by row under their column headings. This applies to new imports; headings typed or pasted as Markdown are recognised in any document.

## PDFs

A link to a PDF, or a PDF chosen with **Upload file**, is read by the server and opens like any other page. The browser never parses the file: `/api/fetch` answers a PDF link with an HTML page of its text, and `POST /api/fetch/pdf` does the same for an uploaded file (`vite.pdf.ts`, up to 60 MB). The app needs its server for this, so an iOS build that runs its own files cannot open PDFs.

- **Slide decks** (wide pages) become one section per slide. Text set clearly larger than the rest of a slide is its heading; the bullets under it are read as one paragraph, a sentence each. A slide exported once per animation step is kept only in its finished state. A slide with no title is headed "Slide N", and the line crediting a picture's source is left out.
- **Papers and handouts** (tall pages) become headings and paragraphs. Lines are joined across hyphenation, columns and page breaks, and running headers, footers and page numbers are dropped. Text set sideways, such as arXiv's margin stamp, is left out.

A scanned PDF has no text layer and is refused. Section headings set in the body's size are read as ordinary paragraphs, and a paper's reference list is read with the rest. A diagram's scattered labels are read once as a short list, and its stray symbols and numbers are dropped.

### Slide pictures

A slide that shows more than its text carries a picture of the whole slide, shown in the Reader under the slide's title and described aloud before the slide's own words.

- **Which slides.** The server reads what each page draws. A slide counts when pictures cover at least 3% of it, or when it draws 40 more shapes than the deck's plainest slides do (a diagram, not a rule or a text box). A picture in the same place on at least half the slides is the template's logo or background and does not count. Slides with only text stay as text. A slide with a picture and no words is kept, headed "Slide N".
- **The pictures.** Each such page is drawn as a 1280-pixel-wide JPEG with pdf.js and `@napi-rs/canvas` (`drawPages` in `vite.pdf.ts`) and kept in `LIBRARY_DATA_DIR/slides/<deck>/<page>.jpg`, where `<deck>` is a fingerprint of the file, so importing a deck again reuses them. Drawing happens in the background after the import answers, one deck at a time; the PDF is kept only until its pictures are drawn, and a restart picks a half-drawn deck up again. `GET /api/slides/<deck>/<page>.jpg` serves a picture and waits for one that is still being drawn (`vite.slides.ts`). Budget about 100 KB a slide. Nothing removes a deck's pictures when its document is deleted.
- **The descriptions.** These come from the same vision model as article images (`VITE_VISUAL_MODEL`, through the OpenCode key in **Settings → Summaries**), with a prompt for slides: say what the slide shows beyond its text, which the model is given, in at most 70 words. The model cannot reach this server, so the picture is sent to it as data. Describing starts when you start listening, not when the deck is opened, runs up to three slides at a time from your place onwards, and covers every pictured slide of the deck (an article stops at eight images). Descriptions take the place of the stand-in sentence as they arrive and are saved with the document. **Prepare audio** describes the whole deck first, so the audio keeps its wording.
- **Until described**, or with no key, a slide's picture is read as "This slide has a picture."

Keynote and other macOS exports draw letter pairs such as "tt" and "ti" as one glyph and record the letters beside it as replacement text. pdf.js ignores that text, which turns "patterns" into "pa=erns", so `patches/pdfjs-dist@6.5.438.patch` makes it report the replacement. The version is pinned to match the patch; re-create the patch with `pnpm patch` when upgrading.

## Library catalogue

Each document carries a catalogue record for later research. The Reader's **Details** button (books icon, in the header) opens it above the text: title, the original link (with a button to open it), author, published date, site, category, summary status, the page's description, and your notes. Fields save when they lose focus (Enter for one-line fields, Escape discards) and are shared through library sync. **Copy citation** copies `Author (Date). Title. Site. Link`.

Articles fetched from a URL, the clipboard, or the share target keep their link, and their author, published date (as `YYYY-MM-DD` when parseable), site name, and description are read from the page's meta tags and Schema.org JSON-LD. Documents added before this keep only their domain; paste the link into Details.

Categories come from [Jev](https://docs.typesafe.ai), TypeSafe's classification model. Jev answers one Choice question over the library's shelves (`CATEGORIES` in `src/lib/category.ts`, plus any category you have typed yourself) from the title, link, site, author, description, summary, and the first 24,000 characters of the text, and returns its pick with a confidence score. New documents are filed in the background as they are added; **Ask Jev** in Details refiles one, and the Library's **File N uncategorized with Jev** files the rest. Typing a category in Details overrides Jev and is never replaced by background filing. The Library filters by category and searches titles, links, authors, sites, categories, descriptions, and notes.

Paste a TypeSafe API key in **Settings → Library** (from console.typesafe.ai/keys). Like the OpenCode key, the server checks it, saves it as `typesafe.json` (mode 600) in `LIBRARY_DATA_DIR`, and only ever shows the browser its last four characters; a saved key takes precedence over `TYPESAFE_API_KEY`. `/api/jev` forwards `POST /v1/systemone` only, to `TYPESAFE_URL` (default `https://api.typesafe.ai`). Without a key, documents can still be categorized by hand.

## Reading practice

**Practice** (`/practice`) is a read-aloud game for grade 6 through advanced readers. Pick a level (Grades 6–8, 9–12, College or Advanced), read the passage into the microphone, and each word comes back marked: mispronounced, a different word, skipped, or unclear. You also get accuracy, words correct per minute, and levels for phrasing (the 4-level NAEP oral reading fluency scale), expression and pace. Tap a marked word to see what was heard, hear it in your chosen voice, or try just that word. Missed words collect in **Words to practise** and count as mastered after three clean reads in a row; **Practise my words** (and **Practise N words** after a round) steps through them one at a time.

Several readers can share a browser: **Change reader** on the start screen switches, adds, renames or removes readers, and each keeps their own level, streak, points and words (`readaloud:practice`, in this browser only).

Passages are always the source's own words; nothing is rewritten or simplified. Advanced reads about 40 bundled public-domain excerpts (`packages/practice/src/practicePassages.ts`, verbatim from Project Gutenberg), 10 per level. For the other levels, about half the time the app tries a current NPR passage of the right length instead. Jev checks its level and whether it is unsuitable for a 12-year-old, and the passage is used, exactly as written, only if Jev is at least 70% sure it fits and at most 30% sure it is unsuitable. Without a TypeSafe key, or if nothing fits, a bundled passage is used. The next passage is fetched while you read the current one.

**While you read, the passage follows you.** Every couple of seconds the part of the recording not yet settled goes to the speech server, and its transcript is lined up against the passage from where the reader had got to (`packages/practice/src/live.ts`): words dim as they are read, and a skipped or misread word is marked a few seconds later. A transcript of audio that stops mid-sentence invents its last words, so only its finished segments are settled; the unfinished one just moves the reader's place. Unclear words and runs of missing words are left unmarked while reading, and if the coach loses its place it looks up to 40 words ahead to find it. These marks are provisional: the full check after the take decides the results, and a speech server that is busy or unreachable just leaves the passage unmarked.

The judge has two parts that run side by side. **Words come from a transcript**: the browser converts the take to a 16 kHz mono WAV and the speech server's Whisper (`/api/vs/transcribe`, with no hint of the passage and no clean-up) writes down what it hears. The transcript is lined up against the passage (`packages/practice/src/align.ts`, `hear.ts`): a word missing from it was skipped, a word replaced by a similar one was mispronounced, and one replaced by something else was a different word; the popover says what was heard. Digits, British and American spellings, sound-alikes ("their", "there") and words run together or split count as read. Where a transcript can't be trusted the word is marked unclear and not counted: a misheard name, one short word for another ("in", "and"), or a word that differs only in its ending. When the fast transcript looks like it dropped a stretch (five skipped words in a row, or under 80% read), a second, slower one is made and a word either heard counts as read. A take with under half the passage in it isn't scored.

**Phrasing, expression and pace come from Google's Gemini Decision 1** (`gemini-decision-1`), which hears the recording itself. `/api/decide` sends it the WAV and three questions through Google's Decisions API (`GEMINI_URL`, default `https://generativelanguage.googleapis.com/v1beta`) and refuses any other model. Without a Gemini key the words are still scored and those three rows say they weren't checked. Nothing is stored on the server.

Asking Gemini Decision about every word in the audio was tried first and measured: it caught 31–44% of planted mistakes and never a skipped word. The transcript judge caught 31 of 32 on the same readings with 0.3% of correct words wrongly flagged (see `practice:eval` below).

Paste a Gemini API key in **Settings → Practice** (from aistudio.google.com/apikey). Like the other keys, the server checks it, saves it as `gemini.json` (mode 600) in `LIBRARY_DATA_DIR`, and only ever shows the browser its last four characters; a saved key takes precedence over `GEMINI_API_KEY`, which the kind and AWS deployments pass from the root `.env` through Terraform into the `readaloud-secrets` Secret. On Google's free tier, content you send may be used to improve Google's products; on a paid key it is not. Without a Gemini key of its own, `/api/decide` falls back to OpenCode's System One endpoint (`DECIDE_URL`) with the summaries key, where Gemini Decision is billed to pay-as-you-go credits that an OpenCode Go plan does not include.

`pnpm --filter @readaloud/web practice:eval` measures the judge: it speaks bundled passages with planted mistakes through Phonon, judges them the way the app does (`PRACTICE_EVAL_URL`, default the deployed app) and reports how many mistakes were caught and how many correct words were wrongly flagged. The readings are a synthetic voice; `--recordings DIR` adds real takes described by `NAME.json` files, which is the way to check how the judge does with people. `--live` also plays each reading to the live coach a few seconds at a time and reports what it had marked by the end, and `--only TEXT` keeps the readings whose name contains it.

## Cadence

**Cadence** (`apps/cadence`) is Reading Practice as an app of its own: the same passages, judge, scoring and live coach as ReadAloud's Practice, with its own screens. **Read** offers the next passage, with **Hear it first**, a level and a row each for words to practise and the last reading; reading it goes from "ready" through recording to results, where a marked word opens its details. **Words** lists the words to practise and the mastered ones, and **History** the readings so far. The avatar opens **Readers**. It follows the device's light or dark setting.

Both apps import the engine from `packages/practice` (`@readaloud/practice/<module>`), and each tells it once how to reach a server and how to speak (`configurePractice` in `packages/practice/src/host.ts`): ReadAloud uses the voice and speech server chosen in Settings (`apps/web/src/lib/practiceHost.ts`), Cadence uses ReadAloud's default voice, Phonon's Easton, and falls back to the browser's own voice (`apps/cadence/src/host.ts`). Progress is separate: Cadence keeps its readers under `cadence:practice` in the browser, ReadAloud under `readaloud:practice`.

Cadence is a Foldkit program: The Elm Architecture on Effect, with no React. It is the first app moved off React; ReadAloud follows screen by screen, and the web server's `/api` routes move to an Effect server after that. Everything a screen shows is one Model (`src/model.ts`), changed only by a pure `update` (`src/update.ts`) in answer to Messages. Side effects are values `update` returns or the Model implies:

| Where | What |
|---|---|
| `src/commands.ts` | One-off work: load a passage, judge a take, look a word up, save progress. Each is an Effect that ends in a Message, including when it fails. |
| `src/subscriptions.ts` | Work that lasts as long as the Model says: the voice reading a passage, the recording's seconds and wave, the live coach, Escape on an open sheet. Changing the Model stops it. |
| `src/mic.ts` | The microphone, held open exactly while the Model's `mic` is not Idle, so leaving a screen mid-take can't leave it on. |
| `src/view/` | One file per screen: a pure function of the Model. |
| `src/entry.ts` | Boots the runtime. The only file that touches `document`. |

The practice engine is unchanged and still promise-based, because ReadAloud's React screens call it too; a Command wraps each call, and stopping the Command aborts the request. Progress is still stored in the form the React app wrote (`fromStored` and `toStored` in `packages/practice/src/progress.ts`), so readers keep what they had.

Cadence has no keys or speech server of its own. Its server is `vite preview` with two additions (`apps/cadence/vite.server.ts`): it forwards the six API routes the engine uses to ReadAloud's web server (`CADENCE_API_URL`, default the deployed app at `http://127.0.0.1:4179`; in the cluster `http://web.readaloud.svc.cluster.local:4173`) and answers 404 for the rest of ReadAloud's API, and it serves the app under `/cadence` as well as at the root. The pages use relative addresses, so one build works at both.

| Address | What it is |
| --- | --- |
| `CADENCE_PUBLIC_URL` (for example `https://<machine>.<tailnet>.ts.net:8466`) | Tailnet only. Tailscale maps the port's root onto `/cadence`. |
| `<Funnel address>/cadence/` (for example `https://<machine>.<tailnet>.ts.net:10000/cadence/`) | From the internet, for a phone without Tailscale. Funnel has only ports 443, 8443 and 10000, so Cadence shares ReadAloud's. |

Requests through Funnel need `READALOUD_ACCESS_TOKEN`, checked by the same gate as ReadAloud's (`apps/web/vite.gate.ts`). Open `<Funnel address>/cadence/?access=<token>` once in the phone's browser; the cookie it stores also opens ReadAloud there, and the reverse. Add Cadence to the home screen from the browser's share menu. It registers no service worker, and ReadAloud's leaves `/cadence/` alone.

```sh
pnpm cadence                                   # dev server on :5183
pnpm --filter @readaloud/cadence build
pnpm --filter @readaloud/cadence preview       # serve the build on :4183
pnpm --filter @readaloud/cadence test          # update, views and Commands, without a browser
pnpm test:e2e:cadence                          # builds, serves on :4184, answers every API call itself
docker build -f apps/cadence/Dockerfile -t readaloud-cadence:dev .
```

The AWS target does not deploy Cadence yet.

### ReadAloud on Foldkit

ReadAloud is moving the same way, a piece at a time. The shell is a Foldkit application (`apps/web/src/shell`): it owns the URL and draws the frame around every screen, meaning the sidebar, the phone's tab bar, the theme, the banners, the toast, the keyboard sheet and the keyboard map. Practice (`apps/web/src/practice`), sign-in (`apps/web/src/auth`), Settings (`apps/web/src/settings`, with Storage and the audio import in `settings/storage` and API usage in `settings/usage` as child programs of their own; a backup file loads as a Subscription, so Stop ends it) and the Linux page (`apps/web/src/linux`) run inside it as child programs, each started when its page opens and let go when it closes; Practice lets go of the microphone too. The share page (`/read/new`, the Web Share Target) is the shell's own: it imports what was shared with one Command and opens it in the Reader. Studio's frame (`apps/web/src/studio`: the header, what VoiceStudio is ready for, and the tool tabs) is a child program too; The model terms notice (`studio/terms`), Transcribe and Dictate (`studio/transcribe`), the voice gallery (`studio/gallery`), Clone and Design (`studio/workshop`), Dub (`studio/dub`, which follows a server task's progress as a Subscription and keeps its draft in the browser) and Re-record (`studio/rerecord`, with the NPR passage card in `studio/script`) are its own child programs, each holding the microphone only while it records; voice portraits are drawn by `src/view/voicePortrait.ts`, checked element for element against the React ones. Studio has no React left.

The screens that are still React draw into empty elements the shell leaves for them, as do the sidebar's list of documents, the player and pull to reload. One React root fills them through portals (`shell/react/islands.tsx`), so they still share one router and one set of providers. Both sides move through one browser history (`shell/history.ts`): React Router's navigator writes to it, and the shell hears every move.

The React stores (settings, the player, toasts, the library) are still where those screens read and write. The shell keeps a copy of the parts it shows (`shell/world.ts`) and changes them only through Commands. `pnpm --filter @readaloud/web test` runs the shell's and Practice's tests without a browser; the e2e suite checks the whole page.

## Links

Every document keeps the hyperlinks it came with: the links inside a fetched article, and any Markdown or bare URLs in pasted or uploaded text. When playback finishes the word or phrase a link was attached to, the link appears as a toast for five seconds; selecting it opens the address in a new tab. Skipping past a link with a seek does not show it. Turn the toasts off with **Settings → Playback → Show links as they are read**.

The Reader's **Links** button (chain icon, in the header) opens the links table beside the text, or in a sheet on a phone. **Read** fills in as links are read, newest first; **All** lists every link in reading order and ticks the ones behind your place. Both follow the saved position, so they are the same after a reload or on another device.

Links are stored with their text, not a position, so each is matched to the place its words are read (`src/lib/linkPlaces.ts`). When the same words also appear unlinked just before the link, the toast can come at that earlier mention. A link whose words are not in the reading, such as most links while the Jamaican Patois adaptation is read, is listed under **All** and counted as read once the reading ends. Summaries have no links table.

## Themes

`packages/tokens/src/themes.css` defines `--bg … --danger` on `html[data-theme]` for dark, light, tokyo-night, catppuccin, gruvbox, nord, everforest and kanagawa. The Tailwind preset maps `bg-bg2`, `text-fg2`, `border-line`, `bg-hl`, `rounded-card`, `shadow-overlay` and so on to those variables. First visit follows `prefers-color-scheme`; the rail and reader header cycle themes.

`pnpm contrast` verifies WCAG AA for text on every surface, including `--fg` on `--hl` composited over `--bg` in every theme.

### Deviations from the brief, for accessibility

- Light accent is `#a35b25` rather than `#b5692d`. The original fails AA for white text on the Listen button (4.18:1) and for accent-coloured links on the light background (3.74:1).
- `--fg3` is never used for running text. The dim highlight mode uses it for inactive sentences as specified; this is below 4.5:1 in several themes and is a deliberate de-emphasis. Placeholders use `--fg2`.
- The Waybar mockup's accent-on-`--hl` speaking state is below AA in light, tokyo-night, nord and everforest. It mirrors the real Waybar module, whose colours come from Omarchy, and is reported as advisory by the contrast script.

## Keyboard

Space play/pause · ← → sentences · [ ] speed ±0.25 · ⌘↵ Listen · Ctrl/⌘V paste to read · F focus · / search library · ? shortcuts · Esc exit/close. Ignored while typing, except Esc and ⌘↵. Pasting in text fields keeps its normal editing behavior.

Paste anywhere outside a text field to open copied text directly in the reader and start listening, without opening Compose. A pasted HTTP(S) article link fetches the article first. This works even when the browser blocks clipboard reading, and existing composer drafts are preserved.

## PWA

Manifest with icons, maskable icon and a splash screenshot. Web Share Target opens `/read/new?text=&url=&title=`; it auto-plays only when "Auto-play on share" is on.
