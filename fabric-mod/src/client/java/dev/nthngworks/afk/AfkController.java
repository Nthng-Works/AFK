package dev.nthngworks.afk;

import com.google.gson.Gson;
import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.mojang.brigadier.arguments.StringArgumentType;
import com.mojang.blaze3d.platform.InputConstants;
import java.io.IOException;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.function.Consumer;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.command.v2.ClientCommandRegistrationCallback;
import net.fabricmc.fabric.api.client.command.v2.ClientCommands;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.keymapping.v1.KeyMappingHelper;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;

public final class AfkController implements ClientModInitializer {
    record Account(String id, String name, String username, String host, String status) {}
    final BridgeClient bridge = new BridgeClient();
    final List<Account> accounts = new ArrayList<>();
    final Set<String> selected = new LinkedHashSet<>();
    private final Path config = FabricLoader.getInstance().getConfigDir().resolve("nthng-afk-controller.json");
    private KeyMapping panelKey, stopKey;
    boolean mirroring, mirrorActions = true;
    String status = "Not linked. Open Link workspace to begin.";
    private JsonObject pendingLink;
    private boolean polling, frameBusy, sentMovement, previousAttack, previousUse, previousDrop;
    private String pendingInteraction;
    private long nextPoll, nextFrame, linkGeneration, controlGeneration;
    private long lastFailure;
    private Object sourceConnection;

    @Override public void onInitializeClient() {
        load();
        var category = KeyMapping.Category.register(Identifier.fromNamespaceAndPath("nthng-afk-controller", "controls"));
        panelKey = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.nthng-afk-controller.panel", InputConstants.Type.KEYBOARD, InputConstants.KEY_F8, category));
        stopKey = KeyMappingHelper.registerKeyMapping(new KeyMapping("key.nthng-afk-controller.stop", InputConstants.Type.KEYBOARD, InputConstants.KEY_F9, category));
        ClientCommandRegistrationCallback.EVENT.register((dispatcher, context) -> dispatcher.register(
                ClientCommands.literal("nthng")
                    .executes(c -> { open(); return 1; })
                    .then(ClientCommands.literal("link").executes(c -> { link(); return 1; }))
                    .then(ClientCommands.literal("stop").executes(c -> { stop(); return 1; }))
                    .then(ClientCommands.literal("chat").then(ClientCommands.argument("message", StringArgumentType.greedyString()).executes(c -> {
                        JsonObject p = new JsonObject(); p.addProperty("text", StringArgumentType.getString(c, "message")); action("chat", p); return 1;
                    })))
                    .then(ClientCommands.literal("refresh").executes(c -> { refresh(); return 1; }))
                    .then(ClientCommands.literal("unlink").executes(c -> { unlink(); return 1; }))));
        ClientTickEvents.END_CLIENT_TICK.register(this::tick);
    }

    private void load() {
        if (!Files.exists(config)) return;
        try {
            var data = new Gson().fromJson(Files.readString(config), JsonObject.class);
            if (data.has("token") && data.get("token").getAsString().matches("[a-f0-9]{64}")) {
                bridge.token = data.get("token").getAsString(); status = "Workspace linked. Refresh to load accounts.";
            }
        } catch (IOException | RuntimeException e) { status = "Unable to read controller link. Please link again."; }
    }

    private void save() throws IOException {
        if (bridge.token.isEmpty()) { Files.deleteIfExists(config); return; }
        var data = new JsonObject(); data.addProperty("token", bridge.token);
        Files.createDirectories(config.getParent());
        Path temporary = Files.createTempFile(config.getParent(), ".nthng-controller-", ".tmp");
        try {
            try { Files.setPosixFilePermissions(temporary, PosixFilePermissions.fromString("rw-------")); }
            catch (UnsupportedOperationException ignored) { /* Windows inherits the user's config-directory ACL. */ }
            Files.writeString(temporary, data.toString());
            Files.move(temporary, config, StandardCopyOption.REPLACE_EXISTING);
        } finally { Files.deleteIfExists(temporary); }
    }

    void open() {
        var client = Minecraft.getInstance();
        pause();
        client.gui.setScreen(new ControllerScreen(this));
        if (!bridge.token.isEmpty()) refresh();
    }

    void tell(String text) {
        status = text;
        var client = Minecraft.getInstance();
        if (client.player != null) client.player.sendSystemMessage(Component.literal("[nthng AFK] " + text));
    }

    private void failure(Throwable error) {
        while (error.getCause() != null) error = error.getCause();
        String text = error instanceof IllegalStateException ? error.getMessage() : "Connection failed. Mirroring stopped; check your connection and workspace link.";
        if (System.currentTimeMillis() - lastFailure > 3000) { lastFailure = System.currentTimeMillis(); tell(text); }
        else status = text;
    }

