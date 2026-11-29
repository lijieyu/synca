# 精简截图标注验收

本轮范围：矩形之外增加箭头、文字、黑色实心遮挡；维持撤销。未增加已落字/已绘制标注的移动、修改、逐个删除。

## 行为

- 箭头从按下位置指向松开位置，水平/垂直及反方向均保留方向；沿用颜色、线宽。
- 遮挡固定黑色不透明，实际覆盖最终PNG中的像素；不显示额外参数。
- 文字点击输入，18/24/32字号，Enter落字、Shift+Enter换行、Escape取消当前输入。复制/保存会先提交当前文字。
- 输入法组合期间，Enter、Escape等交给输入法，不能误触结束截图。文字模式双击不触发整张复制。
- 中文标点换行与浏览器输入一致，白色文字编辑底色深；选颜色/字号后可继续输入。
- 超出选区的文字保留输入并提示缩短/缩小，不能静默裁剪导出。
- 箭头、文字、遮挡与原矩形统一使用同一绘制路径输出预览、复制和保存。

## 已验证

- `node --test desktop/capture-annotations.test.cjs desktop/capture.test.cjs desktop/capture-preferences.test.cjs`：12项通过。
- `node desktop/capture-annotations.browser.mjs`：macOS与Windows配置通过；覆盖箭头、黑色遮挡实际导出像素、撤销、中文/多行/字号、模拟IME事件、颜色与焦点、输入溢出、中文标点换行。
- `node desktop/capture-ux.browser.mjs`：原选区、微拖动、取消恢复、Retina、双击、全屏及窄选区布局等回归通过。
- `desktop/capture.smoke.mjs`：Mac Electron真实PNG剪切板写入/读取、保存PNG、模拟失败重试通过；新增箭头/中文文字/遮挡，剪切板及保存文件内遮挡区域的像素均为不透明黑色。原剪切板在测试结束恢复。
- 独立复查通过。Windows本轮未执行原生VM回归；真实中文候选窗需用户真机验收，模拟组合事件不替代真实输入法验收。

## 验收入口

启动截图，选区后工具栏依次为矩形、箭头、文字、遮挡、撤销、保存、取消、完成。
验收：画箭头→加中文→框选敏感内容遮挡→复制到聊天窗口；切字号/颜色后继续输入；回车落字、双击确认、保存重开检查结果。

证据：`/Users/haer/Documents/ChatGPT/Synca/artifacts/2026-11-29-capture-annotations/`。
本轮为本地提交；未替换已安装应用，未触发TF，也未部署Preview。

PC/iOS滚动长截图已在版本需求记录为后续独立研究项，本轮未实现。
