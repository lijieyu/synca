#pragma once
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <objidl.h>
#include <gdiplus.h>
#include <algorithm>
#include <cmath>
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
    graphics.SetPixelOffsetMode(PixelOffsetModeHalf);
    const REAL scale = static_cast<REAL>(size) / 16.0f;
    SolidBrush background(Color(255, 204, 39, 66)), foreground(Color(255, 255, 255, 255));
    graphics.FillEllipse(&background, 0.0f, 0.0f, static_cast<REAL>(size), static_cast<REAL>(size));
    const std::wstring text = count > 99 ? L"99" : std::to_wstring(count);
    FontFamily family(L"Segoe UI");
    const REAL fontSize = (count > 99 ? 8.0f : count > 9 ? 10.0f : 11.0f) * scale;
    StringFormat format(StringFormat::GenericTypographic());
    format.SetFormatFlags(StringFormatFlagsNoWrap);
    GraphicsPath ink(FillModeWinding);
    if (ink.AddString(text.c_str(), -1, &family, FontStyleBold, fontSize, PointF(0.0f, 0.0f), &format) != Ok) return nullptr;
    RectF bounds;
    if (ink.GetBounds(&bounds) != Ok) return nullptr;
    RectF plus;
    const int stroke = std::max(1, MulDiv(size, 1, 16));
    if (count > 99) {
        // Keep the plus readable at small sizes and include it in the same
        // visible-ink bounds as the digits, instead of positioning it alone.
        const REAL unit = static_cast<REAL>(stroke);
        plus = RectF(bounds.GetRight() + unit, bounds.Y + (bounds.Height - 3.0f * unit) / 2.0f, 3.0f * unit, 3.0f * unit);
        const REAL left = std::min(bounds.X, plus.X), top = std::min(bounds.Y, plus.Y);
        bounds = RectF(left, top, std::max(bounds.GetRight(), plus.GetRight()) - left,
                       std::max(bounds.GetBottom(), plus.GetBottom()) - top);
    }
    // The font's line box includes unused ascender/descender space. Center
    // actual glyph outlines (and the complete 99+ group) on the badge instead.
    Matrix center;
    // Segoe UI's single 1 carries more stroke weight on its right. A half-DIP
    // optical correction balances it without changing any other numeral.
    const REAL singleOneOpticalShift = count == 1 ? 0.5f * scale : 0.0f;
    const REAL dx = (static_cast<REAL>(size) - bounds.Width) / 2.0f - bounds.X - singleOneOpticalShift;
    const REAL dy = (static_cast<REAL>(size) - bounds.Height) / 2.0f - bounds.Y;
    center.Translate(dx, dy);
    if (ink.Transform(&center) != Ok || graphics.FillPath(&foreground, &ink) != Ok) return nullptr;
    if (count > 99) {
        // Snap the symbol's strokes after group centering; a one-pixel plus
        // otherwise becomes translucent when rasterized between pixels.
        const int x = static_cast<int>(std::lround(plus.X + dx));
        const int y = static_cast<int>(std::lround(plus.Y + dy));
        graphics.SetSmoothingMode(SmoothingModeNone);
        graphics.FillRectangle(&foreground, x, y + stroke, 3 * stroke, stroke);
        graphics.FillRectangle(&foreground, x + stroke, y, stroke, 3 * stroke);
    }
    return bitmap;
}
}
