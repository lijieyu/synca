#import <Foundation/Foundation.h>
#import <Sentry/Sentry.h>
#import <Sentry/Sentry-Swift.h>
#import <node_api.h>
#import <sys/sysctl.h>
#import "diagnostics-sanitize.h"

static NSString *StringArgument(napi_env env,napi_value value){
 char buffer[1024];size_t count=0;
 if(napi_get_value_string_utf8(env,value,buffer,sizeof(buffer),&count)!=napi_ok||count>=sizeof(buffer)-1)return nil;
 return [[NSString alloc] initWithBytes:buffer length:count encoding:NSUTF8StringEncoding];
}
static napi_value Start(napi_env env,napi_callback_info info){
 @autoreleasepool {
  napi_value args[5],result;size_t count=5;
  napi_get_cb_info(env,info,&count,args,NULL,NULL);
  if(count!=5){napi_throw_type_error(env,NULL,"Expected diagnostics configuration");return NULL;}
  NSString *dsn=StringArgument(env,args[0]),*environment=StringArgument(env,args[1]),*release=StringArgument(env,args[2]),*build=StringArgument(env,args[3]),*cache=StringArgument(env,args[4]);
  NSURL *url=dsn?[NSURL URLWithString:dsn]:nil;
  if(![url.scheme isEqual:@"https"]||![url.host hasSuffix:@".ingest.us.sentry.io"]||![@[@"preview",@"production"] containsObject:environment]||![release hasPrefix:@"synca@"]||!build||![cache hasPrefix:@"/"]){
   napi_throw_type_error(env,NULL,"Invalid diagnostics configuration");return NULL;
  }
  static BOOL started=NO;
  if(!started){
   [SentrySDK startWithConfigureOptions:^(SentryOptions *options){
    options.cacheDirectoryPath=cache;options.dsn=dsn;options.environment=environment;options.releaseName=release;options.dist=build;
    options.sendDefaultPii=NO;options.maxBreadcrumbs=0;options.enableAutoBreadcrumbTracking=NO;
    options.enableNetworkBreadcrumbs=NO;options.enableNetworkTracking=NO;options.enableCaptureFailedRequests=NO;
    options.enableSwizzling=NO;options.enableAutoPerformanceTracing=NO;options.enableAutoSessionTracking=NO;
    options.enableAppHangTracking=NO;options.enableWatchdogTerminationTracking=NO;options.enableMemoryIntrospection=NO;
    options.enableLogs=NO;options.enableMetrics=NO;
    options.sendClientReports=NO;
    options.beforeSend=^SentryEvent *(SentryEvent *event){return SyncaSanitizeNativeEvent(event);};
   }];
   started=YES;
  }
  char boot[128]={0};size_t size=sizeof(boot);
  if(sysctlbyname("kern.bootsessionuuid",boot,&size,NULL,0)!=0)strcpy(boot,"unknown");
  napi_create_string_utf8(env,boot,NAPI_AUTO_LENGTH,&result);return result;
 }
}
#if SYNCA_DIAGNOSTICS_TEST
__attribute__((noinline)) void SyncaDiagnosticsControlledAbort(void){abort();}
static napi_value TestFlush(napi_env env,napi_callback_info info){[NSThread sleepForTimeInterval:3];[SentrySDK flush:10];napi_value result;napi_get_undefined(env,&result);return result;}
static napi_value TestCrash(napi_env env,napi_callback_info info){SyncaDiagnosticsControlledAbort();return NULL;}
#endif
static napi_value Initialize(napi_env env,napi_value exports){
 napi_value start;napi_create_function(env,"start",NAPI_AUTO_LENGTH,Start,NULL,&start);
 napi_set_named_property(env,exports,"start",start);
#if SYNCA_DIAGNOSTICS_TEST
 napi_value crash;napi_create_function(env,"testCrash",NAPI_AUTO_LENGTH,TestCrash,NULL,&crash);napi_set_named_property(env,exports,"testCrash",crash);
 napi_value flush;napi_create_function(env,"testFlush",NAPI_AUTO_LENGTH,TestFlush,NULL,&flush);napi_set_named_property(env,exports,"testFlush",flush);
#endif
 return exports;
}
NAPI_MODULE(NODE_GYP_MODULE_NAME,Initialize)
