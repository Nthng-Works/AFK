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
    private int frameX,frameY,frameW,frameH;
    private boolean wide;

    RemoteInventoryScreen(AfkController controller, AfkController.Account account) {
        super(Component.literal(account.name() + " / inventory"));
        this.controller = controller; this.account = account;
    }

    @Override protected void init() {
        closed = false; pressSlot = -1; mutationButtons.clear();
        frameW=Math.min(720,width-20);frameH=Math.min(460,height-20);frameX=(width-frameW)/2;frameY=(height-frameH)/2;wide=frameW>=500&&frameH>=320;
        button("Chat",frameX+frameW-134,frameY+8,64,18,()->minecraft.gui.setScreen(new RemoteChatScreen(controller,account)));
        int w=wide?158:frameW-24,x=wide?frameX+frameW-170:frameX+12,third=(w-8)/3;
        int actionsY=wide?frameY+frameH-140:frameY+frameH-52;
        mutationButtons.add(button("Drop one", x, actionsY, wide?(w-4)/2:third, () -> drop(false)));
        mutationButtons.add(button("Drop stack", x+(wide?(w+4)/2:third+4), actionsY, wide?(w-4)/2:third, () -> drop(true)));
        mutationButtons.add(button(wide?"Drop held stack":"Drop cursor", wide?x:x+2*(third+4), wide?actionsY+25:actionsY, wide?w:third, () -> {
            if (cursor != null) mutate("drop-cursor", new JsonObject());
        }));
        mutationButtons.add(button("Close container",x,wide?actionsY+50:frameY+frameH-28,wide?w:third,()->mutate("close-window",new JsonObject())));
        button("Refresh",wide?frameX+12:x+third+4,frameY+frameH-28,wide?76:third,this::refresh);
        button("Back to accounts",wide?frameX+frameW-144:x+2*(third+4),frameY+frameH-28,wide?132:third,this::onClose);
        layout();
        if (revision.isEmpty() && !pending) refresh();
    }

    private Button button(String text, int x, int y, int width, Runnable action) {
        var tone=text.startsWith("Drop")?ModUi.Tone.DANGER:ModUi.Tone.NORMAL;
        return addRenderableWidget(new ModUi.ActionButton(text,x,y,width,20,tone,action));
    }

    private int top() { return frameY+65; }
    private int bottom() { return Math.max(top()+22,frameY+frameH-(wide?57:85)); }
    private int left() { return wide?frameX+(frameW-190-GRID_WIDTH)/2:(width-GRID_WIDTH)/2; }
    private boolean editable() { return !closed && !pending && !stale && !revision.isEmpty(); }

    private static String text(JsonObject object, String key, String fallback) {
        JsonElement value = object.get(key); return value == null || value.isJsonNull() ? fallback : value.getAsString();
    }

    private RemoteItem decode(JsonElement element) {
        if (element == null || element.isJsonNull()) return null;
        var object = element.getAsJsonObject();
        String name = text(object, "name", "unknown"), label = ModUi.clean(text(object, "label", name));
        if(label.isBlank())label=name.replace('_',' ');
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
        if (object.has("lore")) for (var line : object.getAsJsonArray("lore")) {String clean=ModUi.clean(line.getAsString());if(!clean.isBlank())lore.add(clean);}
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
        List<JsonObject> ordered=new ArrayList<>();for(var element:groups)ordered.add(element.getAsJsonObject());
        if(windowId==0)ordered.sort(java.util.Comparator.comparingInt(group->switch(text(group,"kind","")){
            case "main"->0;case "hotbar"->1;case "armor"->2;case "offhand"->3;default->4;
        }));
        for (var group : ordered) {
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
        graphics.enableScissor(x,y,x+16,y+16);
        graphics.item(item.icon(), x, y);
        graphics.itemDecorations(font, item.icon(), x, y, item.count() > 1 ? Integer.toString(item.count()) : "");
        graphics.disableScissor();
    }

    @Override public void extractBackground(GuiGraphicsExtractor g,int mx,int my,float delta){
        ModUi.backdrop(g,width,height);ModUi.frame(g,frameX,frameY,frameW,frameH);
        int gridX=wide?frameX+12:left()-9,gridW=wide?frameW-198:GRID_WIDTH+18;
        ModUi.panel(g,gridX,top()-6,gridW,bottom()-top()+12,ModUi.INSET,ModUi.BORDER);
        if(wide)ModUi.panel(g,frameX+frameW-178,top()-6,166,frameH-102,ModUi.PANEL,ModUi.BORDER);
    }

    @Override public void extractRenderState(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float delta) {
        super.extractRenderState(graphics, mouseX, mouseY, delta);
        int x=frameX+16;
        ModUi.label(graphics,font,"nthng works. / INVENTORY",x,frameY+11,frameW-164,ModUi.PEACH);
        ModUi.label(graphics,font,account.name()+" / "+windowTitle,x,frameY+26,frameW-32,ModUi.TEXT);
        ModUi.label(graphics,font,status,x,frameY+41,frameW-32,stale?ModUi.DANGER:ModUi.MUTED);
        ModUi.pill(graphics,font,stale?"STALE":pending?"SYNC":"LIVE",frameX+frameW-61,frameY+9,stale?ModUi.DANGER:ModUi.MINT);
        graphics.enableScissor(left() - 5, top(), left() + GRID_WIDTH + 5, bottom());
        for(var heading:headings){
            int hy=top()+heading.y()-scroll;ModUi.label(graphics,font,heading.text().toUpperCase(java.util.Locale.ROOT),left(),hy,GRID_WIDTH,ModUi.MUTED);
            graphics.fill(left()+Math.min(GRID_WIDTH-8,font.width(ModUi.clean(heading.text()))+12),hy+4,left()+GRID_WIDTH,hy+5,ModUi.BORDER);
        }
        int hovered = hit(mouseX, mouseY); hoveredSlot = hovered;
        for (var cell : cells) {
            int sx = left() + cell.x(), sy = top() + cell.y() - scroll;
            ModUi.panel(graphics,sx,sy,SLOT-1,SLOT-1,cell.slot()==hovered?0xFF263747:0xFF172331,cell.slot()==selected?ModUi.PEACH:0xFF314355);
            drawItem(graphics, item(cell.slot()), sx + 3, sy + 3);
            if(cell.slot()==selected)graphics.fill(sx+4,sy+SLOT-3,sx+SLOT-5,sy+SLOT-2,ModUi.PEACH);
        }
        graphics.disableScissor();
        if (contentHeight > bottom() - top()) {
            int track = bottom() - top(), thumb = Math.max(12, track * track / contentHeight);
            int thumbY = top() + (track - thumb) * scroll / Math.max(1, contentHeight - track);
            graphics.fill(left() + GRID_WIDTH + 8, top(), left() + GRID_WIDTH + 11, bottom(), 0xFF253644);
            graphics.fill(left() + GRID_WIDTH + 8, thumbY, left() + GRID_WIDTH + 11, thumbY + thumb, 0xFFF59878);
        }
        if(wide){
            int ix=frameX+frameW-166,iy=top()+4;
            ModUi.label(graphics,font,"ITEM DETAILS",ix,iy,146,ModUi.MUTED);
            RemoteItem inspected=item(hovered>=0?hovered:selected);
            if(inspected!=null){
                ModUi.panel(graphics,ix,iy+20,30,30,ModUi.INSET,ModUi.BORDER);drawItem(graphics,inspected,ix+7,iy+27);
                ModUi.label(graphics,font,inspected.label(),ix+38,iy+23,106,ModUi.TEXT);
                ModUi.label(graphics,font,inspected.count()+" in stack",ix+38,iy+38,106,ModUi.PEACH);
                if(frameH>=350){
                    int ly=iy+59;ModUi.label(graphics,font,inspected.name(),ix,ly,146,ModUi.MUTED);
                    for(String line:inspected.lore().stream().limit(3).toList()){ly+=13;ModUi.label(graphics,font,line,ix,ly,146,ModUi.MUTED);}
                }
            }else{ModUi.label(graphics,font,"Hover or select an item",ix,iy+27,146,ModUi.TEXT);ModUi.label(graphics,font,"to inspect its details.",ix,iy+41,146,ModUi.MUTED);}
            if(frameH>=410){ModUi.label(graphics,font,"REMOTE CURSOR",ix,frameY+frameH-184,146,ModUi.MUTED);ModUi.label(graphics,font,cursor==null?"Empty":cursor.label(),ix,frameY+frameH-169,146,cursor==null?ModUi.MUTED:ModUi.PEACH);}
        }
        ModUi.label(graphics,font,"Left: move / Right: split / Shift: transfer",x,frameY+frameH-(wide?46:77),frameW-32,ModUi.MUTED);
        if(!wide)ModUi.label(graphics,font,"Drag stacks / Middle: select / Q: drop / Scroll",x,frameY+frameH-65,frameW-32,ModUi.MUTED);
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
