# AFK by nthng works.

A self-hosted web service for Minecraft Java sessions. All plans have unlimited session time. Only concurrent session slots vary: Free 1, Plus 3, Pro 8. Display prices initially USD 0 / 5 / 12 per month; change them in the administrator dashboard. Sign-in and reconnecting sessions reserve slots.

## Run

Requires Node 24 or newer. `npm ci`, then `npm start`; open http://localhost:4175. `PUBLIC_ORIGIN` must exactly match the browser origin (scheme, host, port). Use HTTPS for production. See `.env.example` and `compose.yaml` for VPS configuration.

Register an account, add a Minecraft account profile, create a session with a public server address, and start it. When prompted, use **Finish Microsoft sign-in** and approve the displayed code at Microsoft's own site. The account must own Minecraft Java and have permission to connect to the target server. No Microsoft passwords are collected. A server may still kick, restrict, or reject an AFK client; this app does not bypass those rules.

Workers connect using Mineflayer with Microsoft authentication, autodetected or selected protocol versions, encrypted token caching, server chat, manual commands, and bounded network reconnects. A worker runs independently of the browser. Desired connections resume after application restarts. Kicks and authentication errors require manual attention. Network retries back off and stop after five consecutive failures. Sign-in/connection attempts expire after twenty minutes; there is no duration limit on an online session.

## Accounts and access

Workspace users have separate SQLite records, Minecraft profiles, sessions, and logs. Passwords use scrypt, sessions use HttpOnly/SameSite cookies, and mutations validate Origin plus CSRF tokens. Version 2 adds email verification, single-use recovery links, WebAuthn passkeys, authenticator two-factor login, recovery codes, and an audited support panel. SMTP delivery needs provider configuration. See ADMIN-GUIDE.md for setup.

Make an already registered user an administrator:

```sh
docker exec nthng-afk node manage.mjs promote you@example.com
```

Admins can edit session limits and display prices, inspect worker capacity and workspace users, and grant Free/Plus/Pro plans to users without a Stripe subscription. Plan limits are enforced on the server. Browser state cannot grant entitlements. Workspace password changes revoke other browser sessions. Operators can reset passwords with `AFK_NEW_PASSWORD` set in the process environment and `node manage.mjs reset-password you@example.com` (do not put real passwords in shell history).

Microsoft token caches are AES-256-GCM encrypted per account under `/opt/nthng-afk/data/accounts`. The encryption key lives in `/opt/nthng-afk/data/token-key`. Keep the entire data directory private and back it up securely; moving a key beside encrypted data is not a substitute for encrypted host disks or separately managed production keys. Disconnecting an account deletes its stored credentials and sessions from the service. Revoke authorization with Microsoft to invalidate credentials elsewhere too.

## Paid checkout

The app implements Stripe subscription checkout, customer portal links, verified webhooks, idempotent event handling, and subscription-to-plan reconciliation. Checkout stays disabled until all four values are supplied in `/opt/nthng-afk/.env`:

- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `STRIPE_PRICE_PLUS`
- `STRIPE_PRICE_PRO`

Create monthly USD recurring prices matching the displayed plan prices. Configure the Stripe customer portal and the webhook `https://afk.nthngworks.dev/api/billing/webhook` for `checkout.session.completed` and `customer.subscription.created`, `customer.subscription.updated`, and `customer.subscription.deleted`. Restart/recreate the container after environment changes. Only active/trialing subscriptions grant paid slots; other statuses fall back to Free. Admin grants work without Stripe. Never commit live keys.

## Deployment

GitHub source: https://github.com/Nthng-Works/AFK. Production: https://afk.nthngworks.dev.

`nthng-afk-sync.timer` checks GitHub `main` every minute. `/opt/nthng-afk/sync.py` fetches the commit, extracts it into an immutable release directory, validates Compose, builds and syntax-checks the image, backs up SQLite using its online backup API, and starts the release. A revision-aware health check gates the deployment marker. Failed releases return to the previous image when available. The deployment script itself is operator-managed; changes to `deploy/sync.py` need to be installed in `/opt/nthng-afk/sync.py`.

App container: `nthng-afk`; data: `/opt/nthng-afk/data`; configuration: `/opt/nthng-afk/.env`; releases and backups: `/opt/nthng-afk/releases` and `/opt/nthng-afk/backups`. Caddy routes the domain over the existing `fps-portal_default` network. No application port is exposed publicly. The container runs as UID 1000 with a read-only root filesystem, a 4 GB memory cap, dropped capabilities, and a process limit. Global worker capacity initially 8; change `MAX_WORKERS` only after sizing memory. This is a host capacity limit, not a time allowance.

```sh
sudo systemctl status nthng-afk-sync.timer
sudo systemctl start nthng-afk-sync.service
sudo journalctl -u nthng-afk-sync.service -n 50
sudo docker logs --tail 50 nthng-afk
```

Database backups contain workspace password hashes and chat logs; protect them. Credential caches and their key need a separate secure backup procedure. Deployment backup retention is operator-managed. Restoring a predeployment DB is a manual operation; image rollback does not automatically roll back the database. Current migrations only create missing tables/indexes.

## Verification

`npm run build`, `npm run check` and `npm test`. Commit the generated public/assets bundles; the production image serves them without a build-time browser dependency. Tests cover access control, ownership isolation, CSRF, entitlement boundaries, public-address validation including SRV and mixed address results, password verification, encrypted credential cache round-trip, concurrency rules, and a real worker joining a local Minecraft Java protocol fixture and exchanging chat. Test-only offline/local flags are accepted by the standalone worker test; the production parent deliberately does not pass them to workers. Production authentication always uses Microsoft. Tests cannot approve a real Microsoft account; its owner must complete sign-in.

The connection layer validates all resolved destinations, rejects local/private/reserved addresses, and pins sockets to the validated IP, including version detection. Each worker is a separate child process with a heap cap. Public signup is enabled initially; before a larger launch, configure and test SMTP verification/recovery, Discord, Stripe, off-host backups and any additional regional hosts. These are integrated but need operator-provided accounts and keys. No anti-kick movement, ban bypass, farming automation, or world interaction is enabled by default.

See [FEATURES.md](FEATURES.md) for implementation status of all 48 ideas and [ADMIN-GUIDE.md](ADMIN-GUIDE.md) for user, Discord, SMTP, Stripe, passkey, region and backup setup. IDEAS.md retains the original roadmap for reference. Brand assets and palette follow the existing Nthng Works website.
# Fabric account controller

The client-only Minecraft 26.3 mod source is in [fabric-mod](fabric-mod/README.md). It adds an F8 account selector, selected-account movement/look/hotbar/action mirroring, chat commands and browser-based workspace linking. Its server bridge is included in this application. Deploy the application and restart existing workers before linking a client. The mod source is intentionally unbuilt and untested; follow its README when you are ready to build it.

