package dev.nthngworks.afk;

import java.util.function.BooleanSupplier;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.Tooltip;
import net.minecraft.network.chat.Component;

final class ModUi {
    static final int PANEL=0xFF141E29, INSET=0xFF0D151E, BORDER=0xFF2A3A49, TEXT=0xFFE9EFF4, MUTED=0xFF93A8BA;
    static final int PEACH=0xFFF5A080, MINT=0xFF9CE0BC, DANGER=0xFFF0A09D;
    enum Tone { NORMAL, PRIMARY, QUIET, DANGER }
    static void rounded(GuiGraphicsExtractor g,int x,int y,int w,int h,int color){
        if(w<4||h<4)return;
        g.fill(x+3,y,x+w-3,y+h,color);g.fill(x+1,y+1,x+w-1,y+h-1,color);g.fill(x,y+3,x+w,y+h-3,color);
    }
    static void panel(GuiGraphicsExtractor g,int x,int y,int w,int h,int fill,int border){
        rounded(g,x,y,w,h,border);rounded(g,x+1,y+1,w-2,h-2,fill);
    }
    static void backdrop(GuiGraphicsExtractor g,int w,int h){
        g.fillGradient(0,0,w,h,0xED080D14,0xF3111B28);
        for(int x=16;x<w;x+=32)for(int y=16;y<h;y+=32)g.fill(x,y,x+1,y+1,0x173D5265);
    }
    static void frame(GuiGraphicsExtractor g,int x,int y,int w,int h){
        rounded(g,x+3,y+5,w,h,0x55000000);panel(g,x,y,w,h,0xFA0C1118,BORDER);g.fill(x+16,y,x+56,y+2,PEACH);
    }
    // Server packs use private-use font glyphs and negative-space glyphs to draw
    // entire inventory backgrounds in titles. They are text only in this UI;
    // rendering those glyphs here paints a second, misplaced GUI over our slots.
    static String clean(String text){
        if(text==null)return "";
        StringBuilder safe=new StringBuilder();
        text.replaceAll("(?i)§[0-9a-fk-orx]","").codePoints().forEach(cp->{
            int kind=Character.getType(cp);
            if(kind==Character.PRIVATE_USE||kind==Character.FORMAT)return;
            if(Character.isISOControl(cp)){if(cp=='\n'||cp=='\r'||cp=='\t')safe.append(' ');return;}
            safe.appendCodePoint(cp);
        });
        return safe.toString().strip();
    }
    static Component text(String text){return Component.literal(clean(text));}
    static void label(GuiGraphicsExtractor g,Font f,String text,int x,int y,int w,int color){
        if(w<=0)return;g.enableScissor(x,y,x+w,y+f.lineHeight);
        g.text(f,f.plainSubstrByWidth(clean(text),w),x,y,color,false);g.disableScissor();
    }
    static void pill(GuiGraphicsExtractor g,Font f,String text,int x,int y,int color){
            text=clean(text);rounded(g,x,y,f.width(text)+12,14,(color&0xFFFFFF)|0x22000000);g.text(f,text,x+6,y+3,color,false);
    }
    static int blend(int a,int b,float t){int value=0;for(int s=0;s<=24;s+=8)value|=(int)(((a>>>s)&255)*(1-t)+((b>>>s)&255)*t)<<s;return value;}
    static class ActionButton extends Button {
        private final Tone tone;private float hover;
        ActionButton(String label,int x,int y,int w,int h,Tone tone,Runnable action){
            super(x,y,w,h,Component.literal(label),b->action.run(),DEFAULT_NARRATION);this.tone=tone;
        }
        ActionButton hint(String text){setTooltip(Tooltip.create(ModUi.text(text)));return this;}
        @Override protected void extractContents(GuiGraphicsExtractor g,int mouseX,int mouseY,float delta){
            hover+=((active&&isHoveredOrFocused()?1f:0f)-hover)*.28f;
            int fill=tone==Tone.PRIMARY?PEACH:tone==Tone.QUIET?INSET:PANEL,edge=tone==Tone.PRIMARY?PEACH:BORDER;
            if(tone!=Tone.PRIMARY)fill=blend(fill,0xFF29394A,hover);
            if(isFocused())edge=PEACH;if(!active){fill=INSET;edge=0xFF202C37;}
            panel(g,getX(),getY(),getWidth(),getHeight(),fill,edge);
            int ink=!active?0xFF566A7B:tone==Tone.PRIMARY?0xFF251A17:tone==Tone.DANGER?DANGER:TEXT;
            var f=Minecraft.getInstance().font;String text=f.plainSubstrByWidth(clean(getMessage().getString()),Math.max(0,getWidth()-8));
            g.text(f,text,getX()+(getWidth()-f.width(text))/2,getY()+(getHeight()-8)/2,ink,false);
        }
    }
    static final class AccountButton extends Button {
        private final AfkController.Account account;private final BooleanSupplier selected;
        AccountButton(AfkController.Account a,BooleanSupplier selected,int x,int y,int w,int h,Runnable action){
            super(x,y,w,h,Component.literal(a.name()),b->action.run(),DEFAULT_NARRATION);this.account=a;this.selected=selected;
            setTooltip(Tooltip.create(ModUi.text(a.name()+" / "+a.username()+" / "+a.host()+" / Click to select for group controls")));
        }
        @Override protected void extractContents(GuiGraphicsExtractor g,int mouseX,int mouseY,float delta){
            var f=Minecraft.getInstance().font;boolean checked=selected.getAsBoolean();int x=getX(),y=getY(),w=getWidth(),h=getHeight();
            panel(g,x,y,w,h,checked?0xFF29282A:isHoveredOrFocused()?0xFF1E2C3B:PANEL,checked||isFocused()?PEACH:BORDER);
            int start=x+8;
            if(w>=200){
                rounded(g,x+8,y+7,26,h-14,checked?0xFF49382F:0xFF243444);
                String name=clean(account.name());String initial=name.isEmpty()?"?":name.substring(0,1).toUpperCase(java.util.Locale.ROOT);
                label(g,f,initial,x+17,y+(h-8)/2,14,checked?PEACH:MUTED);start=x+43;
            }
            int dot=account.status().equals("online")?MINT:account.status().equals("connecting")||account.status().equals("queued")?PEACH:MUTED;
            g.fill(x+w-12,y+10,x+w-8,y+14,dot);
            label(g,f,(checked?"+ ":"")+account.name(),start,y+7,w-(start-x)-18,TEXT);
            label(g,f,(account.username().isEmpty()?account.host():account.username())+" / "+account.status(),start,y+21,w-(start-x)-8,MUTED);
        }
    }
}
