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

static napi_value initialize(napi_env env, napi_value exports) {
    napi_value function;
    if (napi_create_function(env, "configure", NAPI_AUTO_LENGTH, configure, NULL, &function) != napi_ok ||
        napi_set_named_property(env, exports, "configure", function) != napi_ok) return NULL;
    return exports;
}
NAPI_MODULE(NODE_GYP_MODULE_NAME, initialize)
