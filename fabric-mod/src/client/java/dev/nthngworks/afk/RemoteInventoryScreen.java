package dev.nthngworks.afk;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import java.util.ArrayList;
import java.util.List;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.core.component.DataComponents;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;

/** A server-authoritative remote inventory. Never touches the local player's menu. */
final class RemoteInventoryScreen extends Screen {
    private record RemoteItem(ItemStack icon, String name, String label, int count, List<String> lore, boolean unknown) {}
    private record Cell(int slot, int x, int y) {}
    private record Heading(String text, int y) {}
    private static final int SLOT = 22, COLUMNS = 9, GRID_WIDTH = SLOT * COLUMNS;
    private final AfkController controller;
    private final AfkController.Account account;
    private final List<RemoteItem> items = new ArrayList<>();
    private final List<Cell> cells = new ArrayList<>();
    private final List<Heading> headings = new ArrayList<>();
    private final List<Button> mutationButtons = new ArrayList<>();
    private JsonArray groups = new JsonArray();
    private RemoteItem cursor;
    private String revision = "", windowTitle = "Loading inventory…", status = "Fetching this account's inventory…";
    private int windowId, selected = -1, hoveredSlot = -1, scroll, contentHeight;
    private int pressSlot = -1, pressButton, pressModifiers;
    private String pressRevision = "";
    private boolean pending, closed, stale = true;
    private long nextRefresh;

    RemoteInventoryScreen(AfkController controller, AfkController.Account account) {
        super(Component.literal(account.name() + " / inventory"));
        this.controller = controller; this.account = account;
    }

    @Override protected void init() {
        closed = false; pressSlot = -1; mutationButtons.clear();
        int w = Math.min(430, width - 24), x = (width - w) / 2, third = (w - 8) / 3;
        mutationButtons.add(button("Drop one", x, height - 52, third, () -> drop(false)));
        mutationButtons.add(button("Drop stack", x + third + 4, height - 52, third, () -> drop(true)));
        mutationButtons.add(button("Drop cursor stack", x + 2 * (third + 4), height - 52, third, () -> {
            if (cursor != null) mutate("drop-cursor", new JsonObject());
        }));
        mutationButtons.add(button("Close container", x, height - 28, third, () -> mutate("close-window", new JsonObject())));
        button("Refresh", x + third + 4, height - 28, third, this::refresh);
        button("Back to accounts", x + 2 * (third + 4), height - 28, third, this::onClose);
        layout();
        if (revision.isEmpty() && !pending) refresh();
    }

    private Button button(String text, int x, int y, int width, Runnable action) {
        return addRenderableWidget(Button.builder(Component.literal(text), button -> action.run()).bounds(x, y, width, 20).build());
    }

    private int top() { return 58; }
    private int bottom() { return Math.max(top() + 22, height - 85); }
    private int left() { return (width - GRID_WIDTH) / 2; }
    private boolean editable() { return !closed && !pending && !stale && !revision.isEmpty(); }

    private static String text(JsonObject object, String key, String fallback) {
        JsonElement value = object.get(key); return value == null || value.isJsonNull() ? fallback : value.getAsString();
    }

    private RemoteItem decode(JsonElement element) {
        if (element == null || element.isJsonNull()) return null;
        var object = element.getAsJsonObject();
        String name = text(object, "name", "unknown"), label = text(object, "label", name);
        int count = object.has("count") ? object.get("count").getAsInt() : 1;
        var id = Identifier.tryParse(name.contains(":") ? name : "minecraft:" + name);
        boolean unknown = id == null || !BuiltInRegistries.ITEM.containsKey(id);
        var icon = new ItemStack(unknown ? Items.BARRIER : BuiltInRegistries.ITEM.getValue(id), Math.max(1, Math.min(999, count)));
        icon.set(DataComponents.CUSTOM_NAME, Component.literal(label));
        if (object.has("damage") && object.get("damage").getAsInt() > 0) {
            int damage = object.get("damage").getAsInt();
            int maxDamage = object.has("maxDamage") ? object.get("maxDamage").getAsInt() : 0;
            if (maxDamage > 0) icon.set(DataComponents.MAX_DAMAGE, maxDamage);
            icon.set(DataComponents.DAMAGE, damage);
        }
        if (object.has("enchanted") && object.get("enchanted").getAsBoolean()) icon.set(DataComponents.ENCHANTMENT_GLINT_OVERRIDE, true);
        List<String> lore = new ArrayList<>();
        if (object.has("lore")) for (var line : object.getAsJsonArray("lore")) lore.add(line.getAsString());
        return new RemoteItem(icon, name, label, count, lore, unknown);
    }

