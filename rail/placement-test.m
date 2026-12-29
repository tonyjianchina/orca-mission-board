#include <assert.h>
#include "Placement.h"

int main(void) {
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
