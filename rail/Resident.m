// An opt-in accessory for the empty space in the host's App Rail.
// No global input hooks, screen capture, remote control, or edits to the host.
#import <Cocoa/Cocoa.h>
#import <ApplicationServices/ApplicationServices.h>
#import <libproc.h>
#import <sys/file.h>
#import <sys/stat.h>
#import "Placement.h"

static void report(const char *value) { puts(value); fflush(stdout); }

static BOOL ownsHost(pid_t expected) {
    pid_t pid=getppid();
    for (int i=0; i<12 && pid>1; ++i) {
        if (pid==expected) {
            char path[PROC_PIDPATHINFO_MAXSIZE]={0};
            if (proc_pidpath(pid,path,sizeof(path))<=0) return NO;
            NSString *exe=[NSString stringWithUTF8String:path];
            if (![exe hasSuffix:@".app/Contents/MacOS/Orca"]) return NO;
            NSString *bundle=exe.stringByDeletingLastPathComponent.stringByDeletingLastPathComponent.stringByDeletingLastPathComponent;
            return [[[NSBundle bundleWithPath:bundle] bundleIdentifier] isEqual:@"com.stablyai.orca"];
        }
        struct proc_bsdinfo parent={0};
        if (proc_pidinfo(pid,PROC_PIDTBSDINFO,0,&parent,sizeof(parent))!=sizeof(parent)) return NO;
        pid=parent.pbi_ppid;
    }
    return NO;
}

static id attr(id node,NSString *key) {
    CFTypeRef v=NULL;
    if (!node || AXUIElementCopyAttributeValue((__bridge AXUIElementRef)node,
                                             (__bridge CFStringRef)key,&v)!=kAXErrorSuccess) return nil;
    return CFBridgingRelease(v);
}

static NSString *nameOf(id node) {
    NSString *name=attr(node,@"AXTitle");
    return name.length ? name : attr(node,@"AXDescription");
}

static NSArray *values(id node,NSArray *keys) {
    CFArrayRef result=NULL;
    if (!node || AXUIElementCopyMultipleAttributeValues((__bridge AXUIElementRef)node,
        (__bridge CFArrayRef)keys,0,&result)!=kAXErrorSuccess) return nil;
    NSArray *all=CFBridgingRelease(result);
    return all.count==keys.count ? all : nil;
}

static CGRect fromValues(NSArray *v) {
    CGRect r=CGRectZero;
    id pos=v[0],size=v[1];
    if (!pos || !size || CFGetTypeID((__bridge CFTypeRef)pos)!=AXValueGetTypeID() ||
        CFGetTypeID((__bridge CFTypeRef)size)!=AXValueGetTypeID() ||
        !AXValueGetValue((__bridge AXValueRef)pos,kAXValueCGPointType,&r.origin) ||
        !AXValueGetValue((__bridge AXValueRef)size,kAXValueCGSizeType,&r.size)) return CGRectNull;
    return r;
}

static CGRect bounds(id node) {
    return fromValues(values(node,@[@"AXPosition",@"AXSize"]));
}

static BOOL sameRect(CGRect a,CGRect b) {
    return !CGRectIsNull(a) && !CGRectIsNull(b) &&
        fabs(a.origin.x-b.origin.x)<1.5 && fabs(a.origin.y-b.origin.y)<1.5 &&
        fabs(a.size.width-b.size.width)<1.5 && fabs(a.size.height-b.size.height)<1.5;
}

static BOOL inList(NSString *label,NSString *en,NSString *zh,NSString *traditional) {
    return [label isEqual:en] || [label isEqual:zh] || [label isEqual:traditional];
}

// Walk the left edge only. Never request the value or title of document content.
static id findToolbar(id node,CGRect window,int depth,int *budget) {
    if (--*budget<0 || depth>22) return nil;
    NSString *role=attr(node,@"AXRole");
    if ([role isEqual:@"AXToolbar"]) {
        id parent=attr(node,@"AXParent");
        if ([attr(parent,@"AXSubrole") isEqual:@"AXLandmarkNavigation"] &&
            inList(nameOf(parent),@"App navigation",@"应用导航",@"應用程式導覽") &&
            inList(nameOf(node),@"App tools",@"应用工具",@"應用程式工具")) return node;
        return nil;
    }
    if (!([role isEqual:@"AXWindow"] || [role isEqual:@"AXGroup"] ||
          [role isEqual:@"AXWebArea"] || [role isEqual:@"AXScrollArea"])) return nil;
    CGRect frame=bounds(node);
    if (CGRectIsNull(frame) || frame.origin.x>window.origin.x+24 || frame.size.height<110) return nil;
    for (id child in attr(node,@"AXChildren")) {
        if (*budget<=0) return nil;
        id found=findToolbar(child,window,depth+1,budget);
        if (found) return found;
    }
    return nil;
}

