# Ideas for AFK by nthng works.

Every plan keeps unlimited time. Charge primarily for concurrent session slots; keep account security and essential controls available to everyone. These are future ideas, not a list of shipped features.

## The first things I would add

1. **Discord disconnect alerts** — say which account disconnected, why, and whether reconnect is pending. Keep authentication codes and chat out of notifications.
2. **Saved server profiles** — name, address, version, icon, notes, and permitted AFK rules in one place.
3. **Live player card** — health, hunger, dimension, position, ping, and connection status for each account.
4. **Account readiness check** — check Java ownership, profile availability, expired sign-in, and target server reachability before starting.
5. **Session timeline** — a clear history of joins, restarts, disconnections, sign-ins, and errors.
6. **A small world preview** — a read-only 3D view of nearby chunks, loaded only when requested so it does not waste server resources.
7. **Email verification and recovery** — verified addresses, password reset links, and recovery codes.
8. **Passkeys and two-factor authentication** — strong workspace authentication without extra friction.

## Everyday session tools

9. **Start/stop schedules** — optional user-defined schedules, without changing the unlimited-time plan model.
10. **Bulk controls** — start, stop, and restart selected sessions, with a clear slot-availability check.
11. **Session folders and tags** — survival, skyblock, testing, community servers, or any grouping users want.
12. **Pinned sessions** — keep the most-used accounts at the top.
13. **Server notes** — save join instructions, world names, and server-specific commands. Encrypt anything sensitive.
14. **Command favorites** — user-triggered buttons for permitted commands such as `/server survival` or `/home afk`.
15. **Join sequence builder** — explicitly configured server commands after joining, with delays and previews; never automate passwords into public chat.
16. **Smart reconnect explanations** — distinguish network outages, server restarts, bans, full servers, version mismatches, and expired authentication. Never automatically evade kicks or bans.
17. **Health and death alerts** — notify the user when attention is needed.
18. **Chat search and filters** — separate system messages, player chat, mentions, and errors.
19. **Downloadable session reports** — export a selected time range with sensitive values redacted.
20. **Mobile home-screen app** — an installable PWA with quick status and controls, still entirely web based.

## Community and product character

21. **Discord account connection** — link notification destinations and optional login.
22. **Discord bot controls** — securely start and stop your own sessions, without exposing Minecraft credentials.
23. **Shareable status cards** — opt-in, read-only session health cards with server addresses and usernames hidden by default.
24. **Community server directory** — only list servers that explicitly allow the service, with their published rules.
25. **Feature request board** — suggest, discuss, and vote on improvements.
26. **Changelog and experimental features** — a small, honest release log with opt-in previews.
27. **Command palette** — Ctrl/Cmd+K to jump to sessions, logs, accounts, and common actions.
28. **A tiny terminal** — safe app commands such as `sessions`, `status`, `help`, and `stop <name>`; never a VPS shell.
29. **Workspace themes** — peach, mint, lilac, and high-contrast variants within the Nthng Works style.
30. **Quiet-hours notifications** — suppress routine messages while still showing critical account-security events.

## Paid options that preserve the simple model

31. **Custom slot packs** — buy the exact number of concurrent accounts you need.
32. **Annual billing** — a straightforward discount; no time quotas or expiring usage credits.
33. **Family or team workspace** — shared slot pool, separate logins, role-based permissions, and account ownership boundaries.
34. **Gift subscriptions** — give someone extra slots without exchanging account credentials.
35. **Prorated plan changes** — clear upgrade/downgrade dates and slot consequences before checkout.
36. **Referral discounts** — fixed, transparent discounts rather than fake usage limits.

## Operations and trust

37. **Service status page** — worker availability, authentication incidents, and deployment notices.
38. **Capacity queue** — show where a session is waiting and why; never claim it is online before it joins.
39. **Multiple worker regions** — choose a location closer to the Minecraft server, with clear region capacity.
40. **Worker draining** — deploy updates by moving or gracefully restarting sessions in batches with advance notices.
41. **Owner audit log** — track administrative access, grants, billing changes, and session operations.
42. **Self-service data deletion** — remove the workspace, credentials, sessions, and logs with a documented backup-retention period.
43. **Configurable log retention** — let users clear logs and choose privacy-friendly defaults.
44. **Connection diagnostics** — show DNS, SRV, network, protocol, authentication, and server rejection as separate steps.
45. **Server-owner tools** — allowlist participation, verify an owned server, and report unwanted connections.
46. **Maintenance mode** — pause new connections, announce a restart, and resume desired sessions afterward.
47. **Abuse prevention** — email verification, signup protections, per-user connection limits, and clear reports without collecting unnecessary personal data.
48. **Automatic encrypted backups** — off-server database and credential backups with tested restore procedures and separate key management.

My next release would focus on disconnect alerts, saved server profiles, live health cards, and account recovery. They make the service easier to trust and use every day before adding more novelty.
