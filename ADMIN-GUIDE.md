# Running AFK from the admin panel

Sign in at https://afk.nthngworks.dev with `stacksyz@gmail.com`. Its existing website account has administrator access. Open **Administration** in the sidebar. A refresh may be needed after a role change.

## Helping a user

Find the user's **website email** and choose **Manage user**. You can inspect session status and telemetry; start, stop, restart, edit or delete sessions; inspect logs; send a chat message or server command; disconnect a Minecraft profile; remove schedules or saved server profiles; grant plans or explicit slot limits; suspend access; change roles; revoke website sessions; clear notification connections and logs; mark a verified address after checking identity; and remove a user.

The panel never returns existing website passwords, password hashes, Microsoft refresh/access tokens, token cache files, or Microsoft device codes. Website passwords are one-way hashes. Use **Issue password-reset link** and privately give the account owner the single-use link; it expires in 15 minutes. Resetting a password revokes existing website sessions. MFA and passkey recovery has a separate, audited support action; verify the user's identity first. These controls do not reveal their Microsoft login. Starting a session that needs Microsoft authorization still requires the account owner to complete sign-in.

Every support action is recorded in the administrator audit log. Suspending a user revokes website sessions and stops their Minecraft sessions. Deleting a subscribed account first cancels its Stripe subscription; deletion is refused if the app cannot complete billing cancellation. Deleting an account removes current app data and saved Minecraft credentials, including queued deletion requests for regional workers. Deployment database snapshots expire after 30 days; configure the off-site bucket lifecycle for the same retention.

## Email: what SMTP means

SMTP is the connection your website uses to ask an email provider to deliver messages. It is not a new inbox you must host on the VPS. The app uses it for verification, password recovery, and optional session alerts.

