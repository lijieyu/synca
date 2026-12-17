#import <AppKit/AppKit.h>
#include <node_api.h>
#include <string.h>

// Electron supplies an NSView*, not an NSWindow*. Called only by the main
// process while the BrowserWindow is alive, before its first presentation.
static napi_value configure(napi_env env, napi_callback_info info) {
    size_t argc = 1, size = 0;
    napi_value argument, result;
    void *bytes = NULL, *handle = NULL;
    bool isBuffer = false;
    if (napi_get_cb_info(env, info, &argc, &argument, NULL, NULL) != napi_ok ||
        argc != 1 || napi_is_buffer(env, argument, &isBuffer) != napi_ok || !isBuffer ||
        napi_get_buffer_info(env, argument, &bytes, &size) != napi_ok || size != sizeof(handle)) {
        napi_throw_type_error(env, NULL, "Expected an Electron native window handle");
        return NULL;
    }
    if (![NSThread isMainThread]) {
        napi_throw_error(env, NULL, "Capture window configuration requires the main thread");
        return NULL;
    }
    memcpy(&handle, bytes, sizeof(handle));
    if (handle == NULL) {
        napi_throw_type_error(env, NULL, "Missing native window handle");
        return NULL;
    }
    NSView *view = (__bridge NSView *)handle;
    NSWindow *window = view.window;
    if (window == nil) {
        napi_throw_error(env, NULL, "Capture view has no window");
        return NULL;
    }
    // AppKit otherwise infers an automatic panel zoom/fade for orderFront /
    // orderOut. A frozen full-desktop image must appear/disappear instantly.
    window.animationBehavior = NSWindowAnimationBehaviorNone;
    napi_get_boolean(env, window.animationBehavior == NSWindowAnimationBehaviorNone, &result);
    return result;
}

// Save panels can activate the app even for a nonactivating capture overlay.
// Remember the running application itself so a recycled PID cannot be targeted.
static void releaseTarget(napi_env env, void *data, void *hint) {
    CFRelease(data);
}

static napi_value returnFocus(napi_env env, napi_callback_info info) {
    void *data = NULL;
    if (napi_get_cb_info(env, info, NULL, NULL, NULL, &data) != napi_ok || !data) return NULL;
    NSRunningApplication *target = (__bridge NSRunningApplication *)data;
    if (NSApp.isActive && !target.terminated && !target.hidden &&
        NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier == NSProcessInfo.processInfo.processIdentifier) {
        if (@available(macOS 14.0, *)) [NSApp yieldActivationToApplication:target];
        [target activateWithOptions:0];
    }
    return NULL;
}

static napi_value rememberFocus(napi_env env, napi_callback_info info) {
    NSRunningApplication *target = NSWorkspace.sharedWorkspace.frontmostApplication;
    if (!target || target.processIdentifier == NSProcessInfo.processInfo.processIdentifier) return NULL;
    void *data = (__bridge_retained void *)target;
    napi_value callback;
    if (napi_create_function(env, "returnFocus", NAPI_AUTO_LENGTH, returnFocus, data, &callback) != napi_ok ||
        napi_add_finalizer(env, callback, data, releaseTarget, NULL, NULL) != napi_ok) {
        CFRelease(data);
        return NULL;
    }
    return callback;
}

static napi_value initialize(napi_env env, napi_value exports) {
    napi_value function;
    if (napi_create_function(env, "rememberFocus", NAPI_AUTO_LENGTH, rememberFocus, NULL, &function) != napi_ok ||
        napi_set_named_property(env, exports, "rememberFocus", function) != napi_ok) return NULL;
    if (napi_create_function(env, "configure", NAPI_AUTO_LENGTH, configure, NULL, &function) != napi_ok ||
        napi_set_named_property(env, exports, "configure", function) != napi_ok) return NULL;
    return exports;
}
NAPI_MODULE(NODE_GYP_MODULE_NAME, initialize)