static BOOL windowClear(pid_t pid,CGRect window,CGRect target,NSInteger panel,NSString **why) {
    CGRect overlaps[8];
    size_t count=0;
    // Front to back, ending at this exact window. No image or title is read.
    NSArray *ordered=CFBridgingRelease(CGWindowListCopyWindowInfo(
        kCGWindowListOptionOnScreenOnly|kCGWindowListExcludeDesktopElements,kCGNullWindowID));
    for (NSDictionary *row in ordered) {
        int owner=[row[(id)kCGWindowOwnerPID] intValue];
        if (owner==getpid() || [row[(id)kCGWindowAlpha] doubleValue]<=0) continue;
        CGRect rect;
        if (!CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)row[(id)kCGWindowBounds],&rect)) return NO;
        int layer=[row[(id)kCGWindowLayer] intValue];
        if (owner==pid && layer==0 && sameRect(rect,window)) {
            if (!count) return YES;
            NSInteger host=[row[(id)kCGWindowNumber] integerValue];
            CGFloat height=NSScreen.screens.firstObject.frame.size.height;
            for (size_t i=0;i<count;++i) {
                if (!reachesHost(overlaps[i],height,host,panel,^NSInteger(CGPoint p,NSInteger below) {
                    return [NSWindow windowNumberAtPoint:p belowWindowWithWindowNumber:below];
                })) {
                    *why=@"covered";
                    return NO;
                }
            }
            return YES; // Toolbar, modal and system AX checks still apply.
        }
        // Some system surfaces cover the entire display but pass pointer events
        // through. For those we also require the system hit test below.
        if (layer>=0 && CGRectIntersectsRect(target,rect) &&
            (owner==pid || layer<=NSNormalWindowLevel+1 || !CGRectContainsRect(rect,window))) {
            // For ordinary external windows only, verify each intersection
            // against the focused window once its number is known.
            if (owner>0 && owner!=pid && layer<=NSNormalWindowLevel+1 &&
                count<sizeof(overlaps)/sizeof(overlaps[0])) {
                overlaps[count++]=CGRectIntersection(target,rect);
                continue;
            }
            // Only classify the occluder. Never expose window titles, IDs or frames.
            *why=owner==pid ? (layer==0 ? @"hostWindow" : @"hostPanel") :
                layer>NSNormalWindowLevel+1 ? @"floating" : @"covered";
            return NO;
        }
    }
    return NO;
}

static BOOL hitClear(id host,id toolbar,CGRect slot,NSString **why) {
    // Check both levels. Only the process ID is read from the system hit.
    pid_t hostPid=0;
    if (AXUIElementGetPid((__bridge AXUIElementRef)host,&hostPid)) return NO;
    id system=CFBridgingRelease(AXUIElementCreateSystemWide());
    AXUIElementSetMessagingTimeout((__bridge AXUIElementRef)system,0.125);
    CGRect r=CGRectInset(slot,1,1);
    CGPoint points[]={{CGRectGetMidX(r),CGRectGetMidY(r)},
        {CGRectGetMinX(r),CGRectGetMinY(r)},{CGRectGetMaxX(r),CGRectGetMinY(r)},
        {CGRectGetMinX(r),CGRectGetMaxY(r)},{CGRectGetMaxX(r),CGRectGetMaxY(r)}};
    for (int i=0;i<5;i++) {
        AXUIElementRef node=NULL;
        AXError result=AXUIElementCopyElementAtPosition((__bridge AXUIElementRef)host,
                                                      points[i].x,points[i].y,&node);
        id hit=CFBridgingRelease(node);
        if (result!=kAXErrorSuccess || !hit) return NO;
        if (![hit isEqual:toolbar]) { *why=@"occupied"; return NO; }
        AXUIElementRef top=NULL;
        result=AXUIElementCopyElementAtPosition((__bridge AXUIElementRef)system,points[i].x,points[i].y,&top);
        if (result!=kAXErrorSuccess || !top) return NO;
        pid_t owner=0;
        result=AXUIElementGetPid(top,&owner);
        CFRelease(top);
        if (result!=kAXErrorSuccess) return NO;
        if (owner!=hostPid && owner!=getpid()) { *why=@"overlay"; return NO; }
    }
    return YES;
}