One setup path is [Resend's SMTP service](https://resend.com/docs/send-with-smtp). Other providers offering SMTP also work. For Resend:

1. Create your provider account and add a sending domain, preferably a subdomain such as `mail.nthngworks.dev`.
2. The provider will show DNS records for verifying the domain and authenticating its mail. Add those exact records in Cloudflare, then wait for the provider to mark the domain verified. Do not replace existing DNS records blindly.
3. Create a sending API key in the provider. Keep it private.
4. Open **Administration → Integrations → Email / SMTP**. Use host `smtp.resend.com`, port `465`, username `resend`, and the API key as the SMTP password. Set a sender on the verified domain, such as `afk@mail.nthngworks.dev`.
5. Save, then click **Send test to my email**. Check your inbox and spam folder.
6. Once delivery works, use **Settings → Send verification email** on your own account. You can then enable **Require verified email to connect** in Operations if desired.

These provider settings follow [Resend's SMTP documentation](https://resend.com/docs/send-with-smtp). No email is sent until the provider is configured and a user or admin requests it. An administrator can issue recovery links while SMTP is not configured.

## Passkeys and two-factor login

Passkeys do not need a third-party service or a paid certificate. The live HTTPS domain is the relying-party identity. In **Settings → Passkeys**, choose a name, enter your current website password, and click **Enroll a passkey**. Your browser asks you to use Windows Hello, Touch ID, a security key, a phone, or another supported authenticator. The app stores the public key; the device retains the private key and biometric data. Use **Use a passkey** on the login screen afterward. Enrollment must be completed by you on your device.

For password plus authenticator login, open **Two-factor authentication** in Settings. Add the displayed secret to your authenticator app and enter its six-digit code. Save the ten single-use recovery codes somewhere private. Password login will then require a code; user-verified passkey login is an independent strong authentication method. Do not use the admin reset-factors action for routine password resets.

## Discord

In **Administration → Integrations → Discord application**, enter the application's ID, public key, and bot token from the [Discord Developer Portal](https://discord.com/developers/applications). Keep the token private. In the Discord application, set **Interactions Endpoint URL** to:

`https://afk.nthngworks.dev/api/discord/interactions`

Save the app settings, then click **Register slash commands** in AFK. The result includes an installation URL. Install the application where you intend to use it. It needs no administrator permission or privileged message-content intent for these commands.

Each user opens **Settings → Generate Discord link code**, then runs `/afk-link code:<code>` using their Discord account. They can then use `/afk-status`, `/afk-start session:<id>`, and `/afk-stop session:<id>`. Results are private interaction replies. The service validates Discord's Ed25519 signatures on every interaction, following [Discord's interaction protocol](https://docs.discord.com/developers/interactions/overview).

For alerts without the bot, a user can instead create a Discord channel webhook and save its URL in Settings. Alerts exclude Minecraft chat, Microsoft codes, and token values. Disconnect, low-health, and death alerts are available; online alerts are optional. Quiet hours and timezone are user-configurable. The Discord application may appear offline because commands are received over HTTPS rather than a persistent Gateway connection.

## Stripe

Open **Administration → Integrations → Stripe**. Use test-mode values until you have tested your billing account and customer portal, then replace them with corresponding live-mode values. Enter the secret key and webhook signing secret, plus price IDs:

- Plus and Pro: monthly recurring USD prices matching the displayed plans.
- Optional Plus and Pro annual prices.
- Optional monthly recurring **per-slot** price. Custom checkout uses quantity equal to selected slots.
- Optional one-time **per-slot** gift price. Each paid gift grants that many extra slots for 30 days after redemption.
- Optional fixed referral coupon. It is applied to a newly purchased subscription for a verified referral recipient when configured. The in-app fixed referral slot reward is separate.

Set the webhook URL to `https://afk.nthngworks.dev/api/billing/webhook`. Subscribe to `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, and `customer.subscription.deleted`. Configure the customer portal for cancellations and subscription changes, including your intended proration behavior. Existing subscribers are sent to Stripe's confirmation flow before a change is charged; new subscriptions and gifts use Checkout. [Stripe describes subscription change and proration behavior here](https://docs.stripe.com/api/subscriptions/update).

Prices displayed in the plan editor do not edit Stripe's price objects. Keep the two consistent. You can still grant plans and slots administratively while checkout is disabled. Active/trialing subscriptions grant paid slots; other statuses revert to Free. All plans keep unlimited session duration.

## Additional worker regions

Create a region in **Administration → Operations → Worker regions** and save its one-time key privately. A registry entry alone is not a new server. Provision a separate host with Node 24, clone this repository, run `npm ci --omit=dev`, and run `node agent.mjs` with `AFK_COORDINATOR=https://afk.nthngworks.dev`, `AFK_REGION_KEY`, a private writable `DATA_DIR`, and a suitable `MAX_WORKERS`. Use an environment file readable only by the service user; do not put keys in command history. A systemd template is in `deploy/nthng-afk-agent.service`.

The agent polls the coordinator over HTTPS and reports its heartbeat. The region appears available when its real agent connects. Choose it in a stopped session's Tools. Microsoft credentials are encrypted on that worker host; first use in a different region may need owner approval again. A lost coordinator connection causes an agent to stop its workers after 90 seconds to prevent orphan sessions. Keep that host's data directory private and backed up. Capacity queues reserve a user's session slot while waiting.

## Encrypted off-server backups

Choose an S3-compatible bucket, a write-restricted access key, and a separate 64-character hexadecimal backup encryption key. The admin panel can generate a key once; save it outside the VPS, then enter it into backup configuration. Set endpoint, bucket, region, prefix, access key, secret key, and encryption key in **Integrations → Off-server encrypted backups**. Enable path-style addressing only if your provider requires it.

Use **Run encrypted off-host backup now** and refresh Administration to inspect the result. Once configured, backups run approximately daily while the coordinator is running. Each archive contains a SQLite online snapshot plus primary-worker Minecraft credential caches and their app key; it is encrypted with AES-256-GCM before being uploaded. Remote worker data needs its own host backup. Configure a 30-day bucket lifecycle. A same-VPS database snapshot is useful for deployment recovery but is not a substitute for off-server backup.

Use `scripts/restore-backup.mjs` with `AFK_BACKUP_KEY` to authenticate and decrypt an archive into a new `.tar.gz` file, then restore on an isolated host first. Stop the production app before restoring its database, token-key file, and account cache directories together. Never restore only the encrypted caches without their matching app key.

## Maintenance and draining

Operations can pause new starts, publish a maintenance message, set capacity, block target hostnames, and configure log retention. **Drain workers for maintenance** stops them gradually and queues their desired connections. Disable maintenance to let queued sessions reconnect. This is graceful reconnect, not zero-downtime migration of a live Minecraft connection. Deployment restarts also preserve desired connections and issue maintenance notifications when users have configured alerts.

## Manual Minecraft controls and verification

Use **Game controls** on an active session (or an admin session row). WASD/arrows move, Space jumps, Shift sneaks, and Ctrl sprints while the controls are focused. Movement has a server-side dead-man timer and stops on browser blur or controller close. Looking, hotbar selection, use/interact, block interaction, inventory/container clicks, shift-click, item transfer, and explicit item drops are available. Destructive drops and block breaks ask for confirmation.

The verification catcher displays server chat/title/window prompts and server-supplied map pixels. It does not solve challenges automatically. Read the displayed prompt and use the inventory or reply field yourself. External browser challenges and resource-pack-specific images are not automatically captured. Server rules and reach restrictions still apply. Microsoft approval now closes its popup once Microsoft credentials are accepted, separately from whether the Minecraft server allows the connection.

Verification map tiles now use item-frame world positions and rotations to form seamless map walls. Zoom and scroll the joined canvas. If a server does not send frame positions, use the manual map-ID order and column controls; the viewer labels this as manual rather than inventing a layout. **Not a CAPTCHA** hides a map wall or prompt for your session; **Show false positives** and **Restore all** undo this. Flags match content, so updated map content can reappear instead of hiding a new challenge. No verification answer is inferred or submitted by the viewer.

The main navigation is now Overview, Minecraft accounts, Plans, Saved servers, Automation, Settings, Service status, and Administration (admins only). Session search, bulk actions, and all session controls live on Overview. Teams, the Community section, and the command palette/shortcut have been removed.
# Billing self-service and verification updates

Connections now start at least 10 seconds apart within each worker region. Bulk starts, scheduled starts, Discord/admin starts and network retries use the same coordinator queue, with a second cooldown reservation immediately before worker launch to cover concurrent DNS lookups. Cooldown timestamps persist across service restarts. Queued accounts reserve plan slots, display a countdown and remain cancellable; existing online sessions keep running without a duration limit. Each worker normally uses its host's outbound public address. Separate addresses require additional host IPs, proxies or additional worker servers; Docker/private addresses and Cloudflare website proxying do not provide distinct Minecraft egress IPs.

Overview → select sessions → Control selected opens the multi-account control panel. Only checked sessions belonging to the signed-in user receive movement, jump/sneak/sprint, facing/turn, held-slot, held-item or chat actions. Actions dispatch concurrently to online accounts; unavailable accounts are skipped with individual results. Forward is relative to each player's facing, so align facing first to move in a common direction. Changing selection releases the old group. Blur, close and Stop all release movement, with the same worker movement dead-man timer as individual controls.

Restart recovery now uses a durable last-online flag instead of the broad desired-running flag. Only sessions actually online immediately before a website/VPS restart are restored. Stopped, queued, authenticating, connecting and reconnecting sessions stay stopped. Graceful shutdown preserves last-online intent; manual stop, connection failure and unfinished starts clear it. Restored sessions pass through the normal permission, plan and connection-spacing rules.

Players and supported mobs now use articulated, UV-mapped entity geometry from the pinned PrismarineJS/prismarine-viewer model data in src/vendor, with the original MIT notice included. Models use vanilla entity textures, interpolate body orientation and animate limbs from observed movement. Unknown model types use a labelled small marker instead of a box. Special animations, armor/equipment layers and server resource-pack models are not fully reproduced.

Player skin hashes and slim/default arm style are obtained from the server-provided Mineflayer player profile skin data. Only hashes from textures.minecraft.net URLs are accepted. Skin PNGs are fetched over HTTPS by the application, cached alongside visual assets and served through authenticated same-origin routes; no arbitrary image hosts or Microsoft login credentials are sent to the browser. Missing skins use vanilla Steve/Alex fallbacks, and legacy 64x32 skins are converted to the modern limb layout.

Inventory and held-item hotbar now load pixelated vanilla item sprites. Names remain in accessible labels/tooltips and appear as a fallback if a sprite is unavailable. Legacy wool/dye and similar colour metadata are mapped separately. The live scene uses per-face block textures with inherited model references, top/side differences, simple grass overlays/tints and axis/facing orientation. Custom server resource packs and full special block/entity models are still not rendered.

Visual assets come from the pinned PrismarineJS/minecraft-assets revision recorded in lib/visual-assets-info.mjs. Only texture metadata and PNG images are requested; audio is never downloaded. The service caches them under DATA_DIR/visual-assets, serves them through authenticated same-origin routes and never sends website/Microsoft credentials to the asset source. The nearest available older asset set is selected if an exact patch release is unavailable. Original Minecraft textures belong to Mojang/Microsoft; the service is independent of them.

While game controls is visible, lightweight player/entity poses refresh every 200 ms, inventory/chat every second, and world geometry is checked every 800 ms. Camera/entity positions interpolate between received poses, with immediate local mouse-look feedback and snap handling for teleports. Geometry revisions omit unchanged block payloads and keep existing GPU meshes/materials alive. A worker caches scans until movement, a chunk/block event or a three-second safety refresh; identical scans retain the same revision. Requests pause when the document is hidden and timers/resources are disposed when controls closes.

Game controls now combines a first-person live scene, movement/look controls, held-item hotbar, grouped inventory and a separate scrolling chat panel. Logs remain in their own dialog, with diagnostics shown by default. Player inventory separates armor, crafting, backpack, hotbar and modern offhand slots; container windows use their actual inventoryStart/inventoryEnd boundaries. Slot IDs sent to Minecraft are never renumbered. Left/right click, Shift-click and drag-to-move are supported; dropping items remains behind confirmation. Keyboard movement is active only while the scene has focus, and blur/close stops held controls.

The live scene uses the blocks, collision shapes, fluids, entities, camera pose and map images received by Mineflayer, without a per-version allowlist. It is an approximation with simplified materials and entity bounds, not native Minecraft client video or a resource-pack renderer. Geometry refreshes approximately every 2.2 seconds while controls are open; camera and inventory update approximately every 1.5 seconds, and drag-to-look gives immediate camera feedback. The view covers up to 16 blocks horizontally and 8 vertically, with at most 4,096 nearest exposed blocks and 128 nearby entities. Unknown chunks are not generated. It works with Java versions supported by the installed Mineflayer stack; individual server mods/protocol incompatibilities remain possible. No full Java client, native renderer, extra sign-in or forced version switch is installed.

Map reports now save a small reference preview of the entire joined image, not just individual map hashes. Matching is conservative and scoped to the reporting website account plus Minecraft hostname/port, across saved sessions and reconnects. At most 128 references are retained per account. Show hidden maps & prompts reveals matches; Restore maps removes the corresponding learned reference, and Restore all for this server clears the account's learned references for that host/port. Account deletion cascades to these records. Partial boards can still be hidden by exact map keys, but visual references require a complete board of at most 32 tiles. No other user's reports affect a user's display.

In-game item-frame coordinates and rotations remain authoritative. If coordinates are missing, distinctive, mutually unique matching pixel edges may suggest a rectangular arrangement. Blank/ambiguous edges are left unjoined and manual arrangement remains available. Suggestions are labelled and do not claim that a map is a CAPTCHA. No OCR, answer inference or automatic CAPTCHA submission is performed.

Plans & billing now shows the owner's subscription status, billing period end, configured Stripe price/currency, effective slots, default payment-method summary and latest 12 non-draft invoices. Customers can open invoice payment pages/PDFs, edit billing details, update their payment method, review plan changes in Stripe and open the full customer portal. A separate confirmation cancels renewal at period end; eligible scheduled cancellations can be undone with Keep my subscription. These endpoints use the signed-in user's saved customer/subscription, never IDs supplied by the browser. Account login and billing emails are separate.

Complete Stripe setup in the same environment for keys, prices and webhook signing secret. Enable customer information updates, payment-method updates and the desired plan changes in Stripe's default customer portal configuration. Enable end-of-period cancellation there too for users who choose cancellation inside the portal. The website cancellation button directly schedules end-of-period cancellation even if portal cancellation has not been configured. Subscriptions with Stripe schedules need the portal or support. Invoice retrieval failure does not hide cancellation controls. Stripe sandbox purchases and webhook delivery still need an end-to-end check with your configured account before accepting real payments; automated tests use a provider fixture and make no charges.

The verification catcher defaults to compact Fit rather than 2x zoom. Sending a human answer from its input hides the submitted maps and older prompts while awaiting server feedback. Changed map content or explicit retry feedback displays the next challenge; explicit success feedback is shown without claiming success from silence. Cached frame positions preserve map-wall alignment when item frames disappear. This state lasts for the running Minecraft worker, and resets on reconnection. False-positive flags remain a separate persistent control.
