#include <CoreGraphics/CoreGraphics.h>
// Keep hover previews outside the captured content. Wheel events still target
// the region center; no click or AX interaction is needed.
static CGPoint scrollParkingPoint(CGRect region,CGRect window){
 const CGFloat inset=8;
 CGPoint candidates[]={CGPointMake(CGRectGetMidX(window),CGRectGetMinY(window)+inset),CGPointMake(CGRectGetMinX(window)+inset,CGRectGetMidY(window)),CGPointMake(CGRectGetMaxX(window)-inset,CGRectGetMidY(window)),CGPointMake(CGRectGetMidX(window),CGRectGetMaxY(window)-inset)};
 for(unsigned i=0;i<4;i++)if(CGRectContainsPoint(window,candidates[i])&&!CGRectContainsPoint(region,candidates[i]))return candidates[i];
 return CGPointMake(CGRectGetMaxX(region)-2,CGRectGetMinY(region)+2);
}