    private void handle(CompletableFuture<JsonObject> future, Consumer<JsonObject> success) {
        future.whenComplete((data, error) -> Minecraft.getInstance().execute(() -> {
            if (error != null) failure(error); else success.accept(data);
        }));
    }

    void link() {
        stop(); pendingLink = null; long generation = ++linkGeneration;
        handle(bridge.request("device", new JsonObject(), false), data -> {
            if (generation != linkGeneration) return;
            pendingLink = data; nextPoll = 0;
            tell("Approve code " + data.get("code").getAsString() + " at " + BridgeClient.ORIGIN + "/mod-link");
            openBrowser(data.get("url").getAsString());
        });
    }

    static void openBrowser(String url) {
        // URL is fixed to our HTTPS origin; a response cannot navigate elsewhere.
        if (!url.startsWith(BridgeClient.ORIGIN + "/mod-link")) return;
        try {
            if (java.awt.Desktop.isDesktopSupported()) {
                var desktop = java.awt.Desktop.getDesktop();
                if (desktop.isSupported(java.awt.Desktop.Action.BROWSE)) {
                    desktop.browse(URI.create(url));
                    return;
                }
            }
        } catch (IOException | UnsupportedOperationException | SecurityException ignored) {
            // Some launchers do not provide desktop integration. Show the URL
            // locally so linking still works without an automatic browser launch.
        }
        var client = Minecraft.getInstance();
        if (client.player != null)
            client.player.sendSystemMessage(Component.literal("[nthng AFK] Open in your browser: " + url));
    }

    void refresh() {
        if (bridge.token.isEmpty()) { tell("Link your workspace first."); return; }
        long generation = linkGeneration;
        handle(bridge.request("accounts", null, true), data -> {
            if (generation != linkGeneration) return;
            accounts.clear();
            for (var entry : data.getAsJsonArray("sessions")) {
                JsonObject a = entry.getAsJsonObject();
                accounts.add(new Account(a.get("id").getAsString(), a.get("name").getAsString(),
                    a.has("username") && !a.get("username").isJsonNull() ? a.get("username").getAsString() : "",
                    a.get("host").getAsString(), a.get("status").getAsString()));
            }
            selected.retainAll(accounts.stream().map(Account::id).toList());
            status = "Loaded " + accounts.size() + " accounts. Select the ones to control.";
            if (Minecraft.getInstance().gui.screen() instanceof ControllerScreen screen) screen.rebuild();
        });
    }

    private JsonObject command(String action, JsonObject params, List<String> ids) {
        JsonArray array = new JsonArray(); ids.forEach(array::add);
        var body = new JsonObject(); body.add("ids", array); body.addProperty("action", action); body.add("params", params); return body;
    }

    void action(String name, JsonObject params) {
        if (bridge.token.isEmpty() || selected.isEmpty()) { tell("Link your workspace and select accounts first."); return; }
        handle(bridge.request("control", command(name, params, List.copyOf(selected)), true), data -> {
            int ok = 0; String error = "";
            for (var result : data.getAsJsonArray("results")) {
                var r = result.getAsJsonObject();
                if (r.get("ok").getAsBoolean()) ok++; else if (error.isEmpty()) error = r.get("error").getAsString();
            }
            tell(name + ": " + ok + " succeeded" + (error.isEmpty() ? "." : "; " + error));
        });
    }

    void startMirroring() {
        var client = Minecraft.getInstance();
        if (bridge.token.isEmpty() || selected.isEmpty()) { tell("Link your workspace and select accounts first."); return; }
        if (client.player == null || client.getConnection() == null) { tell("Join a world before starting mirroring."); return; }
        controlGeneration++; mirroring = true; sourceConnection = client.getConnection(); nextFrame = 0;
        client.gui.setScreen(null);
        tell("Mirroring " + selected.size() + " selected accounts. F9 stops. F8 opens controls.");
    }

    void stop() { mirroring = false; controlGeneration++; pause(); status = "Mirroring stopped."; }

    private void pause() {
        previousAttack = previousUse = previousDrop = false; pendingInteraction = null;
        if (!sentMovement || selected.isEmpty() || bridge.token.isEmpty()) return;
        sentMovement = false;
        // Stop is best-effort; each server movement frame also expires after 650 ms.
        bridge.request("control", command("stop", new JsonObject(), List.copyOf(selected)), true)
            .exceptionally(error -> null);
    }

    void toggle(String id) { stop(); if (!selected.remove(id)) selected.add(id); }