static BOOL hasModal(id host,id window) {
    if ([attr(window,@"AXSheets") count]) return YES;
    id node=attr(host,@"AXFocusedUIElement");
    for (int i=0;node && i<28;++i) {
        if ([node isEqual:window]) break;
        NSArray *v=values(node,@[@"AXRole",@"AXSubrole",@"AXModal",@"AXParent"]);
        if (!v) return YES;
        id role=v[0],subrole=v[1];
        if ([role isEqual:@"AXMenu"] || [role isEqual:@"AXMenuItem"] || [role isEqual:@"AXSheet"] ||
            [role isEqual:@"AXPopover"] || [subrole isEqual:@"AXDialog"] ||
            [subrole isEqual:@"AXSystemDialog"] || [subrole isEqual:@"AXApplicationAlertDialog"] ||
            [subrole isEqual:@"AXApplicationDialog"] || [v[2] isEqual:@YES]) return YES;
        if (CFGetTypeID((__bridge CFTypeRef)v[3])!=AXUIElementGetTypeID()) break;
        node=v[3];
    }
    return NO;
}

@interface RailPanel : NSPanel
@end
@implementation RailPanel
- (BOOL)canBecomeKeyWindow { return NO; }
- (BOOL)canBecomeMainWindow { return NO; }
@end

static RailPanel *makePanel(void) {
    RailPanel *p=[[RailPanel alloc] initWithContentRect:NSMakeRect(0,0,28,28)
        styleMask:NSWindowStyleMaskBorderless|NSWindowStyleMaskNonactivatingPanel
        backing:NSBackingStoreBuffered defer:NO];
    p.opaque=NO;
    p.backgroundColor=[NSColor colorWithWhite:0 alpha:0.001];
    p.hasShadow=NO;
    p.hidesOnDeactivate=NO;
    p.animationBehavior=NSWindowAnimationBehaviorNone;
    p.acceptsMouseMovedEvents=YES;
    p.level=NSNormalWindowLevel+1;
    p.collectionBehavior=NSWindowCollectionBehaviorTransient|NSWindowCollectionBehaviorIgnoresCycle|
                         NSWindowCollectionBehaviorFullScreenAuxiliary|NSWindowCollectionBehaviorMoveToActiveSpace;
    p.releasedWhenClosed=NO;
    p.movable=NO;
    p.excludedFromWindowsMenu=YES;
    return p;
}

