#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <dwmapi.h>
#include <cstdio>
#include <cstdlib>
#include <cstring>

// Visible rectangles in native front-to-back order; no window titles or content.
static BOOL CALLBACK collect(HWND window, LPARAM context) {
    if (window == GetShellWindow() || !IsWindowVisible(window) || IsIconic(window)) return TRUE;
    DWORD cloaked = 0;
    if (SUCCEEDED(DwmGetWindowAttribute(window, DWMWA_CLOAKED, &cloaked, sizeof(cloaked))) && cloaked) return TRUE;
    RECT bounds{};
    if (FAILED(DwmGetWindowAttribute(window, DWMWA_EXTENDED_FRAME_BOUNDS, &bounds, sizeof(bounds)))) return TRUE;
    const LONG width = bounds.right - bounds.left, height = bounds.bottom - bounds.top;
    if (width <= 20 || height <= 20) return TRUE;
    auto& first = *reinterpret_cast<bool*>(context);
    std::printf("%s{\"x\":%ld,\"y\":%ld,\"width\":%ld,\"height\":%ld}", first ? "" : ",", bounds.left, bounds.top, width, height);
    first = false;
    return TRUE;
}

int main(int argc, char** argv) {
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    HWND front = GetForegroundWindow();
    DWORD pid = 0;
    if (front) GetWindowThreadProcessId(front, &pid);
    if (argc == 5 && std::strcmp(argv[1], "--return-focus") == 0) {
        // Never steal focus from another app or unminimize a window.
        if (!pid || pid != std::strtoul(argv[2], nullptr, 10)) return 0;
        HWND target = reinterpret_cast<HWND>(std::strtoull(argv[3], nullptr, 10));
        DWORD owner = 0;
        if (target && GetWindowThreadProcessId(target, &owner) && owner != pid &&
            owner == std::strtoul(argv[4], nullptr, 10) && IsWindowVisible(target) &&
            !IsIconic(target) && GetForegroundWindow() == front) SetForegroundWindow(target);
        return 0;
    }
    const bool capture = argc == 2 && std::strcmp(argv[1], "--capture") == 0;
    if (capture) std::printf("{\"handle\":\"%llu\",\"pid\":%lu,\"windows\":",
                             reinterpret_cast<unsigned long long>(front), pid);
    bool first = true;
    std::fputs("[", stdout);
    if (!EnumWindows(collect, reinterpret_cast<LPARAM>(&first))) return 1;
    std::puts(capture ? "]}" : "]");
    return std::ferror(stdout) ? 1 : 0;
}
