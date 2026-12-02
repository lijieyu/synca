#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <atomic>
#include <thread>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cmath>
#include <algorithm>
// Ignore click-through capture guides when checking the underlying target.
static HWND windowAt(POINT point){
 for(HWND window=GetTopWindow(nullptr);window;window=GetWindow(window,GW_HWNDNEXT)){
  if(!IsWindowVisible(window)||!IsWindowEnabled(window)||(GetWindowLongPtrW(window,GWL_EXSTYLE)&WS_EX_TRANSPARENT))continue;
  RECT bounds{};if(GetWindowRect(window,&bounds)&&PtInRect(&bounds,point))return GetAncestor(window,GA_ROOT);
 }
 return nullptr;
}
static std::atomic<unsigned long> wheelCount{0};
static LRESULT CALLBACK mouseHook(int code,WPARAM message,LPARAM data){
 if(code>=0&&(message==WM_MOUSEWHEEL||message==WM_MOUSEHWHEEL)&&!(reinterpret_cast<MSLLHOOKSTRUCT*>(data)->flags&LLMHF_INJECTED))wheelCount.fetch_add(1);
 return CallNextHookEx(nullptr,code,message,data);
}
int main(int argc,char **argv){
 if(argc!=5)return 2;SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
 double values[4];for(int i=0;i<4;i++){values[i]=std::atof(argv[i+1]);if(!std::isfinite(values[i])||std::abs(values[i])>100000)return 2;}
 if(values[2]<16||values[3]<32||values[2]>20000||values[3]>20000)return 2;
 RECT region{static_cast<LONG>(values[0]),static_cast<LONG>(values[1]),static_cast<LONG>(values[0]+values[2]),static_cast<LONG>(values[1]+values[3])};
 POINT center{(region.left+region.right)/2,(region.top+region.bottom)/2};
 HWND target=windowAt(center);if(!target)return 3;
 HHOOK hook=SetWindowsHookExW(WH_MOUSE_LL,mouseHook,GetModuleHandleW(nullptr),0);if(!hook)return 4;
 DWORD threadId=GetCurrentThreadId();MSG msg{};PeekMessageW(&msg,nullptr,WM_USER,WM_USER,PM_NOREMOVE);
 std::thread commands([=]{char line[40];while(std::fgets(line,sizeof(line),stdin)){
  if(!std::strncmp(line,"resume",6)){SetForegroundWindow(target);}
  POINT cursor{};GetCursorPos(&cursor);
  bool valid=IsWindow(target)&&GetForegroundWindow()==target&&windowAt(center)==target&&windowAt(cursor)==target&&PtInRect(&region,cursor);
  bool ok=true;if(!std::strncmp(line,"scroll",6)){
   if(!valid)ok=false;else{INPUT input{};input.type=INPUT_MOUSE;input.mi.dwFlags=MOUSEEVENTF_WHEEL;input.mi.mouseData=static_cast<DWORD>(-WHEEL_DELTA);ok=SendInput(1,&input,sizeof(input))==1;}
  }
  std::printf("{\"ok\":%s,\"valid\":%s,\"allowed\":true,\"manual\":%lu}\n",ok?"true":"false",valid?"true":"false",wheelCount.load());std::fflush(stdout);
 }PostThreadMessageW(threadId,WM_QUIT,0,0);});
 while(GetMessageW(&msg,nullptr,0,0)>0){TranslateMessage(&msg);DispatchMessageW(&msg);}commands.join();UnhookWindowsHookEx(hook);return 0;
}
