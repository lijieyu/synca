#import <Foundation/Foundation.h>
#import <CoreGraphics/CoreGraphics.h>
#import <ScreenCaptureKit/ScreenCaptureKit.h>
#import <ImageIO/ImageIO.h>
#include <node_api.h>
#include <math.h>

// SCK callbacks may arrive after a timeout. Their retained reply objects must
// outlive the N-API work item; callbacks never access that work item directly.
@interface SyncaCaptureReply : NSObject
@property(nonatomic, strong) SCShareableContent *content;
@property(nonatomic, strong) NSError *error;
@property(nonatomic, assign) CGImageRef image;
@end
@implementation SyncaCaptureReply
- (void)dealloc { if (_image) CGImageRelease(_image); }
@end

@interface SyncaCaptureJob : NSObject
@property(nonatomic, assign) napi_async_work work;
@property(nonatomic, assign) napi_deferred deferred;
@property(nonatomic, assign) BOOL screenshots;
@property(nonatomic, strong) NSArray<NSNumber *> *excludedWindows;
@property(nonatomic, strong) NSArray *screens;
@property(nonatomic, strong) NSArray *windows;
@property(nonatomic, copy) NSString *errorCode;
@property(nonatomic, copy) NSString *errorMessage;
@property(nonatomic, assign) double lookupMs;
@property(nonatomic, assign) double captureMs;
@property(nonatomic, assign) double encodeMs;
@end
@implementation SyncaCaptureJob
@end

static void fail(SyncaCaptureJob *job, NSString *code, NSString *message) {
    job.errorCode = code;
    job.errorMessage = message;
}
static void failNative(SyncaCaptureJob *job, NSError *error) {
    BOOL denied = [error.domain isEqualToString:SCStreamErrorDomain] && error.code == SCStreamErrorUserDeclined;
    fail(job, denied ? @"SCREEN_PERMISSION_REQUIRED" : @"SCREEN_CAPTURE_FAILED",
         error.localizedDescription ?: @"Screen capture failed");
}

static NSArray *windowBounds(void) {
    // CGWindowList preserves front-to-back order, unlike SCShareableContent.
    NSArray *windows = CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID));
    if (!windows) return nil;
    NSMutableArray *result = [NSMutableArray array];
    for (NSDictionary *window in windows) {
        if ([window[(id)kCGWindowLayer] intValue] != 0 || [window[(id)kCGWindowAlpha] doubleValue] <= 0) continue;
        CGRect rect;
        if (!CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)window[(id)kCGWindowBounds], &rect) || rect.size.width < 20 || rect.size.height < 20) continue;
        [result addObject:@{@"x":@(rect.origin.x), @"y":@(rect.origin.y), @"width":@(rect.size.width), @"height":@(rect.size.height), @"pid":window[(id)kCGWindowOwnerPID] ?: @0}];
    }
    return result;
}