    private void accept(JsonObject data) {
        var window = data.getAsJsonObject("window");
        int nextId = window.get("id").getAsInt();
        if (!revision.isEmpty() && nextId != windowId) { selected = -1; scroll = 0; pressSlot = -1; }
        windowId = nextId; windowTitle = text(window, "title", "Inventory");
        revision = data.get("revision").getAsString(); cursor = decode(window.get("cursor"));
        items.clear();
        for (var slot : window.getAsJsonArray("slots")) items.add(decode(slot));
        groups = data.getAsJsonArray("groups"); stale = false;
        if (selected >= items.size()) selected = -1;
        layout();
    }

    private void layout() {
        cells.clear(); headings.clear(); int y = 0;
        for (var element : groups) {
            var group = element.getAsJsonObject();
            headings.add(new Heading(text(group, "label", "Inventory"), y)); y += 13;
            var slots = group.getAsJsonArray("slots");
            for (int i = 0; i < slots.size(); i++) cells.add(new Cell(slots.get(i).getAsInt(), (i % COLUMNS) * SLOT, y + (i / COLUMNS) * SLOT));
            y += ((slots.size() + COLUMNS - 1) / COLUMNS) * SLOT + 8;
        }
        contentHeight = y; clampScroll();
    }

    private void clampScroll() { scroll = Math.max(0, Math.min(scroll, Math.max(0, contentHeight - (bottom() - top())))); }
    private RemoteItem item(int slot) { return slot >= 0 && slot < items.size() ? items.get(slot) : null; }

    private int hit(double x, double y) {
        if (y < top() || y >= bottom()) return -1;
        for (var cell : cells) {
            int cx = left() + cell.x(), cy = top() + cell.y() - scroll;
            if (x >= cx && x < cx + SLOT && y >= cy && y < cy + SLOT) return cell.slot();
        }
        return -1;
    }

    private void request(String action, JsonObject params) {
        if (pending || closed) return;
        var payload = new JsonObject(); payload.addProperty("id", account.id()); payload.addProperty("action", action);
        if (!action.equals("inventory")) {
            payload.addProperty("windowId", windowId); payload.addProperty("revision", revision); payload.add("params", params);
        }
        pending = true; status = action.equals("inventory") ? "Refreshing…" : "Waiting for the Minecraft server…";
        controller.bridge.request("inventory", payload, true).whenComplete((data, error) -> Minecraft.getInstance().execute(() -> {
            pending = false;
            if (closed) return;
            nextRefresh = System.currentTimeMillis() + 1200;
            if (error != null) {
                Throwable cause = error;
                while (cause.getCause() != null) cause = cause.getCause();
                status = cause instanceof IllegalStateException ? cause.getMessage() : "Inventory connection failed. Refresh before editing.";
                stale = true; pressSlot = -1; return;
            }
            try { accept(data); status = "Live · " + account.name() + " · " + (cursor == null ? "Cursor empty" : "Holding " + cursor.label()); }
            catch (RuntimeException e) { stale = true; status = "Unable to read this inventory. Refresh before editing."; }
        }));
    }

    private void refresh() { request("inventory", new JsonObject()); }
    private void mutate(String action, JsonObject params) { if (editable()) request(action, params); }

    private void click(int slot, int button, boolean shift) {
        var params = new JsonObject(); params.addProperty("slot", slot); params.addProperty("right", button == 1); params.addProperty("shift", shift);
        mutate("click", params);
    }

    private void drop(boolean stack) {
        if (item(selected) == null) { status = "Select a populated slot first (middle-click selects without moving)."; return; }
        var params = new JsonObject(); params.addProperty("slot", selected); params.addProperty("stack", stack); mutate("drop", params);
    }

    @Override public void tick() {
        super.tick();
        if (!pending && pressSlot < 0 && System.currentTimeMillis() >= nextRefresh) refresh();
        for (var button : mutationButtons) button.active = editable();
    }

    @Override public boolean mouseClicked(MouseButtonEvent event, boolean doubleClick) {
        int slot = hit(event.x(), event.y());
        if (slot >= 0) {
            selected = slot;
            if (event.button() == 2) { status = "Selected slot " + slot + (item(slot) == null ? " (empty)" : " · " + item(slot).label()); return true; }
            if (editable() && (event.button() == 0 || event.button() == 1)) {
                pressSlot = slot; pressButton = event.button(); pressModifiers = event.modifiers(); pressRevision = revision;
            }
            return true;
        }
        return super.mouseClicked(event, doubleClick);
    }

    @Override public boolean mouseDragged(MouseButtonEvent event, double deltaX, double deltaY) {
        return pressSlot >= 0 || super.mouseDragged(event, deltaX, deltaY);
    }

    @Override public boolean mouseReleased(MouseButtonEvent event) {
        if (pressSlot >= 0) {
            int source = pressSlot; pressSlot = -1;
            int target = hit(event.x(), event.y());
            if (!editable() || !revision.equals(pressRevision) || event.button() != pressButton || target < 0) return true;
            boolean shift = (pressModifiers & 1) != 0;
            if (target != source && pressButton == 0 && !shift && cursor == null && item(source) != null) {
                var params = new JsonObject(); params.addProperty("slot", source); params.addProperty("to", target); mutate("move-item", params);
            } else click(target, pressButton, shift);
            return true;
        }
        return super.mouseReleased(event);
    }

