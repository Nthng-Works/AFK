# nthng AFK Controller — Fabric 26.3

Client-only source project for selecting Nthng AFK sessions and mirroring controls from your normal Minecraft client. The AFK accounts remain connected on the VPS. The mod uses a dedicated HTTPS controller bridge; no extra Minecraft server plugin is required.

**This source has not been built or tested.** Building and testing are left to you as requested. No compiled JAR is included.

## Requirements and building

- Minecraft Java **26.3** with Fabric Loader **0.20.1 or later**.
- Fabric API **0.170.0+26.3**.
- JDK **25** for development. The included Gradle wrapper selects Gradle 9.9.4.
- Versions follow Fabric's 26.3 example project. Loom is pinned to the example's `1.20-SNAPSHOT`; a snapshot can change upstream. Change `gradle.properties` if you prefer a specific compatible release.

When you are ready, run `./gradlew build` (Linux/macOS) or `.\gradlew.bat build` (Windows) from this directory. The installable mod will be `build/libs/nthng-afk-controller-0.4.0.jar`. Replace the old controller JAR with this one and keep Fabric API in your client's `mods` directory. Do not install both controller versions or the sources JAR.

## Server integration must be deployed first

The parent AFK application includes new `lib/mod-bridge.mjs`, `/mod-link`, and a worker `mirror` action in this change. Deploy the parent application, including its workers, before linking the mod. Existing workers need restarting to pick up the new action. Controller database tables are created automatically when the server starts. No mod build is part of the application deployment.

The API origin is fixed to `https://afk.nthngworks.dev` in `BridgeClient.java`; change that constant for a separate development environment. The client follows no HTTP redirects and sends credentials only to that origin.

## Use

1. Join a world with your usual player account. Use **F8** or `/nthng` to open the controller.
2. Click **Link workspace**. Your browser opens the website. Sign in normally, return to that page and approve the code displayed in Minecraft. Linking expires after ten minutes.
3. Return to Minecraft. Linking finishes automatically. Click **Refresh**, then click the accounts you want selected, or **Select online**.
4. Click **Mirror selected** and play normally. Selected accounts receive WASD, jumping, sneaking, sprinting, camera direction and hotbar selection five times a second. **F9** or `/nthng stop` disables mirroring immediately.
5. **Actions ON** also mirrors attack/mine, interact/use/place and drop-one button presses. The server resolves interactions using each remote account's own crosshair and surroundings, not your player's entity IDs or coordinates. Mining stops when you release attack or movement frames expire. Use-item presses last 500 ms; sustained bow/shield/food use is not continuously mirrored yet.
6. Send chat or server commands with the panel's text field or `/nthng chat <text>`. Normal chat is deliberately not broadcast automatically.

F8 pauses movement while you select accounts. Opening any game screen or losing window focus releases held movement and pauses sending until you return to gameplay. Disconnecting or changing your server connection disables mirroring. Each frame expires on the server after 650 ms if further updates stop. Saved account selections are restored when Minecraft restarts. Movement is never resumed automatically.

The **Start accounts** button uses the existing slot limits and ten-second account connection spacing. **Disconnect selected** stops their AFK connections; F9 only stops controlling them.

## Saved workspaces and design

Version 0.3.0 adds a Nthng Works control room with dark panels, peach highlights, mint online indicators, account cards, search, an online filter, hover tooltips and themed controls. The inventory uses matching styling, with an item inspector sidebar when the window is large enough.

Your linked workspaces and account selections are saved between launches. The Workspace button opens a saved-workspace picker with the current workspace highlighted. Choose a saved entry to restore it without relinking. Add another with /nthng link; use /nthng unlink to remove the current link. Up to ten workspaces are stored locally. The picker also has Add workspace and Manage links controls. Linking a workspace again updates its saved entry after the account list loads. Mirroring remains off after launch or switching workspaces.

The website keeps an HTTP-only sign-in cookie for 90 days of inactivity and renews it during use. Microsoft credentials are already cached encrypted per linked account on the VPS and reused/refreshed on reconnects. Keep the existing account profile; creating another profile creates a different credential cache. A launcher instance with a separate Minecraft config folder has its own saved workspaces. Clearing browser cookies or deleting mod configuration removes that device's remembered sign-in. Microsoft can still require fresh authorization for expired or revoked tokens. Regional workers maintain their own encrypted Microsoft cache, so changing worker regions can require one new authorization.

## Live chat for each account

Click **Chat** beside an account in F8, or **Chat** in its inventory screen. This panel reads that account's server messages and outgoing messages, without mixing connection diagnostics into chat. It loads the latest 150 retained messages and polls for new ones about once per second while open. More active feeds catch up in batches. The panel retains up to 500 messages and 2,000 wrapped display lines in memory; the server's normal log retention still applies.