@interface RailButton : NSButton
@property(nonatomic) int needs;
@property(nonatomic) BOOL hot;
@property(nonatomic,copy) void (^hover)(BOOL);
@property(nonatomic,strong) NSTrackingArea *tracking;
@end
@implementation RailButton
- (BOOL)acceptsFirstMouse:(NSEvent *)event { return YES; }
- (void)updateTrackingAreas {
    if (self.tracking) [self removeTrackingArea:self.tracking];
    [super updateTrackingAreas];
    self.tracking=[[NSTrackingArea alloc] initWithRect:NSZeroRect
        options:NSTrackingMouseEnteredAndExited|NSTrackingMouseMoved|NSTrackingActiveAlways|NSTrackingInVisibleRect
        owner:self userInfo:nil];
    [self addTrackingArea:self.tracking];
}
- (void)mouseEntered:(NSEvent *)event { self.hot=YES; self.needsDisplay=YES; self.hover(YES); }
- (void)mouseExited:(NSEvent *)event { self.hot=NO; self.needsDisplay=YES; self.hover(NO); }
- (void)mouseMoved:(NSEvent *)event {
    if (!self.hot && NSPointInRect([self convertPoint:event.locationInWindow fromView:nil],self.bounds))
        [self mouseEntered:event];
}
- (void)drawRect:(NSRect)area {
    NSRect r=self.bounds;
    CGFloat unit=MIN(r.size.width,r.size.height)/28.0;
    if (self.hot || self.highlighted) {
        [[NSColor colorWithWhite:0.5 alpha:self.highlighted?0.28:0.15] setFill];
        [[NSBezierPath bezierPathWithRoundedRect:r xRadius:6*unit yRadius:6*unit] fill];
    }
    // Match the existing 15 pt outlined board with three unequal columns.
    CGFloat s=15.0*unit/24.0;
    CGFloat x=NSMidX(r)-12*s, y=NSMidY(r)-12*s;
    NSBezierPath *path=[NSBezierPath bezierPathWithRoundedRect:
        NSMakeRect(x+3*s,y+3*s,18*s,18*s) xRadius:2*s yRadius:2*s];
    path.lineWidth=1.75*s;
    path.lineCapStyle=NSLineCapStyleRound;
    CGFloat heights[]={7,10,4};
    for (int i=0;i<3;++i) {
        CGFloat col=x+(8+4*i)*s;
        [path moveToPoint:NSMakePoint(col,y+7*s)];
        [path lineToPoint:NSMakePoint(col,y+(7+heights[i])*s)];
    }
    [[NSColor colorWithSRGBRed:0.46 green:0.49 blue:0.54 alpha:1] setStroke];
    [path stroke];
    if (self.needs<1) return;
    NSString *text=self.needs>99?@"99+":[NSString stringWithFormat:@"%d",self.needs];
    NSDictionary *attrs=@{NSFontAttributeName:[NSFont monospacedDigitSystemFontOfSize:
        (self.needs>99 ? 7:8.5)*unit weight:NSFontWeightSemibold],
        NSForegroundColorAttributeName:NSColor.whiteColor};
    NSSize size=[text sizeWithAttributes:attrs];
    CGFloat w=MAX(12*unit,size.width+4*unit);
    NSRect badge=NSMakeRect(NSMaxX(r)-w,0,w,12*unit);
    [[NSColor colorWithSRGBRed:0.86 green:0.15 blue:0.20 alpha:1] setFill];
    [[NSBezierPath bezierPathWithRoundedRect:badge xRadius:6*unit yRadius:6*unit] fill];
    [text drawAtPoint:NSMakePoint(NSMidX(badge)-size.width/2,NSMidY(badge)-size.height/2) withAttributes:attrs];
}
@end

@interface Resident : NSObject
@property(nonatomic) pid_t pid;
@property(nonatomic,strong) id app,window,toolbar,observer;
@property(nonatomic,strong) RailPanel *panel,*tip;
@property(nonatomic,strong) RailButton *button;
@property(nonatomic,copy) NSString *state,*summary;
@property(nonatomic) CGRect candidate;
@property(nonatomic) int running,unread;
@property(nonatomic) BOOL english,opening;
@property(nonatomic) NSTimeInterval lastTry,lastOpen;
@property(nonatomic,strong) dispatch_source_t parentWatch,hostWatch,inputWatch;
@property(nonatomic,strong) NSMutableData *buffer;
- (void)hide:(NSString *)why;
@end

static void changed(AXObserverRef observer,AXUIElementRef node,CFStringRef flag,void *ref) {
    Resident *worker=(__bridge Resident *)ref;
    worker.toolbar=nil;
    [worker hide:@"waiting"];
}

@implementation Resident

- (void)status:(NSString *)next {
    if (![next isEqual:self.state]) { self.state=next; report(next.UTF8String); }
}

- (void)hide:(NSString *)why {
    self.candidate=CGRectNull;
    if (self.panel.visible) [self.panel orderOut:nil];
    if (self.tip.visible) [self.tip orderOut:nil];
    self.button.hot=NO;
    [self status:why];
}

- (void)changed:(NSNotification *)notification {
    self.toolbar=nil;
    [self hide:@"waiting"];
}

- (void)track:(id)window {
    if ([self.window isEqual:window]) return;
    self.toolbar=nil;
    self.lastTry=0;
    [self hide:@"waiting"];
    AXObserverRef observer=(__bridge AXObserverRef)self.observer;
    if (observer) {
        for (NSString *name in @[@"AXMoved",@"AXResized",@"AXWindowMiniaturized",@"AXUIElementDestroyed"]) {
            if (self.window) AXObserverRemoveNotification(observer,(__bridge AXUIElementRef)self.window,(__bridge CFStringRef)name);
            AXObserverAddNotification(observer,(__bridge AXUIElementRef)window,(__bridge CFStringRef)name,(__bridge void *)self);
        }
    }
    self.window=window;
}

