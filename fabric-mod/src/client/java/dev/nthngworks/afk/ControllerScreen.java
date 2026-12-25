package dev.nthngworks.afk;

import com.google.gson.JsonObject;
import java.util.List;
import java.util.Locale;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;

final class ControllerScreen extends Screen {
    private final AfkController controller;
    private int page,x,y,w,h,rosterX,rosterY,rosterW,rosterH,toolsX,toolsW;
    private EditBox message,search;
    private String draft="",query="";
    private boolean onlineOnly;
    private ModUi.ActionButton mirrorButton,startButton,disconnectButton,sendButton;
    ControllerScreen(AfkController c){super(Component.literal("nthng AFK / Control room"));controller=c;}
    void rebuild(){if(message!=null)draft=message.getValue();clearWidgets();init();}
    private ModUi.ActionButton button(String text,int x,int y,int width,int height,ModUi.Tone tone,Runnable action){
        return addRenderableWidget(new ModUi.ActionButton(text,x,y,width,height,tone,action));
    }
    private List<AfkController.Account> visibleAccounts(){
        String filter=query.toLowerCase(Locale.ROOT);
        return controller.accounts.stream().filter(a->!onlineOnly||a.status().equals("online"))
            .filter(a->(a.name()+" "+a.username()+" "+a.host()).toLowerCase(Locale.ROOT).contains(filter)).toList();
    }
    @Override protected void init(){
        w=Math.min(780,width-20);h=Math.min(460,height-20);x=(width-w)/2;y=(height-h)/2;
        toolsW=w>=540?182:124;rosterX=x+12;rosterY=y+38;rosterW=w-toolsW-36;rosterH=h-90;toolsX=rosterX+rosterW+12;
        button(controller.bridge.token.isEmpty()?"Link":"Workspace",x+w-175,y+10,76,21,ModUi.Tone.QUIET,()->{
            if(controller.bridge.token.isEmpty())controller.link();else{controller.switchWorkspace();rebuild();}
        }).hint("Saved workspace: "+controller.workspaceLabel()+". Open the saved workspace picker.");
        button("Refresh",x+w-94,y+10,48,21,ModUi.Tone.QUIET,controller::refresh);
        button("X",x+w-40,y+10,28,21,ModUi.Tone.NORMAL,this::onClose).hint("Back to Minecraft");
        search=addRenderableWidget(new EditBox(font,rosterX+10,rosterY+27,Math.max(30,rosterW-20),18,Component.literal("Find accounts")));
        search.setBordered(false);search.setTextColor(ModUi.TEXT);search.setMaxLength(100);search.setHint(Component.literal("Find an account…"));search.setValue(query);
        search.setResponder(value->{query=value;page=0;rebuild();setFocused(search);search.setFocused(true);});
        var visible=visibleAccounts();int rows=Math.max(1,(rosterH-74)/40),pages=Math.max(1,(visible.size()+rows-1)/rows);page=Math.min(page,pages-1);
        int invW=rosterW>=220?62:44;
        for(int i=0;i<rows;i++){
            int index=page*rows+i;if(index>=visible.size())break;var account=visible.get(index);int ry=rosterY+49+i*40;
            addRenderableWidget(new ModUi.AccountButton(account,()->controller.selected.contains(account.id()),rosterX+7,ry,rosterW-invW-19,36,()->{controller.toggle(account.id());rebuild();}));
            button(invW>50?"Inventory":"Items",rosterX+rosterW-invW-7,ry,invW,17,ModUi.Tone.QUIET,()->{
                controller.stop();minecraft.gui.setScreen(new RemoteInventoryScreen(controller,account));
            }).hint("View and edit "+account.name()+"'s inventory").active=account.status().equals("online");
            button("Chat",rosterX+rosterW-invW-7,ry+19,invW,17,ModUi.Tone.QUIET,()->{
                controller.stop();minecraft.gui.setScreen(new RemoteChatScreen(controller,account));
            }).hint("Read server messages and send chat or commands as "+account.name());
        }
        int nav=rosterY+rosterH-23;
        button("<",rosterX+7,nav,23,17,ModUi.Tone.QUIET,()->{page=Math.max(0,page-1);rebuild();}).active=page>0;
        button(">",rosterX+rosterW-30,nav,23,17,ModUi.Tone.QUIET,()->{page=Math.min(pages-1,page+1);rebuild();}).active=page<pages-1;
        int bx=toolsX+9,bw=toolsW-18,by=rosterY+25;boolean compact=rosterH<330;int bh=compact?18:25,gap=compact?5:9;
        mirrorButton=button("Mirror selected",bx,by,bw,bh+3,ModUi.Tone.PRIMARY,controller::startMirroring).hint("Mirror movement, looking and hotbar. F9 stops.");by+=bh+gap+4;
        button("Select online",bx,by,bw,bh,ModUi.Tone.NORMAL,()->{
            controller.stop();controller.selected.clear();controller.accounts.stream().filter(a->a.status().equals("online")).forEach(a->controller.selected.add(a.id()));controller.rememberSelection();rebuild();
        });by+=bh+gap;
        button("Actions: "+(controller.mirrorActions?"on":"off"),bx,by,bw,bh,ModUi.Tone.QUIET,()->{controller.mirrorActions=!controller.mirrorActions;controller.rememberSelection();rebuild();});by+=bh+gap;
        int half=(bw-5)/2;
        startButton=button("Start",bx,by,half,bh,ModUi.Tone.NORMAL,()->controller.action("start",new JsonObject())).hint("Connect selected AFK accounts");
        disconnectButton=button("Offline",bx+half+5,by,bw-half-5,bh,ModUi.Tone.DANGER,()->{controller.stop();controller.action("disconnect",new JsonObject());}).hint("Disconnect selected AFK accounts");by+=bh+gap;
        if(!compact){
            button("Clear selection",bx,by,bw,bh,ModUi.Tone.QUIET,()->{controller.stop();controller.selected.clear();controller.rememberSelection();rebuild();});by+=bh+gap;
            button("Link workspace",bx,by,bw,bh,ModUi.Tone.QUIET,controller::link);by+=bh+gap;
            button("Manage links",bx,by,bw,bh,ModUi.Tone.QUIET,()->AfkController.openBrowser(BridgeClient.ORIGIN+"/mod-link"));
        }
        button(onlineOnly?"Online":"All",rosterX+rosterW-53,rosterY+5,45,15,ModUi.Tone.QUIET,()->{onlineOnly=!onlineOnly;page=0;rebuild();}).hint("Filter the roster to online accounts");
        int chatY=y+h-29;
        message=addRenderableWidget(new EditBox(font,x+22,chatY+4,w-111,18,Component.literal("Message or command for selected accounts")));
        message.setBordered(false);message.setTextColor(ModUi.TEXT);message.setMaxLength(256);message.setValue(draft);message.setHint(Component.literal("Message or /command to selected…"));
        sendButton=button("Send",x+w-74,chatY,62,20,ModUi.Tone.NORMAL,()->{
            if(message.getValue().isBlank())return;var p=new JsonObject();p.addProperty("text",message.getValue());controller.action("chat",p);draft="";message.setValue("");
        });updateButtons();
    }
    private void updateButtons(){
        boolean ready=!controller.bridge.token.isEmpty()&&!controller.selected.isEmpty();if(mirrorButton==null)return;
        mirrorButton.active=ready;startButton.active=ready;disconnectButton.active=ready;sendButton.active=ready;
    }
    @Override public void tick(){super.tick();updateButtons();}
    @Override public void extractBackground(GuiGraphicsExtractor g,int mx,int my,float delta){
        ModUi.backdrop(g,width,height);ModUi.frame(g,x,y,w,h);
        ModUi.panel(g,rosterX,rosterY,rosterW,rosterH,ModUi.INSET,ModUi.BORDER);
        ModUi.panel(g,toolsX,rosterY,toolsW,rosterH,ModUi.PANEL,ModUi.BORDER);
        ModUi.rounded(g,rosterX+7,rosterY+23,rosterW-14,22,0xFF1A2633);
        ModUi.panel(g,x+12,y+h-29,w-93,20,ModUi.INSET,ModUi.BORDER);
    }
    @Override public void extractRenderState(GuiGraphicsExtractor g,int mx,int my,float delta){
        super.extractRenderState(g,mx,my,delta);
        ModUi.label(g,font,"nthng works.",x+16,y+10,w-204,ModUi.PEACH);
        ModUi.label(g,font,"AFK / CONTROL ROOM",x+16,y+23,w-204,ModUi.MUTED);
        if(w>=540)ModUi.label(g,font,controller.workspaceLabel(),x+145,y+17,w-340,ModUi.MUTED);
        ModUi.label(g,font,"ACCOUNTS",rosterX+10,rosterY+8,rosterW-70,ModUi.TEXT);
        ModUi.label(g,font,controller.selected.size()+" SELECTED",toolsX+9,rosterY+10,toolsW-18,ModUi.MUTED);
        int rows=Math.max(1,(rosterH-74)/40),pages=Math.max(1,(visibleAccounts().size()+rows-1)/rows);
        g.centeredText(font,(page+1)+" / "+pages,rosterX+rosterW/2,rosterY+rosterH-19,ModUi.MUTED);
        if(visibleAccounts().isEmpty())ModUi.label(g,font,controller.bridge.token.isEmpty()?"Link to get started.":"No matching accounts.",rosterX+12,rosterY+61,rosterW-24,ModUi.MUTED);
        if(rosterH>=180){ModUi.label(g,font,"F8  control room",toolsX+9,rosterY+rosterH-32,toolsW-18,ModUi.MUTED);ModUi.label(g,font,"F9  emergency stop",toolsX+9,rosterY+rosterH-18,toolsW-18,ModUi.PEACH);}
        ModUi.label(g,font,controller.status,x+14,y+h-43,w-28,ModUi.MUTED);
    }
    @Override public boolean isPauseScreen(){return false;}
}
