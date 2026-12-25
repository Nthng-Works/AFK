package dev.nthngworks.afk;

import com.google.gson.JsonObject;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;

final class ControllerScreen extends Screen {
    private final AfkController controller;
    private int page;
    private EditBox message;
    private String draft = "";

    ControllerScreen(AfkController controller) {
        super(Component.literal("nthng AFK · Account controller"));
        this.controller = controller;
    }

    void rebuild() {
        if (message != null) draft = message.getValue();
        clearWidgets(); init();
    }

    private Button button(String text, int x, int y, int width, Runnable action) {
        return addRenderableWidget(Button.builder(Component.literal(text), b -> action.run()).bounds(x, y, width, 20).build());
    }

    @Override protected void init() {
        int w = Math.min(440, width - 24), x = (width - w) / 2;
        int rows = Math.max(1, Math.min(6, (height - 164) / 22));
        int pages = Math.max(1, (controller.accounts.size() + rows - 1) / rows);
        page = Math.min(page, pages - 1);
        for (int i = 0; i < rows; i++) {
            int index = page * rows + i;
            if (index >= controller.accounts.size()) break;
            var a = controller.accounts.get(index);
            String label = (controller.selected.contains(a.id()) ? "[x] " : "[ ] ") + a.name()
                    + (a.username().isEmpty() ? "" : " · " + a.username()) + " · " + a.status();
            button(label, x, 50 + i * 22, w - 76, () -> { controller.toggle(a.id()); rebuild(); });
            var inventory = button("Inventory", x + w - 72, 50 + i * 22, 72, () -> {
                controller.stop(); minecraft.gui.setScreen(new RemoteInventoryScreen(controller, a));
            });
            inventory.active = a.status().equals("online");
        }
        int y = 52 + rows * 22, third = (w - 8) / 3;
        button("← " + (page + 1) + "/" + pages, x, y, third, () -> { page = Math.max(0, page - 1); rebuild(); });
        button("Select online", x + third + 4, y, third, () -> {
            controller.stop(); controller.selected.clear();
            controller.accounts.stream().filter(a -> a.status().equals("online")).forEach(a -> controller.selected.add(a.id())); rebuild();
        });
        button("Next →", x + 2 * (third + 4), y, third, () -> { page = Math.min(pages - 1, page + 1); rebuild(); });
        y += 24;
        button("Mirror " + controller.selected.size() + " selected", x, y, third, controller::startMirroring);
        button("Start accounts", x + third + 4, y, third, () -> controller.action("start", new JsonObject()));
        button("Disconnect selected", x + 2 * (third + 4), y, third, () -> {
            controller.stop(); controller.action("disconnect", new JsonObject());
        });
        y += 24;
        button("Link workspace", x, y, third, controller::link);
        button("Refresh", x + third + 4, y, third, controller::refresh);
        button("Actions: " + (controller.mirrorActions ? "ON" : "OFF"), x + 2 * (third + 4), y, third, () -> {
            controller.mirrorActions = !controller.mirrorActions; rebuild();
        });
        y += 24;
        message = addRenderableWidget(new EditBox(font, x, y, w - 64, 20, Component.literal("Message or /command for selected accounts")));
        message.setMaxLength(256); message.setValue(draft); message.setHint(Component.literal("Chat or /command to selected accounts"));
        button("Send", x + w - 60, y, 60, () -> {
            if (message.getValue().isBlank()) return;
            var p = new JsonObject(); p.addProperty("text", message.getValue()); controller.action("chat", p);
            draft = ""; message.setValue("");
        });
        y += 24;
        button("Manage linked controllers", x, y, (w - 4) / 2, () -> AfkController.openBrowser(BridgeClient.ORIGIN + "/mod-link"));
        button("Back to game", x + (w + 4) / 2, y, (w - 4) / 2, this::onClose);
    }

    @Override public void extractRenderState(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float delta) {
        super.extractRenderState(graphics, mouseX, mouseY, delta);
        int x = (width - Math.min(440, width - 24)) / 2;
        graphics.text(font, "nthng works. / AFK controller", x, 12, 0xFFF59878, true);
        graphics.text(font, font.plainSubstrByWidth(controller.status, width - 24), x, 29, 0xFFBDCCD8, false);
    }

    @Override public boolean isPauseScreen() { return false; }
}
