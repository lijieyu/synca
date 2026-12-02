#import <AppKit/AppKit.h>
#import <CoreGraphics/CoreGraphics.h>
#include <stdio.h>
#include <string.h>
#include <math.h>
#include <unistd.h>
#include "scroll-cursor.h"
// Dock owns a full-display non-interactive overlay (layer 20); it is not the content window.
static pid_t dockPID=0;
static NSDictionary *windowAt(CGPoint point){
 NSArray *list=CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly|kCGWindowListExcludeDesktopElements,kCGNullWindowID));
 for(NSDictionary *w in list){CGRect r;
  // The frozen selection panel may remain in WindowServer briefly after hide().
  // Never bind a scrolling session to our own overlay; keep normal app windows.
  if([w[(id)kCGWindowOwnerPID] intValue]==getppid()&&[w[(id)kCGWindowLayer] intValue]>0)continue;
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
 CGPoint center=CGPointMake(CGRectGetMidX(region),CGRectGetMidY(region));NSDictionary *original=windowAt(center);
 if(!original)return 3;pid_t pid=[original[(id)kCGWindowOwnerPID] intValue];NSNumber *identifier=original[(id)kCGWindowNumber];
 CGRect targetBounds=region;CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)original[(id)kCGWindowBounds],&targetBounds);
 CGPoint parking=scrollParkingPoint(region,targetBounds);
 char line[40];while(fgets(line,sizeof(line),stdin)){
  BOOL allowed=CGPreflightPostEventAccess();
  if(!strncmp(line,"resume",6)&&allowed){[[NSRunningApplication runningApplicationWithProcessIdentifier:pid] activateWithOptions:0];CGWarpMouseCursorPosition(parking);CGEventRef move=CGEventCreateMouseEvent(NULL,kCGEventMouseMoved,parking,kCGMouseButtonLeft);if(move){CGEventPost(kCGSessionEventTap,move);CFRelease(move);}}
  // NSWorkspace activation state is refreshed by the run loop. This helper
  // otherwise blocks in fgets and would keep the launch-time foreground app.
  CFRunLoopRunInMode(kCFRunLoopDefaultMode,0.001,true);
  CGEventRef mouse=CGEventCreate(NULL);CGPoint cursor=mouse?CGEventGetLocation(mouse):CGPointMake(-1e9,-1e9);if(mouse)CFRelease(mouse);
  NSDictionary *current=windowAt(center);
  BOOL parked=fabs(cursor.x-parking.x)<1&&fabs(cursor.y-parking.y)<1;
  BOOL valid=(parked||CGRectContainsPoint(region,cursor))&&[current[(id)kCGWindowNumber] isEqual:identifier]&&[windowAt(cursor)[(id)kCGWindowNumber] isEqual:identifier]&&NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier==pid;
  if(getenv("SYNCA_SCROLL_DIAGNOSTICS"))fprintf(stderr,"cursor %.0f %.0f original %u pid %d layer %d front %d center %u cursor-window %u\n",cursor.x,cursor.y,identifier.unsignedIntValue,pid,[original[(id)kCGWindowLayer] intValue],NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier,[current[(id)kCGWindowNumber] unsignedIntValue],[windowAt(cursor)[(id)kCGWindowNumber] unsignedIntValue]);
  BOOL ok=YES;
  if(!strncmp(line,"scroll",6)){
   if(!valid||!allowed)ok=NO;
   else {int amount=MAX(24,MIN(160,(int)(region.size.height*0.22)));CGEventRef event=CGEventCreateScrollWheelEvent(NULL,kCGScrollEventUnitPixel,1,-amount);if(!event)ok=NO;else{CGEventSetLocation(event,center);CGEventPost(kCGSessionEventTap,event);CFRelease(event);
    // A wheel event also updates the session cursor position. Queue a move
    // after it so hover cards cannot obscure subsequent captured frames.
    CGEventRef move=CGEventCreateMouseEvent(NULL,kCGEventMouseMoved,parking,kCGMouseButtonLeft);if(move){CGEventPost(kCGSessionEventTap,move);CFRelease(move);}}}
  }
  unsigned long long manual=CGEventSourceCounterForEventType(kCGEventSourceStateHIDSystemState,kCGEventScrollWheel);
  printf("{\"ok\":%s,\"valid\":%s,\"allowed\":%s,\"manual\":%llu}\n",ok?"true":"false",valid?"true":"false",allowed?"true":"false",manual);fflush(stdout);
 }
 return 0;
}}
