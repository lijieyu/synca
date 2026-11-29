#include "windows-badge-renderer.h"
#include <shobjidl.h>
#include <node_api.h>
#include <cstring>
#include <vector>

// Resolve the stable N-API from the current Electron process. This avoids a
// node.exe import-library dependency when the packaged executable is renamed.
template<typename T> static T napiSymbol(const char* name) {
    const FARPROC address = GetProcAddress(GetModuleHandleW(nullptr), name);
    T function = nullptr;
    static_assert(sizeof(function) == sizeof(address));
    std::memcpy(&function, &address, sizeof(function));
    return function;
}
#define API_FUNCTION(name) decltype(&napi_##name) name = napiSymbol<decltype(&napi_##name)>("napi_" #name)
struct Napi {
    API_FUNCTION(get_cb_info); API_FUNCTION(is_buffer); API_FUNCTION(get_buffer_info);
    API_FUNCTION(get_value_double); API_FUNCTION(get_value_string_utf16);
    API_FUNCTION(throw_type_error); API_FUNCTION(throw_error); API_FUNCTION(get_boolean);
    API_FUNCTION(create_function); API_FUNCTION(set_named_property); API_FUNCTION(create_uint32);
    bool valid() const { return get_cb_info && is_buffer && get_buffer_info && get_value_double &&
        get_value_string_utf16 && throw_type_error && throw_error && get_boolean &&
        create_function && set_named_property && create_uint32; }
};
static Napi api;

struct GraphicsRuntime {
    ULONG_PTR token = 0;
    GraphicsRuntime() { Gdiplus::GdiplusStartupInput input; if (Gdiplus::GdiplusStartup(&token, &input, nullptr) != Gdiplus::Ok) token = 0; }
    ~GraphicsRuntime() { if (token) Gdiplus::GdiplusShutdown(token); }
};

static napi_value setBadge(napi_env env, napi_callback_info info) {
    size_t argc = 3, bytesLength = 0, textLength = 0;
    napi_value args[3], result;
    void* bytes = nullptr;
    bool isBuffer = false;
    double count = 0;
    HWND window = nullptr;
    if (api.get_cb_info(env, info, &argc, args, nullptr, nullptr) != napi_ok || argc != 3 ||
        api.is_buffer(env, args[0], &isBuffer) != napi_ok || !isBuffer ||
        api.get_buffer_info(env, args[0], &bytes, &bytesLength) != napi_ok || bytesLength != sizeof(window) ||
        api.get_value_double(env, args[1], &count) != napi_ok || !(count >= 0 && count <= 9007199254740991.0) ||
        api.get_value_string_utf16(env, args[2], nullptr, 0, &textLength) != napi_ok || textLength > 256) {
        api.throw_type_error(env, nullptr, "Expected a native window handle, nonnegative count and short description");
        return nullptr;
    }
    std::memcpy(&window, bytes, sizeof(window));
    DWORD owner = 0;
    const DWORD thread = GetWindowThreadProcessId(window, &owner);
    if (!IsWindow(window) || owner != GetCurrentProcessId() || thread != GetCurrentThreadId()) {
        api.throw_type_error(env, nullptr, "Badge window must belong to the current UI thread"); return nullptr;
    }
    std::vector<char16_t> description(textLength + 1);
    if (api.get_value_string_utf16(env, args[2], description.data(), description.size(), &textLength) != napi_ok) return nullptr;
    static GraphicsRuntime graphics;
    HICON icon = nullptr;
    bool success = graphics.token != 0;
    if (success && count > 0) {
        auto bitmap = synca_badge::render(static_cast<UINT>(std::min(count, 100.0)), GetDpiForWindow(window));
        success = bitmap && bitmap->GetHICON(&icon) == Gdiplus::Ok;
    }
    // Electron's main thread already owns COM; tolerate an existing apartment.
    const HRESULT initialized = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    ITaskbarList3* taskbar = nullptr;
    if (success) success = SUCCEEDED(CoCreateInstance(CLSID_TaskbarList, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&taskbar)));
    if (success) success = SUCCEEDED(taskbar->HrInit()) && SUCCEEDED(taskbar->SetOverlayIcon(window, icon, reinterpret_cast<const wchar_t*>(description.data())));
    if (taskbar) taskbar->Release();
    if (icon) DestroyIcon(icon);
    if (SUCCEEDED(initialized)) CoUninitialize();
    api.get_boolean(env, success, &result);
    return result;
}
NAPI_MODULE_INIT() {
    if (!api.valid()) return nullptr;
    napi_value function, message;
    if (api.create_function(env, "setBadge", NAPI_AUTO_LENGTH, setBadge, nullptr, &function) != napi_ok ||
        api.set_named_property(env, exports, "setBadge", function) != napi_ok ||
        api.create_uint32(env, RegisterWindowMessageW(L"TaskbarButtonCreated"), &message) != napi_ok ||
        api.set_named_property(env, exports, "taskbarMessage", message) != napi_ok) return nullptr;
    return exports;
}