- (CGRect)locate:(NSString **)why {
    *why=@"waiting";
    if (NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier!=self.pid) return CGRectNull;
    if (!AXIsProcessTrusted()) { *why=@"permission"; return CGRectNull; }
    id window=attr(self.app,@"AXFocusedWindow");
    if (![attr(window,@"AXSubrole") isEqual:@"AXStandardWindow"] ||
        [attr(window,@"AXMinimized") boolValue] || [attr(window,@"AXModal") boolValue]) return CGRectNull;
    [self track:window];
    CGRect frame=bounds(window);
    if (CGRectIsNull(frame) || frame.size.height<150) return CGRectNull;
    *why=@"layout";
    if (!self.toolbar) {
        NSTimeInterval now=NSProcessInfo.processInfo.systemUptime;
        if (now-self.lastTry<0.75) return CGRectNull;
        self.lastTry=now;
        int budget=90;
        self.toolbar=findToolbar(window,frame,0,&budget);
        if (!self.toolbar) return CGRectNull;
    }
    CGRect rail=bounds(self.toolbar);
    if (CGRectIsNull(rail) || !CGRectContainsRect(CGRectInset(frame,-1,-1),rail) ||
        rail.origin.x>frame.origin.x+24) { self.toolbar=nil; return CGRectNull; }
    NSArray *items=attr(self.toolbar,@"AXChildren");
    if (items.count<4 || items.count>50) { self.toolbar=nil; return CGRectNull; }
    RailItem controls[50]={0};
    size_t count=0;
    BOOL expanded=NO;
    for (id item in items) {
        NSArray *v=values(item,@[@"AXPosition",@"AXSize",@"AXRole",@"AXTitle",@"AXDescription",@"AXExpanded"]);
        if (!v) return CGRectNull;
        id role=v[2];
        CGRect box=fromValues(v);
        if ([role isEqual:@"AXGroup"] && box.size.width<=2 && box.size.height<=2) continue;
        if (CGRectIsNull(box) || ![role isKindOfClass:NSString.class]) return CGRectNull;
        NSString *title=[v[3] isKindOfClass:NSString.class] && [v[3] length] ? v[3] :
                        [v[4] isKindOfClass:NSString.class] ? v[4] : nil;
        if ([title hasPrefix:@"任务看板"] || [title hasPrefix:@"Mission Board"]) {
            *why=@"existing";
            return CGRectNull;
        }
        if ([role isEqual:@"AXPopUpButton"] && [v[5] isEqual:@YES]) expanded=YES;
        controls[count++]=(RailItem){box,role,inList(title,@"Customize",@"自定义",@"自訂")};
    }
    CGRect slot=availableSlot(rail,controls,count);
    if (CGRectIsNull(slot)) return CGRectNull;
    id nav=attr(self.toolbar,@"AXParent");
    if (![attr(nav,@"AXSubrole") isEqual:@"AXLandmarkNavigation"]) return CGRectNull;
    for (id other in attr(nav,@"AXChildren")) {
        if (![other isEqual:self.toolbar] && !isVacant(slot,bounds(other))) return CGRectNull;
    }
    if (expanded) { *why=@"menu"; return CGRectNull; }
    *why=@"checking";
    NSInteger panelNumber=self.panel.visible ? self.panel.windowNumber : 0;
    if (!windowClear(self.pid,frame,slot,panelNumber,why)) return CGRectNull;
    if (hasModal(self.app,window)) { *why=@"modal"; return CGRectNull; }
    if (!hitClear(self.app,self.toolbar,slot,why)) return CGRectNull;
    if (NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier!=self.pid) return CGRectNull;
    NSArray<NSScreen *> *screens=NSScreen.screens;
    CGRect panel=screenToPanel(slot,screens.firstObject.frame.size.height);
    for (NSScreen *screen in screens) if (CGRectContainsRect(screen.frame,panel)) return panel;
    return CGRectNull;
}

