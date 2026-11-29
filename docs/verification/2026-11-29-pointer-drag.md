# 便笺持续拖动状态修复 — 2026-11-29

## 问题与处理

原实现使用浏览器原生 HTML 图片拖放，CSS `:active` 只覆盖按下瞬间，之后系统拖放会接管光标；编辑器文字 caret 仍为深色，原生拖动时可能混入文字插入提示。原生 dropcursor 隐藏规则没有覆盖文字 caret 和 gapcursor。

便笺内部鼠标/笔拖图改为 pointer 事件处理，沿用原有分排与移动事务：5px 起拖阈值、独立半透明拖影和落点线、编辑区边缘自动滚动、全程 grabbing 和透明 caret。松手、Escape、pointercancel、失焦、远端更新或源图片被删除均走统一清理。普通点击继续预览，拖放后的合成点击被抑制。外部文件拖入和键盘 Alt+方向键移动路径保留。触摸按下不阻止页面滚动。

## 实际验证

使用隔离验收页，按下首张图片后分多次移动并保持左键按住：

- 悬停图片 computed cursor = pointer。
- 中途停在其他图片上，连续检查 cursor = grabbing；文字 caret = rgba(0,0,0,0)，只有一个自有拖影和可见落点线。
- 拖到行尾再松手：顺序由1…6变为2…6、1；无查看器误弹；恢复pointer，body拖动标记清除，拖影数量0。
- 普通点击能打开查看器；关闭后撤销恢复1…6。
- 持续拖动时按Escape，再松手：顺序不变，光标标记与拖影清除。
- 从工具栏拖动手柄拖到行下空白：变为5+1排；撤销恢复。
- 拖出编辑区到侧栏松手：不移动、不导航，拖动态清除。
- 拖动中截图：`/Users/haer/Documents/ChatGPT/Synca/验收/1.2.1-2026-11-29-pointer-drag/01-drag-in-progress.jpg`。页面截图不包含系统鼠标外观，光标状态由持续按住时的实际DOM计算样式核验。

`npm --prefix web run test:node` 121项通过；Web与Electron共享界面构建通过，只有既有包体积提醒。本轮未发布安装包或TF。

Preview已部署：https://synca-preview.haerth.cn/
发布目录：`/opt/synca-preview/web-releases/20261129T090425Z-f3034bf-web`。受门禁保护的HTML、资源与图标检查通过；正式Web链接及首页哈希保持不变，后端未部署。代码提交：`f3034bf`。