    void unlink() {
        stop(); pendingLink = null; linkGeneration++;
        if (!bridge.token.isEmpty()) bridge.request("unlink", new JsonObject(), true).exceptionally(error -> null);
        bridge.token = ""; selected.clear(); accounts.clear();
        try { save(); tell("Controller link removed."); }
        catch (IOException e) { tell("Link removed from memory. Delete config/nthng-afk-controller.json manually; local file could not be removed."); }
    }

    private void tick(Minecraft client) {
        while (stopKey.consumeClick()) { stop(); tell("Mirroring stopped."); }
        while (panelKey.consumeClick()) open();
        long now = System.currentTimeMillis();
        if (pendingLink != null && !polling && now >= nextPoll) {
            if (now >= pendingLink.get("expires").getAsLong()) { pendingLink = null; tell("Link expired. Request a new link."); }
            else {
                polling = true; nextPoll = now + 2500; long generation = linkGeneration;
                var poll = new JsonObject(); poll.add("id", pendingLink.get("id")); poll.add("poll", pendingLink.get("poll"));
                bridge.request("poll", poll, false).whenComplete((data, error) -> client.execute(() -> {
                    polling = false;
                    if (generation != linkGeneration) return;
                    if (error != null) { pendingLink = null; failure(error); }
                    else if (data.has("token")) {
                        bridge.token = data.get("token").getAsString(); pendingLink = null;
                        try { save(); tell("Workspace linked. Open F8 to select accounts."); }
                        catch (IOException e) { tell("Linked for this game session; saving the local link failed."); }
                        refresh();
                    }
                }));
            }
        }
        if (!mirroring) return;
        if (client.player == null || client.getConnection() != sourceConnection) { stop(); return; }
        if (client.gui.screen() != null || !client.isWindowActive()) { pause(); return; }
        // Sample edges every game tick, even between outgoing movement frames.
        var options = client.options;
        boolean attack = options.keyAttack.isDown(), use = options.keyUse.isDown(), drop = options.keyDrop.isDown();
        if (mirrorActions && pendingInteraction == null) {
            if (attack && !previousAttack) pendingInteraction = "primary";
            else if (use && !previousUse) pendingInteraction = "secondary";
            else if (drop && !previousDrop) pendingInteraction = "drop-held";
        }
        previousAttack = attack; previousUse = use; previousDrop = drop;
        if (frameBusy || now < nextFrame) return;
        nextFrame = now + 200;
        var held = new JsonArray();
        if (options.keyUp.isDown()) held.add("forward");
        if (options.keyDown.isDown()) held.add("back");
        if (options.keyLeft.isDown()) held.add("left");
        if (options.keyRight.isDown()) held.add("right");
        if (options.keyJump.isDown()) held.add("jump");
        if (options.keyShift.isDown()) held.add("sneak");
        if (client.player.isSprinting()) held.add("sprint");
        double yaw = Math.PI - Math.toRadians(client.player.getYRot());
        var params = new JsonObject(); params.add("keys", held);
        params.addProperty("yaw", Math.atan2(Math.sin(yaw), Math.cos(yaw)));
        params.addProperty("pitch", Math.max(-Math.PI / 2, Math.min(Math.PI / 2, -Math.toRadians(client.player.getXRot()))));
        params.addProperty("slot", client.player.getInventory().getSelectedSlot());
        params.addProperty("attackHeld", mirrorActions && attack);
        String interaction = mirrorActions ? pendingInteraction : null; pendingInteraction = null;
        List<String> ids = List.copyOf(selected); long generation = controlGeneration;
        frameBusy = true; sentMovement = true;
        // One frame at a time: slow networks never accumulate stale movement.
        bridge.request("control", command("mirror", params, ids), true)
            .whenComplete((data, error) -> client.execute(() -> {
                frameBusy = false;
                if (generation != controlGeneration) { pause(); return; }
                if (error != null) { stop(); failure(error); return; }
                String firstError = null; int ok = 0;
                for (var entry : data.getAsJsonArray("results")) {
                    var result = entry.getAsJsonObject();
                    if (result.get("ok").getAsBoolean()) ok++;
                    else if (firstError == null) firstError = result.get("error").getAsString();
                }
                if (ok == 0) { stop(); tell(firstError == null ? "No selected accounts are online." : firstError); return; }
                status = "Mirroring " + ok + "/" + ids.size() + " accounts · F9 stops";
                if (interaction != null && mirroring && client.gui.screen() == null && client.isWindowActive()) {
                    handle(bridge.request("control", command(interaction, new JsonObject(), ids), true), result -> {
                        for (var entry : result.getAsJsonArray("results")) {
                            var r = entry.getAsJsonObject();
                            if (!r.get("ok").getAsBoolean()) { status = r.get("error").getAsString(); break; }
                        }
                    });
                }
            }));
    }
}
