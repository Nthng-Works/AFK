package dev.nthngworks.afk;

import com.google.gson.JsonObject;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.network.chat.Component;
import net.minecraft.util.FormattedCharSequence;
import org.lwjgl.glfw.GLFW;

/** Chat is always bound to one owned session, never the group selection. */
final class RemoteChatScreen extends Screen {
    private record Message(long id,String kind,String text,long created) {}
    private record Line(FormattedCharSequence text,int color) {}
    private static final DateTimeFormatter TIME=DateTimeFormatter.ofPattern("HH:mm:ss").withZone(ZoneId.systemDefault());
    private final AfkController controller;
    private final AfkController.Account account;
    private final List<Message> messages=new ArrayList<>();
    private final List<Line> lines=new ArrayList<>();
    private final List<String> sent=new ArrayList<>();
    private EditBox message;
    private ModUi.ActionButton sendButton,latestButton,inventoryButton;
    private int x,y,w,h,scroll,unread,historyIndex;
    private long cursor,nextPoll;
    private boolean polling,sending,closed,loaded,online,networkError;
    private String status="Loading server messages…",draft="";

    RemoteChatScreen(AfkController controller,AfkController.Account account){
        super(Component.literal(account.name()+" / chat"));this.controller=controller;this.account=account;
        draft=controller.chatDrafts.getOrDefault(account.id(),"");
    }
    private ModUi.ActionButton button(String text,int bx,int by,int bw,int bh,ModUi.Tone tone,Runnable action){
        return addRenderableWidget(new ModUi.ActionButton(text,bx,by,bw,bh,tone,action));
    }
    @Override protected void init(){
        closed=false;w=Math.min(740,width-20);h=Math.min(460,height-20);x=(width-w)/2;y=(height-h)/2;
        inventoryButton=button("Inventory",x+w-157,y+10,76,21,ModUi.Tone.QUIET,()->{
            minecraft.gui.setScreen(new RemoteInventoryScreen(controller,account));
        });inventoryButton.active=account.status().equals("online");
        button("Back",x+w-75,y+10,63,21,ModUi.Tone.NORMAL,this::onClose);
        latestButton=button("Latest",x+12,y+h-52,55,16,ModUi.Tone.QUIET,()->{scroll=0;unread=0;});
        message=addRenderableWidget(new EditBox(font,x+22,y+h-26,w-110,18,Component.literal("Send as "+ModUi.clean(account.name()))));
        message.setBordered(false);message.setTextColor(ModUi.TEXT);message.setMaxLength(256);message.setHint(Component.literal("Message or /command for this account…"));message.setValue(draft);
        message.setResponder(value->{draft=value;controller.chatDrafts.put(account.id(),value);});
        sendButton=button("Send",x+w-74,y+h-30,62,22,ModUi.Tone.PRIMARY,this::send);
        setFocused(message);message.setFocused(true);reflow();
        if(!polling)poll();
    }
    private int top(){return y+62;}
    private int bottom(){return y+h-61;}
    private int lineHeight(){return font.lineHeight+3;}
    private int visibleLines(){return Math.max(1,(bottom()-top()-12)/lineHeight());}
    private void clamp(){scroll=Math.max(0,Math.min(scroll,Math.max(0,lines.size()-visibleLines())));}

    private void reflow(){
        lines.clear();
        for(var entry:messages){
            boolean outgoing=entry.kind().equals("outgoing");
            String prefix=TIME.format(Instant.ofEpochMilli(entry.created()))+(outgoing?"  You > ":"  ");
            String content=ModUi.clean(entry.text());if(content.isBlank())continue;
            for(var wrapped:font.split(Component.literal(prefix+content),Math.max(40,w-48)))lines.add(new Line(wrapped,outgoing?ModUi.PEACH:ModUi.TEXT));
        }
        if(lines.size()>2000)lines.subList(0,lines.size()-2000).clear();clamp();
    }

    private void poll(){
        if(closed||polling)return;polling=true;
        controller.bridge.request("chat?id="+account.id()+"&after="+cursor,null,true).whenComplete((data,error)->Minecraft.getInstance().execute(()->{
            polling=false;if(closed)return;nextPoll=System.currentTimeMillis()+1000;
            if(error!=null){networkError=true;status=errorText(error);nextPoll=System.currentTimeMillis()+2500;return;}
            try{
                online=data.getAsJsonObject("account").get("status").getAsString().equals("online");
                int added=0,oldLines=lines.size();
                for(var element:data.getAsJsonArray("messages")){
                    var entry=element.getAsJsonObject();long id=entry.get("id").getAsLong();if(id<=cursor)continue;
                    messages.add(new Message(id,entry.get("kind").getAsString(),entry.get("text").getAsString(),entry.get("created").getAsLong()));added++;
                }
                cursor=data.get("cursor").getAsLong();
                if(messages.size()>500)messages.subList(0,messages.size()-500).clear();
                if(added>0){reflow();if(scroll>0){scroll+=Math.max(0,lines.size()-oldLines);unread+=added;clamp();}}
                loaded=true;networkError=false;status=online?"Live server messages / Sending as "+ModUi.clean(account.name()):"Account offline / Showing saved messages";
                if(data.get("more").getAsBoolean())nextPoll=System.currentTimeMillis()+200;
            }catch(RuntimeException e){networkError=true;status="Unable to read chat. Retrying shortly…";}
        }));
    }