- (void)update {
    // LaunchServices occasionally returns nil for a still-running app, for
    // example during a Space switch. Only actual exits end this process.
    if (getppid()==1) exit(0);
    NSString *reason=nil;
    CGRect rect=[self locate:&reason];
    if (CGRectIsNull(rect)) { [self hide:reason]; return; }
    if (!CGRectEqualToRect(rect,self.candidate)) {
        [self hide:@"waiting"];
        self.candidate=rect;
        return;
    }
    if (!self.panel.visible || !sameRect(self.panel.frame,rect)) {
        [self.panel setFrame:rect display:NO];
        self.button.frame=self.panel.contentView.bounds;
        self.button.needsDisplay=YES;
        [self.panel orderFrontRegardless];
    }
    [self status:@"visible"];
}

- (void)clicked:(id)sender {
    NSTimeInterval now=NSProcessInfo.processInfo.systemUptime;
    if (self.opening || now-self.lastOpen<0.6 || !self.panel.visible) return;
    NSString *reason=nil;
    CGRect rect=[self locate:&reason];
    if (!sameRect(rect,self.panel.frame) || !CGRectEqualToRect(self.candidate,rect)) {
        [self hide:reason];
        return;
    }
    self.lastOpen=now;
    self.opening=YES;
    [self.tip orderOut:nil];
    report("open");
}

- (void)showTip:(NSString *)text {
    if (!self.panel.visible || !self.button.hot) { [self.tip orderOut:nil]; return; }
    NSTextField *label=[NSTextField labelWithString:text];
    label.font=[NSFont systemFontOfSize:12 weight:NSFontWeightMedium];
    label.textColor=NSColor.labelColor;
    [label sizeToFit];
    NSRect button=self.panel.frame;
    NSRect tip=NSMakeRect(NSMaxX(button)+8,round(NSMidY(button)-13),ceil(label.frame.size.width)+18,26);
    if (!NSContainsRect(self.panel.screen.frame,tip)) return;
    [self.tip setFrame:tip display:NO];
    NSView *background=[[NSView alloc] initWithFrame:NSMakeRect(0,0,tip.size.width,tip.size.height)];
    background.wantsLayer=YES;
    background.layer.cornerRadius=7;
    background.layer.borderWidth=1;
    background.layer.borderColor=NSColor.separatorColor.CGColor;
    background.layer.backgroundColor=NSColor.windowBackgroundColor.CGColor;
    [label setFrameOrigin:NSMakePoint(9,floor((26-label.frame.size.height)/2))];
    [background addSubview:label];
    self.tip.contentView=background;
    [self.tip orderFrontRegardless];
}

- (void)receive:(NSString *)line {
    if ([line isEqual:@"done"] || [line isEqual:@"failed"]) {
        self.opening=NO;
        if ([line isEqual:@"failed"]) [self showTip:self.english?@"Unable to open Mission Board":@"暂时无法打开任务看板"];
        return;
    }
    int needs=0,running=0,unread=0,english=0;
    if (sscanf(line.UTF8String,"stats %d %d %d %d",&needs,&running,&unread,&english)!=4) return;
    self.english=english!=0;
    self.button.needs=needs;
    self.button.needsDisplay=YES;
    self.summary=[NSString stringWithFormat:self.english?
        @"Mission Board · Plugin   %d to review · %d running · %d unread":
        @"任务看板 · 插件   %d 待我 · %d 进行中 · %d 未读",needs,running,unread];
    [self.button setAccessibilityLabel:self.summary];
    if (self.button.hot && self.tip.visible) [self showTip:self.summary];
}

- (void)readInput {
    char bytes[256];
    ssize_t n=read(STDIN_FILENO,bytes,sizeof(bytes));
    if (n<0 && (errno==EAGAIN || errno==EINTR)) return;
    if (n<=0) exit(0);
    [self.buffer appendBytes:bytes length:(NSUInteger)n];
    while (self.buffer.length) {
        const char *first=self.buffer.bytes;
        const char *end=memchr(first,'\n',self.buffer.length);
        if (!end) { if (self.buffer.length>1024) exit(1); return; }
        NSUInteger length=end-first;
        NSString *line=[[NSString alloc] initWithBytes:first length:length encoding:NSASCIIStringEncoding];
        if (line) [self receive:line];
        [self.buffer replaceBytesInRange:NSMakeRange(0,length+1) withBytes:NULL length:0];
    }
}