    @Override public boolean mouseScrolled(double x, double y, double horizontal, double vertical) {
        if (pressSlot >= 0) return true;
        scroll -= (int) Math.round(vertical * SLOT * 2); clampScroll(); return true;
    }

    @Override public boolean keyPressed(KeyEvent event) {
        if (minecraft.options.keyDrop.matches(event)) {
            // Same drop binding as the local game; Ctrl requests a whole stack.
            if (hoveredSlot >= 0) selected = hoveredSlot;
            drop((event.modifiers() & 2) != 0); return true;
        }
        return super.keyPressed(event);
    }

    private void drawItem(GuiGraphicsExtractor graphics, RemoteItem item, int x, int y) {
        if (item == null) return;
        graphics.item(item.icon(), x, y);
        graphics.itemDecorations(font, item.icon(), x, y, item.count() > 1 ? Integer.toString(item.count()) : "");
    }

    @Override public void extractRenderState(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float delta) {
        super.extractRenderState(graphics, mouseX, mouseY, delta);
        int x = Math.max(12, (width - Math.min(430, width - 24)) / 2);
        graphics.text(font, font.plainSubstrByWidth(account.name() + " / remote inventory", width - 24), x, 10, 0xFFF59878, true);
        graphics.text(font, font.plainSubstrByWidth(windowTitle, width - 24), x, 24, 0xFFFFFFFF, true);
        graphics.text(font, font.plainSubstrByWidth(status, width - 24), x, 38, stale ? 0xFFFFB49A : 0xFFBDCCD8, false);
        graphics.fill(left() - 6, top() - 2, left() + GRID_WIDTH + 6, bottom() + 2, 0xDD17212B);
        graphics.enableScissor(left() - 5, top(), left() + GRID_WIDTH + 5, bottom());
        for (var heading : headings) graphics.text(font, heading.text(), left(), top() + heading.y() - scroll, 0xFFCBD9E3, false);
        int hovered = hit(mouseX, mouseY); hoveredSlot = hovered;
        for (var cell : cells) {
            int sx = left() + cell.x(), sy = top() + cell.y() - scroll;
            graphics.fill(sx, sy, sx + SLOT - 1, sy + SLOT - 1, cell.slot() == selected ? 0xFF91664B : 0xFF394956);
            graphics.fill(sx + 1, sy + 1, sx + SLOT - 2, sy + SLOT - 2, 0xFF101820);
            drawItem(graphics, item(cell.slot()), sx + 3, sy + 3);
            if (cell.slot() == hovered) graphics.fill(sx + 1, sy + 1, sx + SLOT - 2, sy + SLOT - 2, 0x44FFFFFF);
        }
        graphics.disableScissor();
        if (contentHeight > bottom() - top()) {
            int track = bottom() - top(), thumb = Math.max(12, track * track / contentHeight);
            int thumbY = top() + (track - thumb) * scroll / Math.max(1, contentHeight - track);
            graphics.fill(left() + GRID_WIDTH + 8, top(), left() + GRID_WIDTH + 11, bottom(), 0xFF253644);
            graphics.fill(left() + GRID_WIDTH + 8, thumbY, left() + GRID_WIDTH + 11, thumbY + thumb, 0xFFF59878);
        }
        graphics.text(font, font.plainSubstrByWidth("Left: pick/place · Right: split/place one · Shift: transfer", width - 24), x, height - 77, 0xFFBDCCD8, false);
        graphics.text(font, font.plainSubstrByWidth("Drag: move stack · Middle: select · Q: drop · Scroll: more slots", width - 24), x, height - 65, 0xFFBDCCD8, false);
        RemoteItem carried = cursor != null ? cursor : pressSlot >= 0 && pressButton == 0 ? item(pressSlot) : null;
        if (carried != null) { graphics.nextStratum(); drawItem(graphics, carried, mouseX + 6, mouseY + 6); }
        else if (hovered >= 0 && item(hovered) != null) {
            var remote = item(hovered); List<Component> tooltip = new ArrayList<>();
            tooltip.add(Component.literal(remote.label())); tooltip.add(Component.literal(remote.name() + " · " + remote.count() + " items"));
            for (String line : remote.lore()) tooltip.add(Component.literal(line));
            if (remote.unknown()) tooltip.add(Component.literal("Item unavailable in this client version; placeholder icon."));
            tooltip.add(Component.literal("Remote slot " + hovered)); graphics.setComponentTooltipForNextFrame(font, tooltip, mouseX, mouseY);
        }
    }

    @Override public boolean isPauseScreen() { return false; }
    @Override public void removed() { closed = true; pressSlot = -1; super.removed(); }
    @Override public void onClose() {
        // Closing this UI never drops a remote cursor stack or closes a server menu.
        closed = true; minecraft.gui.setScreen(new ControllerScreen(controller));
    }
}
