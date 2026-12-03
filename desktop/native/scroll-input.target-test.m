#import <AppKit/AppKit.h>
#import <CoreGraphics/CoreGraphics.h>
static CFArrayRef fixture;
static CFArrayRef testWindows(CGWindowListOption o,CGWindowID i){return CFRetain(fixture);}
#define CGWindowListCopyWindowInfo testWindows
#define main helper_main
#include "scroll-input.m"
#undef main
int main(){@autoreleasepool{
NSDictionary *(^window)(pid_t,int,int)=^NSDictionary *(pid_t pid,int layer,int number){return @{(id)kCGWindowOwnerPID:@(pid),(id)kCGWindowLayer:@(layer),(id)kCGWindowNumber:@(number),(id)kCGWindowAlpha:@1,(id)kCGWindowBounds:CFBridgingRelease(CGRectCreateDictionaryRepresentation(CGRectMake(0,0,1000,1000)))};};
fixture=(__bridge CFArrayRef)@[window(getppid(),0,10),window(12345,0,20)];
NSDictionary *target=windowAt(CGPointMake(200,200),YES);
if([target[(id)kCGWindowNumber] intValue]!=20){fprintf(stderr,"FAIL: capture owner selected instead of browser\n");return 1;}
if([windowAt(CGPointMake(200,200),NO)[(id)kCGWindowNumber] intValue]!=10)return 2;
return 0;
}}