- (void)start {
    self.buffer=[NSMutableData data];
    self.candidate=CGRectNull;
    self.panel=makePanel();
    self.panel.title=@"Mission Board Button";
    self.panel.accessibilityElement=YES;
    self.panel.accessibilityIdentifier=@"mission-board.panel";
    self.tip=makePanel();
    self.tip.ignoresMouseEvents=YES;
    self.tip.accessibilityElement=NO;
    self.button=[[RailButton alloc] initWithFrame:self.panel.contentView.bounds];
    self.button.accessibilityIdentifier=@"mission-board.open";
    self.button.bordered=NO;
    self.button.title=@"";
    self.button.target=self;
    self.button.action=@selector(clicked:);
    __weak Resident *weak=self;
    self.button.hover=^(BOOL entered) {
        if (!entered) { [weak.tip orderOut:nil]; return; }
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW,250*NSEC_PER_MSEC),dispatch_get_main_queue(),^{
            if (weak.button.hot && !weak.opening) [weak showTip:weak.summary];
        });
    };
    [self.panel.contentView addSubview:self.button];
    [self receive:@"stats 0 0 0 0"];
    self.app=CFBridgingRelease(AXUIElementCreateApplication(self.pid));
    AXUIElementSetMessagingTimeout((__bridge AXUIElementRef)self.app,0.125);
    AXObserverRef observer=NULL;
    if (AXObserverCreate(self.pid,changed,&observer)==kAXErrorSuccess) {
        self.observer=CFBridgingRelease(observer);
        CFRunLoopAddSource(CFRunLoopGetMain(),AXObserverGetRunLoopSource(observer),kCFRunLoopCommonModes);
        for (NSString *flag in @[@"AXFocusedWindowChanged",@"AXMenuOpened",@"AXWindowCreated",@"AXApplicationHidden"])
            AXObserverAddNotification(observer,(__bridge AXUIElementRef)self.app,(__bridge CFStringRef)flag,(__bridge void *)self);
    }
    NSNotificationCenter *workspace=NSWorkspace.sharedWorkspace.notificationCenter;
    for (NSString *name in @[NSWorkspaceDidActivateApplicationNotification,NSWorkspaceActiveSpaceDidChangeNotification,
                              NSWorkspaceScreensDidSleepNotification])
        [workspace addObserver:self selector:@selector(changed:) name:name object:nil];
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(changed:)
        name:NSApplicationDidChangeScreenParametersNotification object:nil];
    self.parentWatch=[self watchExit:getppid()];
    self.hostWatch=[self watchExit:self.pid];
    self.inputWatch=dispatch_source_create(DISPATCH_SOURCE_TYPE_READ,STDIN_FILENO,0,dispatch_get_main_queue());
    dispatch_source_set_event_handler(self.inputWatch,^{ [weak readInput]; });
    dispatch_resume(self.inputWatch);
    NSTimer *timer=[NSTimer timerWithTimeInterval:0.20 repeats:YES block:^(NSTimer *t) {
        [weak update];
    }];
    timer.tolerance=0.035;
    [NSRunLoop.mainRunLoop addTimer:timer forMode:NSRunLoopCommonModes];
    [self status:@"waiting"];
}

- (dispatch_source_t)watchExit:(pid_t)pid {
    dispatch_source_t source=dispatch_source_create(DISPATCH_SOURCE_TYPE_PROC,pid,DISPATCH_PROC_EXIT,dispatch_get_main_queue());
    if (!source) { report("host"); exit(1); }
    dispatch_source_set_event_handler(source,^{ exit(0); });
    dispatch_resume(source);
    return source;
}
@end

#ifndef RESIDENT_TEST
int main(int argc,char **argv) {
    @autoreleasepool {
        signal(SIGPIPE,SIG_IGN);
        if (argc!=3) return 2;
        pid_t pid=atoi(argv[1]);
        if (!ownsHost(pid)) { report("host"); return 1; }
        if (!AXIsProcessTrusted()) { report("permission"); return 1; }
        int lock=open(argv[2],O_CREAT|O_RDWR|O_NOFOLLOW|O_CLOEXEC,0600);
        struct stat stat;
        if (lock<0 || fstat(lock,&stat)!=0 || !S_ISREG(stat.st_mode) ||
            stat.st_uid!=getuid() || stat.st_nlink!=1 || flock(lock,LOCK_EX|LOCK_NB)) {
            report("busy"); return 1;
        }
        [NSApplication sharedApplication];
        [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
        __attribute__((objc_precise_lifetime)) Resident *worker=[Resident new];
        worker.pid=pid;
        [worker start];
        [NSApp run];
    }
    return 0;
}
#endif