Type a message or `/command` and press **Enter** or **Send**. Sending affects only the named account, regardless of group selection. **Up/Down** in the input recalls messages sent during this chat screen's lifetime. Drafts are kept in memory per account when switching screens, without being saved to disk. Offline accounts can show their retained chat history; sending requires the account to be online.

Scroll or use **Page Up/Page Down** to browse earlier messages. New messages do not pull you away from the history you are reading. Click **Latest** to return to live following. The header has an **Inventory** shortcut, and **Back** returns to the account roster. Mirroring stops when opening these per-account tools.

Version 0.4.0 also suppresses server resource-pack private-use font glyphs in the mod's text. Such glyphs are often full inventory-background images or negative-space instructions, which otherwise draw a displaced second inventory over the remote slot grid. Text and item draws are clipped to their allotted bounds. Real item icons still use the local client's active resource pack; arbitrary server-specific custom GUI artwork and unsupported custom item components are not recreated. Normal readable title and lore text remain available. These changes do not disable your resource pack in normal gameplay.

Deploy the updated `/api/mod/chat` server bridge before using live chat. Version 0.4.0 source has not been built or tested by the assistant.

## Per-account inventory

In F8, click **Inventory** beside any online account. Opening it stops mirroring; inventory actions affect only that account, regardless of your group selection. Refresh the account list if its online status has changed.

- Item icons use Minecraft's native item renderer and your client's active resource pack, including counts, supported durability bars and enchantment glint. Hover for names and server-provided lore. Items unavailable in the controlling client's version show a labelled barrier placeholder. Server-only resource packs, custom item components and custom-model data are not reconstructed.
- **Left click** a slot to pick up or place its stack. **Right click** to split or place one item. **Shift-click** for the server's quick-transfer behavior.
- **Drag** a stack onto another slot to move, merge or swap it. Dragging outside the inventory cancels the gesture and does not drop items.
- **Middle-click** to select a slot without moving it. Then use **Drop one** or **Drop stack**. Your configured drop key (normally **Q**) drops from the hovered slot; **Ctrl+Q** requests the whole stack.
- **Drop cursor stack** drops items currently held by the remote cursor. The cursor stack is rendered beside your mouse.
- Scroll to reach armor, offhand, crafting slots, backpack, hotbar or all slots in a larger open container. **Close container** closes the remote account's server menu.
- The view refreshes about every 1.2 seconds and after edits. Requests are serialized; failed requests disable editing until a fresh snapshot arrives. Each edit includes the expected window and revision so an inventory changed by the server or another controller is rejected.
- **Back to accounts** and Escape close the local inventory screen without deliberately dropping remote items or closing the remote server menu. In-flight edits already sent to the server can still complete.

Deploy the updated bridge and restart existing workers for the `inventory` action before using version 0.2.0. This inventory update has not been built or tested by the assistant.

## What this does and does not mirror

- Accounts move relative to their own positions while facing the same absolute direction as your player. They do not teleport to you, follow a path to you or automatically converge on your location.
- Terrain, latency and starting position can cause accounts to separate. For coordinated movement, begin with your accounts in a similar position and server/world. Your local player must be a different account from the remote sessions.
- The game view is your actual local Minecraft client. The mod does not replace your camera with a remote account's world.
- Inventory rearrangement, container clicks, crafting and chat are not silently copied from your own account. Open an account's **Inventory** panel to edit its slots directly, or use the existing website controls.
- Remote Minecraft protocol compatibility remains the AFK service's responsibility. The controlling client targets 26.3; its version does not automatically upgrade the server-side bot protocol libraries.

## Account links

`config/nthng-afk-controller.json` stores workspace labels, selected accounts, preferences and a controller token for each saved workspace, not your website password or a Microsoft credential. Existing single-token configuration files are migrated automatically. Treat it as private: it allows session controls for your workspace. Saved controller links renew automatically while used and expire after 180 days of inactivity. Remove links at `https://afk.nthngworks.dev/mod-link` or use `/nthng unlink`. Website revocation prevents further requests immediately; existing movement frames expire within 650 ms. Device tokens cannot access billing, administrator APIs, account sign-in data or website authentication APIs. Account ownership and suspension are checked on every request.

## Commands

| Command | Action |
| --- | --- |
| `/nthng` | Open account selector |
| `/nthng link` | Begin browser-based linking |
| `/nthng refresh` | Reload account list |
| `/nthng stop` | Disable mirroring and release movement |
| `/nthng chat <message or /command>` | Send to selected accounts |
| `/nthng unlink` | Revoke this link and remove local token |

Sources for the development target: [Fabric 26.3 example](https://github.com/FabricMC/fabric-example-mod/tree/26.3), [Fabric 26.3 input documentation](https://docs.fabricmc.net/26.3/develop/key-mappings).

Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft.
