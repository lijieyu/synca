# Mac 关于页实际构建号 — 2026-11-30

本机已安装 `/Applications/Synca.app` 的只读核对结果：顶层 `Contents/Info.plist` 是 `1.2.1 / 116`，`Contents/Resources/build-info.json` 是 `1.2.1 / 89`。这直接证实已安装包的两份信息不同；未读取用户 MacBook 的包，不将本机证据描述成那台设备的验证。

旧路径：`release-version.mjs` 从 Xcode 工程取得 89 → MAS 准备包写入 JSON → `archive-stage.sh` 根据归档时 plist 再写 JSON → 分发可能重编号顶层 plist → `readBuildInfo` 只读旧 JSON → main 的 additionalArguments → preload → Web 关于页，因此仍显示 89。Web 没有写死 89，改工程常数不能解决后续重编号。

[Apple 的分发文档](https://developer.apple.com/documentation/xcode/preparing-your-app-for-distribution)说明上传归档时可以更新 build；[Xcode Cloud 文档](https://developer.apple.com/documentation/xcode/setting-the-next-build-number-for-xcode-cloud-builds/)说明 Cloud 会分配递增的构建号。[Electron app.getVersion 文档](https://www.electronjs.org/docs/latest/api/app#appgetversion)说明优先返回 package.json 的版本，不能拿它代替最终 CFBundleVersion。本次未读取 Cloud 分发日志，无法确定历史包具体哪一步重编号；确认的是打包快照与最终安装包不一致，以及运行时优先级错误。

修复：macOS 运行时优先读取当前 Resources 相邻的顶层 Info.plist，仅接受 Synca 的正式/预览 bundle ID 及有效版本号；系统 plutil 一次只读转换，兼容 XML 和二进制。调用不经过 shell，限制 1 秒和 1 MiB 输出。其他平台以及读取失败时仍使用 JSON；缺失或无效时返回原有版本并省略 build。没有修改签名后的包，不改 CURRENT_PROJECT_VERSION，不依赖 CI_BUILD_NUMBER 推测实际版本。

验证：

- 先加入真实文件回归：归档脚本写入 89 后，仅将顶层 plist 改为 116。旧实现明确失败（实际 89、预期 116），修复后 XML/二进制两种格式通过。
- 回归覆盖真实 preload 传递 `1.2.1 (116)`、Windows 保持 JSON 来源、无效/缺失 plist 回退、排除开发 Electron bundle，以及最终主版本变化。
- 修复后的读取函数对本机已安装包返回 `1.2.1 / 116`；原 JSON 仍为 89，读取没有改动包。
- 在 `desktop` 工作目录运行既有 MAS 准备测试入口（含新版本回归），20 项全部通过；两份相关 shell 脚本语法检查和本改动 diff 检查通过。
- 将该回归加入既有 Xcode Cloud 准备阶段测试入口。未构建或发布新 TF、未替换用户 App；实际 MAS 签名沙盒启动及 MacBook 关于页仍需新 TF 验收。
