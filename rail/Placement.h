#pragma once
#include <CoreGraphics/CoreGraphics.h>
#import <Foundation/Foundation.h>
#include <math.h>

// Accessibility and Core Graphics use the top left of the primary display.
// AppKit uses its bottom left, even when the other display has negative bounds.
static inline CGRect screenToPanel(CGRect r,CGFloat primaryHeight) {
    r.origin.y = primaryHeight - CGRectGetMaxY(r);
    return r;
}

static inline bool isVacant(CGRect r,CGRect neighbor) {
    return !CGRectIntersectsRect(CGRectInset(r,-1,-1),neighbor);
}

// Infer the pitch from two preceding controls. Ambiguity means no button.
static inline CGRect nextSlot(CGRect rail,CGRect a,CGRect b,CGRect menu) {
    CGFloat width = menu.size.width;
    CGFloat gap = menu.origin.y-b.origin.y;
    if (width<16 || width>65 || fabs(width-menu.size.height)>2 ||
        rail.size.width>width*2 || rail.size.height<rail.size.width*3 ||
        fabs(CGRectGetMidX(menu)-CGRectGetMidX(rail))>2 ||
        gap<width+2 || gap>width*2 || fabs(b.origin.y-a.origin.y-gap)>2)
        return CGRectNull;
    CGRect controls[] = {a,b,menu};
    for (int i=0; i<3; ++i) {
        CGRect r=controls[i];
        if (!CGRectContainsRect(rail,r) || fabs(r.origin.x-menu.origin.x)>2 ||
            fabs(r.size.height-menu.size.height)>2 || fabs(r.size.width-width)>2)
            return CGRectNull;
    }
    CGRect slot = CGRectOffset(menu,0,gap);
    return CGRectContainsRect(rail,CGRectInset(slot,-1,-1)) ? slot : CGRectNull;
}

typedef struct {
    CGRect box;
    NSString *role;
    BOOL customize;
} RailItem;

// Accessibility may also expose labels and toggle buttons in the lower
// cluster. Only real buttons establish the pitch. Every frame blocks a hit.
static inline CGRect availableSlot(CGRect rail,const RailItem *items,size_t count) {
    CGRect a=CGRectNull,b=CGRectNull,slot=CGRectNull;
    bool below=false;
    for (size_t i=0;i<count;i++) {
        RailItem item=items[i];
        if (!isfinite(item.box.origin.x) || !isfinite(item.box.origin.y) ||
            !isfinite(item.box.size.width) || !isfinite(item.box.size.height) ||
            CGRectIsInfinite(item.box) || !item.role) return CGRectNull;
        if (item.customize) {
            if (!CGRectIsNull(slot) || CGRectIsNull(a) || ![item.role isEqual:@"AXPopUpButton"])
                return CGRectNull;
            slot=nextSlot(rail,a,b,item.box);
            if (CGRectIsNull(slot)) return CGRectNull;
        } else if ([item.role isEqual:@"AXButton"] || [item.role isEqual:@"AXPopUpButton"]) {
            a=b;
            b=item.box;
            if (!CGRectIsNull(slot) && CGRectGetMinY(b)>=CGRectGetMaxY(slot)) below=true;
        }
    }
    if (!below) return CGRectNull;
    for (size_t i=0;i<count;i++) if (!isVacant(slot,items[i].box)) return CGRectNull;
    return slot;
}
