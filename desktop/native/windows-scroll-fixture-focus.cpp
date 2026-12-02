#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <cstdio>
int main(){SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);HWND w=FindWindowW(nullptr,L"Synca isolated scrolling fixture");if(!w)return 2;RECT r{};GetWindowRect(w,&r);POINT p{r.left+300,r.top+300};if(GetAncestor(WindowFromPoint(p),GA_ROOT)!=w)return 3;SetCursorPos(p.x,p.y);INPUT events[2]{};events[0].type=events[1].type=INPUT_MOUSE;events[0].mi.dwFlags=MOUSEEVENTF_LEFTDOWN;events[1].mi.dwFlags=MOUSEEVENTF_LEFTUP;SendInput(2,events,sizeof(INPUT));Sleep(200);std::printf("fixtureFocused=%d\n",GetForegroundWindow()==w);return GetForegroundWindow()==w?0:1;}
