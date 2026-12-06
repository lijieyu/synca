#import <Sentry/Sentry.h>
#import "diagnostics-sanitize.h"
int main(void){@autoreleasepool{
 SentryEvent *event=[[SentryEvent alloc] initWithLevel:kSentryLevelFatal];
 event.releaseName=@"synca@abcdef1"; event.environment=@"preview";event.dist=@"162";
 event.extra=@{@"note":@"private text"};event.tags=@{@"account":@"private@example.com"};
 SentryException *exception=[[SentryException alloc] initWithValue:@"private text" type:@"SIGABRT"];
 SentryFrame *frame=[[SentryFrame alloc] init];frame.instructionAddress=@"0x1234";frame.fileName=@"/Users/private/notes";
 exception.stacktrace=[[SentryStacktrace alloc] initWithFrames:@[frame] registers:@{@"x1":@"secret"}];event.exceptions=@[exception];
 SentryEvent *clean=SyncaSanitizeNativeEvent(event);
 NSCAssert(clean.extra==nil,@"no extras");NSCAssert(clean.user==nil,@"no identity");
 NSCAssert([clean.tags[@"surface"] isEqual:@"desktop-native"],@"surface");
 NSCAssert([clean.exceptions[0].value isEqual:@"[redacted]"],@"redaction");
 NSCAssert(clean.exceptions[0].stacktrace.frames[0].fileName==nil,@"no local paths");
 NSCAssert([clean.exceptions[0].stacktrace.frames[0].instructionAddress isEqual:@"0x1234"],@"keep stack");
 NSCAssert(clean.exceptions[0].stacktrace.registers.count==0,@"no registers");
 NSCAssert([clean.dist isEqual:@"162"],@"build");
 NSCAssert(SyncaSanitizeNativeEvent([[SentryEvent alloc] initWithLevel:kSentryLevelError])==nil,@"no non-crash events");
 puts("Native sanitization passed");
}return 0;}
