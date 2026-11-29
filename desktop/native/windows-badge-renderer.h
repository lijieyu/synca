#pragma once
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <objidl.h>
#include <gdiplus.h>
#include <algorithm>
#include <memory>
#include <string>

namespace synca_badge {
inline int pixelSize(UINT dpi) {
    return MulDiv(16, static_cast<int>(std::clamp(dpi, 96u, 480u)), 96);
}
inline std::unique_ptr<Gdiplus::Bitmap> render(UINT count, UINT dpi) {
    using namespace Gdiplus;
    const int size = pixelSize(dpi);
    auto bitmap = std::make_unique<Bitmap>(size, size, PixelFormat32bppPARGB);
    if (bitmap->GetLastStatus() != Ok) return nullptr;
    Graphics graphics(bitmap.get());
    graphics.Clear(Color(0, 0, 0, 0));
    if (count == 0) return bitmap;
    graphics.SetSmoothingMode(SmoothingModeAntiAlias);
    graphics.SetTextRenderingHint(TextRenderingHintAntiAliasGridFit);
    const REAL scale = static_cast<REAL>(size) / 16.0f;
    SolidBrush background(Color(255, 204, 39, 66)), foreground(Color(255, 255, 255, 255));
    graphics.FillEllipse(&background, 0.0f, 0.0f, static_cast<REAL>(size), static_cast<REAL>(size));
    const std::wstring text = count > 99 ? L"99" : std::to_wstring(count);
    Font font(L"Segoe UI", (count > 99 ? 8.0f : count > 9 ? 10.0f : 11.0f) * scale, FontStyleBold, UnitPixel);
    StringFormat format(StringFormat::GenericTypographic());
    format.SetAlignment(StringAlignmentCenter);
    format.SetLineAlignment(StringAlignmentCenter);
    format.SetFormatFlags(StringFormatFlagsNoWrap);
    const RectF bounds(0.0f, -0.25f * scale, static_cast<REAL>(size) - (count > 99 ? 4.0f * scale : 0.0f), static_cast<REAL>(size));
    if (graphics.DrawString(text.c_str(), -1, &font, bounds, &format, &foreground) != Ok) return nullptr;
    if (count > 99) {
        // A font-sized plus becomes a faint subpixel stroke at 100% DPI.
        // Align its two strokes to physical pixels so 99+ remains readable.
        const int stroke = std::max(1, MulDiv(size, 1, 16));
        const int x = size - 3 * stroke, y = size / 2;
        graphics.SetSmoothingMode(SmoothingModeNone);
        graphics.FillRectangle(&foreground, x - stroke, y, 3 * stroke, stroke);
        graphics.FillRectangle(&foreground, x, y - stroke, stroke, 3 * stroke);
    }
    return bitmap;
}
}
