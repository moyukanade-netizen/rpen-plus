# Windows 浮窗启动补丁源码

仅支持官方 RePhiEdit Next 0.14.1。补丁让 Windows 原生分层窗口在编辑器初始化时展示动画，主界面准备后交接。它是独立主进程补丁，不是 `.rpenmod`。

## 本地构建

需要 Windows x64、.NET Framework 4.x 编译器和 Node.js 18+。在本目录执行：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tests/build-native.ps1
node tests/build-payload.mjs "用户自行取得的官方0.14.1/resources/app目录"
node tests/runtime.test.mjs
```

将命令中的路径替换为官方 0.14.1 原版程序的 `resources/app` 目录。构建后生成原生助手与 `payload/patch.json`。

## 安装与恢复

1. 保存工作并完全退出编辑器。
2. 运行 `Install.bat`，提供含 `RePhiEdit-Next.exe` 的程序目录。
3. 保存安装器输出的精确备份目录，再正常运行原程序。
4. 恢复时运行 `Restore.bat`，提供同一程序目录和安装时输出的备份目录。

安装器仅修改宿主 `desktop/main.cjs` 与 `src/ui/app.mjs`，备份位于程序目录旁 `.rpen-startup-floating-backups`。进程仍运行、身份/哈希不符、恢复备份不匹配时拒绝覆盖。安装和恢复均采用写前复查、原子替换及失败回滚。已安装其他启动补丁时须先用原补丁恢复。


