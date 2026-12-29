#include <assert.h>
#include "Placement.h"

static void checkToolbar(void) {
    // Orca 1.4.324 at 2x. Coordinates in window points, including the
    // lower reveal button, Workspace Board toggle, account and progress text.
    CGRect rail=CGRectMake(0,36,40,817);
    CGRect target=CGRectMake(6,296,28,28);
    RailItem items[]={
        {CGRectMake(6,170,28,28),@"AXButton",NO},
        {CGRectMake(6,212,28,28),@"AXButton",NO},
        {CGRectMake(6,254,28,28),@"AXPopUpButton",YES},
        {CGRectMake(6,719,28,28),@"AXButton",NO},
        {CGRectMake(6,761,28,28),@"AXCheckBox",NO},
        {CGRectMake(6,803,28,28),@"AXPopUpButton",NO},
        {CGRectMake(3,810,12,10),@"AXStaticText",NO}
    };
    size_t count=sizeof(items)/sizeof(items[0]);
    assert(CGRectEqualToRect(availableSlot(rail,items,count),target));
    // A toolbar label or a toggle can occupy the space but cannot move the anchor.
    for (NSString *role in @[@"AXStaticText",@"AXCheckBox",@"AXSwitch",@"AXButton"]) {
        items[6].role=role;
        items[6].box=CGRectOffset(target,0,18);
        assert(CGRectIsNull(availableSlot(rail,items,count)));
        items[6].box=CGRectOffset(target,0,42);
        assert(CGRectEqualToRect(availableSlot(rail,items,count),target));
    }
    items[6].box=CGRectNull;
    assert(CGRectIsNull(availableSlot(rail,items,count)));
    items[6].box=CGRectMake(NAN,100,28,28);
    assert(CGRectIsNull(availableSlot(rail,items,count)));
    items[6].box=CGRectInfinite;
    assert(CGRectIsNull(availableSlot(rail,items,count)));
    // Ambiguous or missing anchors must never yield a clickable location.
    items[5].customize=YES;
    assert(CGRectIsNull(availableSlot(rail,items,count-1)));
    items[5].customize=NO;
    items[2].customize=NO;
    assert(CGRectIsNull(availableSlot(rail,items,count-1)));
    items[2].customize=YES;
    assert(CGRectIsNull(availableSlot(rail,items,3)));
    items[1].role=@"AXStaticText";
    assert(CGRectIsNull(availableSlot(rail,items,count-1)));
}

static void checkWindowHits(void) {
    CGRect slot=CGRectMake(6,419,28,28);
    __block int probes=0;
    // Only a click going to the exact main window can clear an overlap.
    assert(reachesHost(slot,982,71,0,^NSInteger(CGPoint p,NSInteger below) {
        assert(!below && CGRectContainsPoint(CGRectMake(6,535,28,28),p));
        ++probes;
        return 71;
    }));
    assert(probes==5);
    assert(reachesHost(slot,982,71,99,^NSInteger(CGPoint p,NSInteger below) {
        return below==99 ? 71 : 99;
    }));
    // A window above or below the button, a corner hit, and missing IDs all fail.
    assert(!reachesHost(slot,982,71,99,^NSInteger(CGPoint p,NSInteger below) {
        return below==99 ? 71 : 80;
    }));
    assert(!reachesHost(slot,982,71,99,^NSInteger(CGPoint p,NSInteger below) {
        return below==99 ? 80 : 99;
    }));
    assert(!reachesHost(slot,982,71,0,^NSInteger(CGPoint p,NSInteger below) {
        return p.x>33 && p.y>562 ? 70 : 71;
    }));
    assert(!reachesHost(slot,982,0,0,^NSInteger(CGPoint p,NSInteger below) { return 0; }));
    CGRect edge=CGRectMake(-10,100,0.4,0.6);
    assert(reachesHost(edge,982,71,0,^NSInteger(CGPoint p,NSInteger below) {
        return CGRectContainsPoint(screenToPanel(edge,982),p) ? 71 : 0;
    }));
}

int main(void) {
    checkWindowHits();
    @autoreleasepool { checkToolbar(); }
    CGRect rail = CGRectMake(-227,-1044,40,1020);
    CGRect a = CGRectMake(-221,-910,28,28);
    CGRect b = CGRectOffset(a,0,42);
    CGRect menu = CGRectOffset(b,0,42);
    CGRect slot = nextSlot(rail,a,b,menu);
    assert(CGRectEqualToRect(slot,CGRectMake(-221,-784,28,28)));
    assert(screenToPanel(slot,956).origin.y==1712);
    assert(CGRectIsNull(nextSlot(rail,a,CGRectOffset(b,7,0),menu)));
    assert(CGRectIsNull(nextSlot(rail,a,b,CGRectOffset(menu,0,8))));
    assert(CGRectIsNull(nextSlot(CGRectMake(-227,-1044,40,275),a,b,menu)));
    assert(!isVacant(slot,CGRectOffset(menu,0,41)));
    assert(!isVacant(slot,CGRectMake(-201,-797,14,96)));
    assert(isVacant(slot,b));
    assert(isVacant(slot,menu));
    assert(isVacant(slot,CGRectOffset(menu,0,84)));
    for (double s=0.7;s<=2;s+=0.1) {
        CGRect t = CGRectMake(0,0,40*s,480*s);
        CGRect x = CGRectMake(6*s,8*s,28*s,28*s);
        CGRect z = nextSlot(t,x,CGRectOffset(x,0,42*s),CGRectOffset(x,0,84*s));
        assert(!CGRectIsNull(z));
        assert(fabs(z.origin.y-134*s)<0.01);
    }
    return 0;
}
