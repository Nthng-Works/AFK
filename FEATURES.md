# Current scope

Command Palette, Community, Teams, and the separate Sessions page were removed at the owner’s request. Session search and bulk controls are on Overview. The table below records the earlier feature implementation; rows 24–27 and team sharing are no longer part of the current UI.

# Implementation map for the 48 ideas

All rows below have code and a user/admin entry point. “Configured integration” means an external account, key, destination, device approval, or extra host is still required; none is silently simulated. Payments, mail delivery, live Discord installation, off-server upload, and additional worker hosts cannot be end-to-end verified without those resources.

| # | Idea | Entry point / implementation |
|---|---|---|
| 1 | Disconnect alerts | Settings: Discord webhook, linked bot DM, or verified email; configured integration |
| 2 | Saved server profiles | Saved servers: reusable name, host, port, version, encrypted notes and published rules |
| 3 | Live player card | Session cards: worker-reported health, hunger, dimension, position, ping |
| 4 | Readiness check | Session Tools: public DNS/SRV validation, live server status ping, slots and cached profile readiness; owner approval completes ownership checks |
| 5 | Timeline | Logs & chat, timeline filter, diagnostics and workspace activity |
| 6 | Small world preview | Session 3D view: on-demand read-only snapshot of loaded blocks within 8 blocks; unknown chunks/liquids omitted |
| 7 | Email verification / recovery | Settings, Forgot password and admin single-use recovery links; SMTP for delivery |
| 8 | Passkeys / two-factor | Settings: user-verified WebAuthn passkeys, TOTP and single-use recovery codes; manual device enrollment |
| 9 | Schedules | Automation: optional one-time/daily/weekly start/stop schedules |
| 10 | Bulk controls | Sessions: select, start, stop, restart |
| 11 | Folders and tags | Session Tools: folder/tag labels; session search |
| 12 | Pinned sessions | Session Tools: pinned ordering |
| 13 | Notes | Encrypted session and saved-server notes; no password collection |
| 14 | Command favorites | Session Tools: user-triggered permitted server commands |
| 15 | Join sequences | Session Tools: up to five delayed server commands on connection |
| 16 | Reconnect explanations | Worker diagnostics, classified errors, bounded network retries; no automatic kick/ban evasion |
| 17 | Health / death alerts | Worker events to configured notification channels |
| 18 | Chat filters | Logs & chat: text search and message-kind filter |
| 19 | Session reports | Tools: select time range, JSON export with email/token-shaped values redacted |
| 20 | Mobile PWA | Web manifest, icon, service worker, responsive pages; APIs and private workspaces are never cached offline |
| 21 | Discord account link | Settings one-time code plus signed `/afk-link`; configured application |
| 22 | Discord controls | `/afk-status`, `/afk-start`, `/afk-stop`; owner-bound, private responses |
| 23 | Private status cards | Revocable links exposing status and connection time, never account or server details |
| 24 | Community directory | Saved servers: DNS-verified owner claims and explicit opt-in listings with rules |
| 25 | Feature board | Community: proposals, votes and administrator statuses |
| 26 | Changelog / experiments | Community and admin publishing; experimental entries require user opt-in |
| 27 | Command palette | Header button or Ctrl/Cmd+K |
| 28 | Tiny terminal | Footer or Ctrl+backtick; fixed workspace commands only, no shell execution |
| 29 | Themes | Settings: peach, mint, lilac, high contrast |
| 30 | Quiet hours | Settings: timezone, quiet start/end, notification preferences |
| 31 | Custom slot packs | Plans: recurring per-slot Stripe checkout; configured price |
| 32 | Annual plans | Plans: annual Plus/Pro checkout; configured prices |
| 33 | Teams | Teams: separate logins, accepted invitations, viewer/operator roles and owner slot pool; shared sessions never expose Microsoft sign-in codes |
| 34 | Gifts | Plans: purchased or admin-issued one-time codes, redeemable bonus slots; configured gift price for purchases |
| 35 | Prorated changes | Stripe customer-portal confirmation flow; provider settings determine proration |
| 36 | Referrals | Fixed verified-member slot reward, plus optional configured Stripe referral coupon |
| 37 | Service status | Public status dialog, `/api/status`, incidents and region heartbeat |
| 38 | Capacity queue | FIFO queue, position, reserved user slots, capacity-aware dispatcher |
| 39 | Multiple regions | Admin region registry plus `agent.mjs` runtime; additional host required |
| 40 | Worker draining | Admin gradual drain to queue with maintenance notices; reconnect rather than live socket migration |
| 41 | Audit log | Admin actions, support access, plan/role/security changes and integration updates |
| 42 | Data deletion | Self-service deletion plus admin removal; current credentials removed from primary and regional workers; backup retention documented |
| 43 | Log retention | User preference bounded by operator maximum, periodic pruning and manual clear |
| 44 | Diagnostics | Separate DNS/SRV, protocol, authentication, connection and error events |
| 45 | Server-owner tools | DNS proof, opt-in directory, unwanted-connection reports and operator hostname blocks |
| 46 | Maintenance mode | Pause starts, publish notices, drain and resume queued connections |
| 47 | Abuse controls | Password/rate limits, ownership/role checks, optional verified-email requirement, public-destination pinning, per-user concurrency and global/region capacity |
| 48 | Encrypted off-server backups | Daily encrypted S3-compatible archive, on-demand run/status, restore utility; bucket and key required |

The administrator support panel additionally manages website logins, reset links, roles, plans, explicit slot overrides, suspension, session controls/chat/target settings, stored Minecraft-profile disconnection, schedule/profile cleanup, notification disconnection, email-verification state, and account deletion. Existing passwords, hashes, Microsoft codes, and Microsoft token caches are not exposed by its APIs.