static void execute(napi_env env, void *data) {
    @autoreleasepool {
        SyncaCaptureJob *job = (__bridge SyncaCaptureJob *)data;
        if (job.screenshots) {
            if (@available(macOS 14.0, *)) {} else {
                fail(job, @"SCREEN_CAPTURE_UNSUPPORTED", @"Native screenshots require macOS 14 or later");
                return;
            }
        }
        CFAbsoluteTime lookupStarted = CFAbsoluteTimeGetCurrent();
        dispatch_time_t deadline = dispatch_time(DISPATCH_TIME_NOW, 10 * NSEC_PER_SEC);
        dispatch_semaphore_t ready = dispatch_semaphore_create(0);
        SyncaCaptureReply *reply = [SyncaCaptureReply new];
        [SCShareableContent getShareableContentExcludingDesktopWindows:YES onScreenWindowsOnly:YES completionHandler:^(SCShareableContent *content, NSError *error) {
            reply.content = content;
            reply.error = error;
            dispatch_semaphore_signal(ready);
        }];
        if (dispatch_semaphore_wait(ready, deadline) != 0) {
            fail(job, @"SCREEN_CAPTURE_TIMEOUT", @"Screen content lookup timed out");
            return;
        }
        if (reply.error) { failNative(job, reply.error); return; }
        if (!reply.content || !reply.content.displays.count) {
            fail(job, @"SCREEN_CAPTURE_FAILED", @"No capturable display");
            return;
        }
        job.windows = windowBounds();
        job.lookupMs = (CFAbsoluteTimeGetCurrent() - lookupStarted) * 1000;
        if (!job.windows) { fail(job, @"SCREEN_CAPTURE_FAILED", @"Window enumeration failed"); return; }
        if (!job.screenshots) return;

        if (@available(macOS 14.0, *)) {
            NSMutableArray *screens = [NSMutableArray array];
            for (SCDisplay *display in reply.content.displays) {
                NSArray *excluded = [reply.content.windows filteredArrayUsingPredicate:[NSPredicate predicateWithBlock:^BOOL(SCWindow *window, NSDictionary *bindings) { return [job.excludedWindows containsObject:@(window.windowID)]; }]];
                SCContentFilter *filter = [[SCContentFilter alloc] initWithDisplay:display excludingWindows:excluded];
                // CGDisplayPixelsWide/High can report logical dimensions for
                // HiDPI modes. SCK's own content geometry includes orientation
                // and its point-to-backing-pixel scale.
                double scale = filter.pointPixelScale;
                double pixelWidth = ceil(filter.contentRect.size.width * scale);
                double pixelHeight = ceil(filter.contentRect.size.height * scale);
                if (!isfinite(scale) || scale <= 0 || !isfinite(pixelWidth) || !isfinite(pixelHeight) ||
                    pixelWidth <= 0 || pixelHeight <= 0 || pixelWidth > 16384 || pixelHeight > 16384 || pixelWidth * pixelHeight > 40000000) {
                    fail(job, @"SCREEN_CAPTURE_FAILED", @"Unsupported display dimensions");
                    return;
                }
                size_t width = (size_t)pixelWidth, height = (size_t)pixelHeight;
                SCStreamConfiguration *config = [SCStreamConfiguration new];
                config.width = width;
                config.height = height;
                config.showsCursor = NO;
                config.colorSpaceName = kCGColorSpaceSRGB;
                CFAbsoluteTime captureStarted = CFAbsoluteTimeGetCurrent();
                SyncaCaptureReply *frame = [SyncaCaptureReply new];
                dispatch_semaphore_t captured = dispatch_semaphore_create(0);
                [SCScreenshotManager captureImageWithFilter:filter configuration:config completionHandler:^(CGImageRef image, NSError *error) {
                    frame.error = error;
                    frame.image = image ? CGImageRetain(image) : NULL;
                    dispatch_semaphore_signal(captured);
                }];
                if (dispatch_semaphore_wait(captured, deadline) != 0) {
                    fail(job, @"SCREEN_CAPTURE_TIMEOUT", @"Screenshot timed out");
                    return;
                }
                if (frame.error) { failNative(job, frame.error); return; }
                if (!frame.image || !CGImageGetWidth(frame.image) || !CGImageGetHeight(frame.image)) {
                    fail(job, @"SCREEN_CAPTURE_FAILED", @"Screenshot returned no image");
                    return;
                }
                if (CGImageGetWidth(frame.image) != width || CGImageGetHeight(frame.image) != height) {
                    fail(job, @"SCREEN_CAPTURE_FAILED", @"Screenshot dimensions do not match display backing pixels");
                    return;
                }
                job.captureMs += (CFAbsoluteTimeGetCurrent() - captureStarted) * 1000;
                CFAbsoluteTime encodeStarted = CFAbsoluteTimeGetCurrent();
                NSMutableData *png = [NSMutableData data];
                CGImageDestinationRef destination = CGImageDestinationCreateWithData((__bridge CFMutableDataRef)png, CFSTR("public.png"), 1, NULL);
                if (!destination) { fail(job, @"SCREEN_CAPTURE_FAILED", @"PNG encoder unavailable"); return; }
                // ImageIO encoding runs on this worker, never Electron's UI thread.
                CGImageDestinationAddImage(destination, frame.image, NULL);
                BOOL encoded = CGImageDestinationFinalize(destination);
                CFRelease(destination);
                job.encodeMs += (CFAbsoluteTimeGetCurrent() - encodeStarted) * 1000;
                if (!encoded || !png.length) { fail(job, @"SCREEN_CAPTURE_FAILED", @"PNG encoding failed"); return; }
                [screens addObject:@{@"displayId":@(display.displayID), @"width":@(CGImageGetWidth(frame.image)), @"height":@(CGImageGetHeight(frame.image)), @"png":png}];
            }
            job.screens = screens;
        }
    }
}

static void numberProperty(napi_env env, napi_value object, const char *key, double number) {
    napi_value value;
    napi_create_double(env, number, &value);
    napi_set_named_property(env, object, key, value);
}

