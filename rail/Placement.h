#pragma once
#include <CoreGraphics/CoreGraphics.h>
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
