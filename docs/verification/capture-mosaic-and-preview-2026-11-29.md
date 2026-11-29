# 马赛克调整及 Preview 发布

## Preview

按用户要求部署最新Web，发布：`20261129T152352Z-8617ea7-web`。
部署脚本报告正式Web未改变，Preview HTML、资源及图标检查通过。
公网HTTPS读取与发布HTML一致；单图修复实际位于 `noteSearch-CjMcA5_C.css`，已比对线上与发布产物SHA-256，确认320px宽、450px高上限生效。入口 https://synca-preview.haerth.cn/ 。

## 马赛克

替代先前实心黑色遮挡：12逻辑像素左右的色块，保留截图底色，移除原图细节；图标改为棋盘格。预览和PNG导出共用取样与绘制，缓存已完成区域的小尺寸像素图，拖动中的临时区域随手势重算。无新增设置。

验证：11项Node测试；Mac/Windows配置浏览器测试验证像素变化、保留色调、色块、透明度、预览与导出逐像素一致；Mac Electron真实剪切板和保存PNG取样一致，取消/失败重试/目录记忆回归通过。
截图：`/Users/haer/Documents/ChatGPT/Synca/artifacts/2026-11-29-capture-mosaic/`。
桌面功能本地提交，尚未替换已安装应用；Windows原生VM本轮未运行。
