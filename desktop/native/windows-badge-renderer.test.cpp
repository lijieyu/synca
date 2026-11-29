#include "windows-badge-renderer.h"
#include <cstdio>
#include <cstdlib>
#include <filesystem>

static void check(bool condition, const char* message) {
    if (!condition) { std::fprintf(stderr, "FAIL: %s\n", message); std::exit(1); }
}
int wmain(int argc, wchar_t** argv) {
    Gdiplus::GdiplusStartupInput input;
    ULONG_PTR token = 0;
    check(Gdiplus::GdiplusStartup(&token, &input, nullptr) == Gdiplus::Ok, "GDI+ startup");
    const UINT dpis[] = {96,120,144,168,192,240,288};
    const UINT sizes[] = {16,20,24,28,32,40,48};
    const CLSID png = {0x557cf406,0x1a04,0x11d3,{0x9a,0x73,0x00,0x00,0xf8,0x1e,0xf3,0x2e}};
    for (size_t i = 0; i < 7; ++i) for (UINT count : {0u,1u,8u,16u,99u,100u}) {
        auto image = synca_badge::render(count, dpis[i]);
        check(image && image->GetWidth() == sizes[i] && image->GetHeight() == sizes[i], "native pixels follow requested DPI");
        unsigned opaque = 0, white = 0, plus = 0;
        for (UINT y = 0; y < sizes[i]; ++y) for (UINT x = 0; x < sizes[i]; ++x) {
            Gdiplus::Color pixel;
            check(image->GetPixel(x,y,&pixel) == Gdiplus::Ok, "read rendered pixel");
            if (pixel.GetAlpha() > 240) ++opaque;
            if (pixel.GetAlpha() > 240 && pixel.GetR() > 230 && pixel.GetG() > 230 && pixel.GetB() > 230) {
                ++white;
                if (x >= sizes[i]*3/4) ++plus;
            }
        }
        if (count) { check(opaque > sizes[i]*sizes[i]/2, "visible badge background"); check(white >= sizes[i]/4, "readable white numeral pixels"); }
        else check(opaque == 0 && white == 0, "zero count clears every pixel");
        if (count == 100) check(plus > 0, "99+ retains a solid readable plus at every DPI");
        if (argc == 2) {
            const auto file = std::filesystem::path(argv[1]) / (std::to_wstring(count) + L"-" + std::to_wstring(dpis[i]) + L".png");
            check(image->Save(file.c_str(), &png, nullptr) == Gdiplus::Ok, "save rendered evidence");
        }
    }
    Gdiplus::GdiplusShutdown(token);
    std::puts("PASS: 42 native badge renders at 100/125/150/175/200/250/300 percent DPI");
}
