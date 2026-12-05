#import <AppKit/AppKit.h>
#import <CoreGraphics/CoreGraphics.h>
#include <stdio.h>
#include <string.h>
#include <math.h>
#include <unistd.h>
// Dock owns a full-display non-interactive overlay (layer 20); it is not the content window.
static pid_t dockPID=0;
static NSDictionary *windowAt(CGPoint point, BOOL choosingTarget){
 NSArray *list=CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly|kCGWindowListExcludeDesktopElements,kCGNullWindowID));
 for(NSDictionary *w in list){CGRect r;
  // The frozen selection panel may remain in WindowServer briefly after hide().
  // Clicking the panel can also raise our main window. Skip capture-owner
  // windows only when choosing the target; later they still count as occlusion.
  if([w[(id)kCGWindowOwnerPID] intValue]==getppid()&&(choosingTarget||[w[(id)kCGWindowLayer] intValue]>0))continue;
  if([w[(id)kCGWindowOwnerPID] intValue]==dockPID||[w[(id)kCGWindowLayer] intValue]<0||[w[(id)kCGWindowOwnerPID] intValue]<=0||[w[(id)kCGWindowAlpha] doubleValue]<=0)continue;
  if(CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)w[(id)kCGWindowBounds],&r)&&CGRectContainsPoint(r,point))return w;
 }return nil;
}
int main(int argc,const char **argv){@autoreleasepool{
 if(argc==2&&!strcmp(argv[1],"--request-permission")){
  // PostEvent is sandbox-compatible; full AX trust is a different permission.
  if(!CGPreflightPostEventAccess())CGRequestPostEventAccess();
  printf("{\"allowed\":%s}\n",CGPreflightPostEventAccess()?"true":"false");return 0;
 }
 if(argc!=5)return 2;dockPID=[NSRunningApplication runningApplicationsWithBundleIdentifier:@"com.apple.dock"].firstObject.processIdentifier;CGRect region=CGRectMake(atof(argv[1]),atof(argv[2]),atof(argv[3]),atof(argv[4]));
 if(!isfinite(region.origin.x)||!isfinite(region.origin.y)||region.size.width<16||region.size.height<32||region.size.width>20000||region.size.height>20000)return 2;
 CGPoint center=CGPointMake(CGRectGetMidX(region),CGRectGetMidY(region));NSDictionary *original=windowAt(center,YES);
 if(!original)return 3;pid_t pid=[original[(id)kCGWindowOwnerPID] intValue];NSNumber *identifier=original[(id)kCGWindowNumber];
 char line[40];while(fgets(line,sizeof(line),stdin)){
  BOOL allowed=CGPreflightPostEventAccess();
  if(!strncmp(line,"resume",6)&&allowed)[[NSRunningApplication runningApplicationWithProcessIdentifier:pid] activateWithOptions:0];
  // NSWorkspace activation state is refreshed by the run loop. This helper
  // otherwise blocks in fgets and would keep the launch-time foreground app.
  CFRunLoopRunInMode(kCFRunLoopDefaultMode,0.001,true);
  CGEventRef mouse=CGEventCreate(NULL);CGPoint cursor=mouse?CGEventGetLocation(mouse):CGPointMake(-1e9,-1e9);if(mouse)CFRelease(mouse);
  NSDictionary *current=windowAt(center,NO);
  // Scroll at the real pointer only. Retargeting a posted wheel event also
  // relocates the visible pointer on macOS; never pull it into the selection.
  BOOL valid=[current[(id)kCGWindowNumber] isEqual:identifier]&&NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier==pid&&CGRectContainsPoint(region,cursor)&&[windowAt(cursor,NO)[(id)kCGWindowNumber] isEqual:identifier];
  if(getenv("SYNCA_SCROLL_DIAGNOSTICS"))fprintf(stderr,"cursor %.0f %.0f original %u pid %d layer %d front %d center %u cursor-window %u\n",cursor.x,cursor.y,identifier.unsignedIntValue,pid,[original[(id)kCGWindowLayer] intValue],NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier,[current[(id)kCGWindowNumber] unsignedIntValue],[windowAt(cursor,NO)[(id)kCGWindowNumber] unsignedIntValue]);
  BOOL ok=YES;
  if(!strncmp(line,"scroll",6)){
   if(!valid||!allowed)ok=NO;
   else {int amount=MAX(24,MIN(160,(int)(region.size.height*0.22)));CGEventRef event=CGEventCreateScrollWheelEvent(NULL,kCGScrollEventUnitPixel,1,-amount);if(!event)ok=NO;else{CGEventPost(kCGSessionEventTap,event);CFRelease(event);}}
  }
  unsigned long long manual=CGEventSourceCounterForEventType(kCGEventSourceStateHIDSystemState,kCGEventScrollWheel);
  printf("{\"ok\":%s,\"valid\":%s,\"allowed\":%s,\"manual\":%llu}\n",ok?"true":"false",valid?"true":"false",allowed?"true":"false",manual);fflush(stdout);
 }
 return 0;
}}
