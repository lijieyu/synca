#import "diagnostics-sanitize.h"
SentryEvent *SyncaSanitizeNativeEvent(SentryEvent *event) {
 if(event.exceptions.count==0)return nil;
 SentryEvent *clean=[[SentryEvent alloc] initWithLevel:event.level];
 clean.eventId=event.eventId;clean.timestamp=event.timestamp;clean.platform=@"cocoa";
 clean.releaseName=event.releaseName;clean.dist=event.dist;clean.environment=event.environment;
 clean.tags=@{@"surface":@"desktop-native",@"kind":@"native-crash"};
 NSSet *types=[NSSet setWithArray:@[@"EXC_BAD_ACCESS",@"EXC_BREAKPOINT",@"EXC_CRASH",@"EXC_BAD_INSTRUCTION",@"SIGABRT",@"SIGSEGV",@"SIGTRAP"]];
 NSMutableArray *exceptions=[NSMutableArray new];
 for(SentryException *source in event.exceptions){
  if(exceptions.count>=5)break;
  SentryException *exception=[[SentryException alloc] initWithValue:@"[redacted]" type:[types containsObject:source.type]?source.type:@"NativeCrash"];
  if(source.mechanism){
   NSSet *mechanisms=[NSSet setWithArray:@[@"mach",@"signal",@"nsexception",@"cpp_exception"]];
   SentryMechanism *mechanism=[[SentryMechanism alloc] initWithType:[mechanisms containsObject:source.mechanism.type]?source.mechanism.type:@"generic"];
   if(source.mechanism.handled!=nil)mechanism.handled=@(source.mechanism.handled.boolValue);
   exception.mechanism=mechanism;
  }
  if(source.stacktrace){
   NSMutableArray *frames=[NSMutableArray new];
   NSUInteger count=source.stacktrace.frames.count;
   for(NSUInteger i=count>100?count-100:0;i<count;i++){
    SentryFrame *sourceFrame=source.stacktrace.frames[i],*frame=[[SentryFrame alloc] init];
    frame.instructionAddress=sourceFrame.instructionAddress;frame.imageAddress=sourceFrame.imageAddress;
    frame.symbolAddress=sourceFrame.symbolAddress;frame.inApp=sourceFrame.inApp;
    [frames addObject:frame];
   }
   exception.stacktrace=[[SentryStacktrace alloc] initWithFrames:frames registers:@{}];
  }
  [exceptions addObject:exception];
 }
 clean.exceptions=exceptions;
 NSMutableArray *images=[NSMutableArray new];
 for(SentryDebugMeta *source in event.debugMeta){
  if(images.count>=300)break;
  SentryDebugMeta *image=[[SentryDebugMeta alloc] init];
  image.debugID=source.debugID;image.type=source.type;image.imageSize=source.imageSize;
  image.imageAddress=source.imageAddress;image.imageVmAddress=source.imageVmAddress;
  image.codeFile=source.codeFile.lastPathComponent;[images addObject:image];
 }
 clean.debugMeta=images;
 return clean;
}