    private static String errorText(Throwable error){
        while(error.getCause()!=null)error=error.getCause();
        return error instanceof IllegalStateException?ModUi.clean(error.getMessage()):"Chat connection interrupted. Retrying shortly…";
    }
    private void send(){
        if(sending||!loaded||!online||message.getValue().isBlank())return;
        String text=message.getValue();var payload=new JsonObject();payload.addProperty("id",account.id());payload.addProperty("text",text);
        sending=true;status="Sending to "+ModUi.clean(account.name())+"…";
        controller.bridge.request("chat",payload,true).whenComplete((data,error)->Minecraft.getInstance().execute(()->{
            sending=false;
            if(error==null&&text.equals(controller.chatDrafts.get(account.id())))controller.chatDrafts.remove(account.id());
            if(closed)return;
            if(error!=null){status=errorText(error);return;}
            if(message.getValue().equals(text)){draft="";message.setValue("");}
            sent.add(text);if(sent.size()>50)sent.removeFirst();historyIndex=sent.size();nextPoll=0;
            status="Sent as "+ModUi.clean(account.name())+".";setFocused(message);message.setFocused(true);
        }));
    }
    @Override public void tick(){
        super.tick();if(!polling&&System.currentTimeMillis()>=nextPoll)poll();
        sendButton.active=loaded&&online&&!sending&&!message.getValue().isBlank();
        latestButton.active=scroll>0;inventoryButton.active=loaded?online:account.status().equals("online");
    }
    @Override public boolean mouseScrolled(double mx,double my,double horizontal,double vertical){
        if(my>=top()&&my<bottom()){scroll+=(int)Math.round(vertical*3);clamp();if(scroll==0)unread=0;return true;}
        return super.mouseScrolled(mx,my,horizontal,vertical);
    }
    @Override public boolean keyPressed(KeyEvent event){
        if(event.key()==GLFW.GLFW_KEY_ENTER||event.key()==GLFW.GLFW_KEY_KP_ENTER){send();return true;}
        if(message.isFocused()&&!sent.isEmpty()&&(event.key()==GLFW.GLFW_KEY_UP||event.key()==GLFW.GLFW_KEY_DOWN)){
            historyIndex=Math.max(0,Math.min(sent.size(),historyIndex+(event.key()==GLFW.GLFW_KEY_UP?-1:1)));
            message.setValue(historyIndex==sent.size()?"":sent.get(historyIndex));return true;
        }
        if(event.key()==GLFW.GLFW_KEY_PAGE_UP||event.key()==GLFW.GLFW_KEY_PAGE_DOWN){scroll+=event.key()==GLFW.GLFW_KEY_PAGE_UP?visibleLines():-visibleLines();clamp();if(scroll==0)unread=0;return true;}
        return super.keyPressed(event);
    }
    @Override public void extractBackground(GuiGraphicsExtractor g,int mx,int my,float delta){
        ModUi.backdrop(g,width,height);ModUi.frame(g,x,y,w,h);
        ModUi.panel(g,x+12,top()-5,w-24,bottom()-top()+10,ModUi.INSET,ModUi.BORDER);
        ModUi.panel(g,x+12,y+h-30,w-94,22,ModUi.INSET,ModUi.BORDER);
    }
    @Override public void extractRenderState(GuiGraphicsExtractor g,int mx,int my,float delta){
        super.extractRenderState(g,mx,my,delta);
        ModUi.label(g,font,"nthng works. / CHAT",x+16,y+11,w-188,ModUi.PEACH);
        ModUi.label(g,font,account.name(),x+16,y+28,w-105,ModUi.TEXT);
        ModUi.label(g,font,account.host(),x+16,y+43,w-32,ModUi.MUTED);
        String indicator=networkError?"RETRY":!loaded?"LOADING":online?"LIVE":"HISTORY";
        ModUi.pill(g,font,indicator,x+w-font.width(indicator)-29,y+29,networkError?ModUi.DANGER:online?ModUi.MINT:ModUi.MUTED);
        g.enableScissor(x+18,top(),x+w-18,bottom());
        int end=lines.size()-scroll,start=Math.max(0,end-visibleLines()),ly=top()+6;
        for(int i=start;i<end;i++){
            var line=lines.get(i);g.enableScissor(x+24,ly,x+w-24,ly+font.lineHeight);
            g.text(font,line.text(),x+24,ly,line.color(),false);g.disableScissor();ly+=lineHeight();
        }
        if(lines.isEmpty())ModUi.label(g,font,loaded?"No server messages yet.":"Loading chat…",x+24,ly,w-48,ModUi.MUTED);
        g.disableScissor();
        if(lines.size()>visibleLines()){
            int track=bottom()-top(),thumb=Math.max(12,track*visibleLines()/lines.size());
            int pos=top()+(track-thumb)*(lines.size()-visibleLines()-scroll)/Math.max(1,lines.size()-visibleLines());
            g.fill(x+w-18,top(),x+w-15,bottom(),ModUi.BORDER);g.fill(x+w-18,pos,x+w-15,pos+thumb,ModUi.PEACH);
        }
        ModUi.label(g,font,unread>0?unread+" new messages / Latest to follow live":status,x+75,y+h-48,w-91,networkError?ModUi.DANGER:ModUi.MUTED);
    }
    @Override public boolean isPauseScreen(){return false;}
    @Override public void removed(){closed=true;if(message!=null)controller.chatDrafts.put(account.id(),message.getValue());super.removed();}
    @Override public void onClose(){minecraft.gui.setScreen(new ControllerScreen(controller));}
}
