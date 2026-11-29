# Mac mini 最新本地安装验收

用户明确要求替换当前正在使用的 Synca，以直接验收截图。

- 安装位置：`/Applications/Synca.app`。
- 产品代码修订：`6b24a53`，版本继续显示 1.2.1 (109)；Resources/build-info.json 另记 localRevision。
- 重新构建共享UI；保留既有 MAS runtime、org.haerth.synca 标识、团队、sandbox 与 Synca Electron Production 用户目录。
- Apple Development 签名，`codesign --verify --deep --strict` 通过。
- 包内所有 capture 文件与当前源码逐一比对一致；安装后 app.asar SHA-256 与 staging 完全一致：`74adf2286d6b0cb803efd662121d0f7032f8bda79d89a1adb35d5358cd20cfd8`。
- 应用退出后已备份旧应用和完整本地profile：`~/Library/Application Support/Synca Local Backups/20261129-6b24a53/`，目录权限700。
- 重新启动后原账号保持登录，分类及原记录可见，计数与替换前一致。
- 实际安装应用通过菜单启动截图成功；选中窗口后工具栏显示 Rectangle / Arrow / Text / Mosaic / Undo / Save / Cancel / Done。点击取消返回原应用，保持运行供用户验收。
- 未触发TF、未修改线上用户数据。本次安装检查没有复制或保存用户真实屏幕内容。