static void complete(napi_env env, napi_status status, void *data) {
    SyncaCaptureJob *job = (__bridge_transfer SyncaCaptureJob *)data;
    if (status != napi_ok && !job.errorCode) fail(job, @"SCREEN_CAPTURE_FAILED", @"Screen capture cancelled");
    if (job.errorCode) {
        napi_value code, message, error;
        napi_create_string_utf8(env, job.errorCode.UTF8String, NAPI_AUTO_LENGTH, &code);
        napi_create_string_utf8(env, job.errorMessage.UTF8String, NAPI_AUTO_LENGTH, &message);
        napi_create_error(env, code, message, &error);
        napi_reject_deferred(env, job.deferred, error);
    } else {
        napi_value result, windows;
        napi_create_object(env, &result);
        napi_create_array_with_length(env, job.windows.count, &windows);
        uint32_t index = 0;
        for (NSDictionary *bounds in job.windows) {
            napi_value window;
            napi_create_object(env, &window);
            for (NSString *key in @[@"x", @"y", @"width", @"height", @"pid"]) numberProperty(env, window, key.UTF8String, [bounds[key] doubleValue]);
            napi_set_element(env, windows, index++, window);
        }
        napi_set_named_property(env, result, "windows", windows);
        napi_value timings;
        napi_create_object(env, &timings);
        numberProperty(env, timings, "lookupMs", job.lookupMs);
        numberProperty(env, timings, "captureMs", job.captureMs);
        numberProperty(env, timings, "encodeMs", job.encodeMs);
        napi_set_named_property(env, result, "timings", timings);
        if (job.screenshots) {
            napi_value screens;
            napi_create_array_with_length(env, job.screens.count, &screens);
            index = 0;
            for (NSDictionary *screen in job.screens) {
                napi_value value, png;
                napi_create_object(env, &value);
                for (NSString *key in @[@"displayId", @"width", @"height"]) numberProperty(env, value, key.UTF8String, [screen[key] doubleValue]);
                NSData *bytes = screen[@"png"];
                napi_create_buffer_copy(env, bytes.length, bytes.bytes, NULL, &png);
                napi_set_named_property(env, value, "png", png);
                napi_set_element(env, screens, index++, value);
            }
            napi_set_named_property(env, result, "screens", screens);
        }
        napi_resolve_deferred(env, job.deferred, result);
    }
    napi_delete_async_work(env, job.work);
}

static napi_value begin(napi_env env, BOOL screenshots, napi_callback_info info) {
    SyncaCaptureJob *job = [SyncaCaptureJob new];
    job.screenshots = screenshots;
    size_t argc=1; napi_value args[1]; napi_get_cb_info(env,info,&argc,args,NULL,NULL);
    NSMutableArray *excluded=[NSMutableArray array]; bool array=false;
    if(argc && napi_is_array(env,args[0],&array)==napi_ok && array){
        uint32_t count=0; napi_get_array_length(env,args[0],&count);
        if(count>8){napi_throw_error(env,NULL,"Too many excluded windows");return NULL;}
        for(uint32_t i=0;i<count;i++){napi_value v;uint32_t id=0;napi_get_element(env,args[0],i,&v);if(napi_get_value_uint32(env,v,&id)==napi_ok && id)[excluded addObject:@(id)];}
    }
    job.excludedWindows=excluded;
    napi_value promise, name;
    napi_deferred deferred;
    if (napi_create_promise(env, &deferred, &promise) != napi_ok) return NULL;
    job.deferred = deferred;
    napi_create_string_utf8(env, "Synca screen capture", NAPI_AUTO_LENGTH, &name);
    napi_async_work work;
    void *data = (__bridge_retained void *)job;
    napi_status status = napi_create_async_work(env, NULL, name, execute, complete, data, &work);
    if (status == napi_ok) {
        job.work = work;
        status = napi_queue_async_work(env, work);
    }
    if (status != napi_ok) {
        if (job.work) napi_delete_async_work(env, job.work);
        CFBridgingRelease(data);
        napi_throw_error(env, "SCREEN_CAPTURE_FAILED", "Could not schedule screen capture");
        return NULL;
    }
    return promise;
}
static napi_value captureScreens(napi_env env, napi_callback_info info) { return begin(env, YES, info); }
static napi_value shareableContent(napi_env env, napi_callback_info info) { return begin(env, NO, info); }
static napi_value initialize(napi_env env, napi_value exports) {
    napi_value capture, content, supported;
    napi_create_function(env, "captureScreens", NAPI_AUTO_LENGTH, captureScreens, NULL, &capture);
    napi_set_named_property(env, exports, "captureScreens", capture);
    napi_create_function(env, "shareableContent", NAPI_AUTO_LENGTH, shareableContent, NULL, &content);
    napi_set_named_property(env, exports, "shareableContent", content);
    BOOL available = NO;
    if (@available(macOS 14.0, *)) available = YES;
    napi_get_boolean(env, available, &supported);
    napi_set_named_property(env, exports, "supportsCaptureScreens", supported);
    return exports;
}
NAPI_MODULE(NODE_GYP_MODULE_NAME, initialize)
