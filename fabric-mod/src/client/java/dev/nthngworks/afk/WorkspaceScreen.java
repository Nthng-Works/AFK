package dev.nthngworks.afk;

import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;

final class WorkspaceScreen extends Screen {
    private final AfkController controller;
    private int x,y,w,h,page;
    WorkspaceScreen(AfkController controller){super(Component.literal("Saved workspaces"));this.controller=controller;}
    private ModUi.ActionButton button(String text,int x,int y,int w,int h,ModUi.Tone tone,Runnable action){
        return addRenderableWidget(new ModUi.ActionButton(text,x,y,w,h,tone,action));
    }
    private void rebuild(){clearWidgets();init();}
    @Override protected void init(){
        w=Math.min(440,width-24);h=Math.min(390,height-24);x=(width-w)/2;y=(height-h)/2;
        int rows=Math.max(1,(h-128)/34);var names=controller.workspaceNames();int pages=Math.max(1,(names.size()+rows-1)/rows);page=Math.min(page,pages-1);
        for(int i=0;i<rows;i++){
            int index=page*rows+i;if(index>=names.size())break;boolean current=index==controller.currentWorkspaceIndex();
            button((current?"Active / ":"")+names.get(index),x+14,y+58+i*34,w-28,28,current?ModUi.Tone.PRIMARY:ModUi.Tone.NORMAL,()->controller.useWorkspace(index))
                .hint("Restore this workspace and its account selection without signing in again");
        }
        button("<",x+14,y+h-65,26,18,ModUi.Tone.QUIET,()->{page=Math.max(0,page-1);rebuild();}).active=page>0;
        button(">",x+w-40,y+h-65,26,18,ModUi.Tone.QUIET,()->{page=Math.min(pages-1,page+1);rebuild();}).active=page<pages-1;
        int third=(w-36)/3;
        button("Add workspace",x+14,y+h-35,third,22,ModUi.Tone.NORMAL,()->{controller.link();minecraft.gui.setScreen(new ControllerScreen(controller));});
        button("Manage links",x+18+third,y+h-35,third,22,ModUi.Tone.QUIET,()->AfkController.openBrowser(BridgeClient.ORIGIN+"/mod-link"));
        button("Back",x+22+2*third,y+h-35,third,22,ModUi.Tone.QUIET,this::onClose);
    }
    @Override public void extractBackground(GuiGraphicsExtractor g,int mx,int my,float delta){ModUi.backdrop(g,width,height);ModUi.frame(g,x,y,w,h);}
    @Override public void extractRenderState(GuiGraphicsExtractor g,int mx,int my,float delta){
        super.extractRenderState(g,mx,my,delta);ModUi.label(g,font,"nthng works. / WORKSPACES",x+16,y+14,w-32,ModUi.PEACH);
        ModUi.label(g,font,"Pick up where you left off.",x+16,y+31,w-32,ModUi.TEXT);
        int rows=Math.max(1,(h-128)/34),pages=Math.max(1,(controller.workspaceNames().size()+rows-1)/rows);
        g.centeredText(font,(page+1)+" / "+pages,x+w/2,y+h-60,ModUi.MUTED);
        if(controller.workspaceNames().isEmpty())ModUi.label(g,font,"Link a workspace to save it here.",x+16,y+66,w-32,ModUi.MUTED);
    }
    @Override public boolean isPauseScreen(){return false;}
    @Override public void onClose(){minecraft.gui.setScreen(new ControllerScreen(controller));}
}
