# RPEN++

RPENext 编辑增强模组，作者 Moyukanade。

提供快捷曲线音符、速度拟合拆线、Hold 倒置、音频补白与裁切、自由镜头、经典皮肤工具排序等功能，并附联机大厅服务和 Windows 浮窗启动补丁。

[官网与下载](https://rpenplus.concertor.uk/)

## 使用

下载 `.rpenmod`，在 RPENext 模组管理器中导入并启用。通过“RPEN++ → 功能与快捷键”按需开启功能。

## 源码目录

- `mod/rpen-plus/`：模组源码和素材。
- `lobby-server/`：联机大厅服务。
- `startup-floating/`：Windows 浮窗启动补丁。
- `scripts/`：打包脚本。
- `tests/`：测试。

## 构建模组

需要 Python 3.9+：

```sh
python scripts/package-mod.py
```

安装包生成在 `dist/`。

运行测试需要 Node.js：

```sh
node --test tests/*.test.mjs
```

大厅的安装与配置见 [大厅说明](lobby-server/README.md)，启动补丁见 [启动补丁说明](startup-floating/README.md)。

## 许可

原创代码和素材采用 [MIT](LICENSE)。RPE 原生 Jump、Play 素材及宿主适配代码保留原许可，详见[第三方声明](THIRD_PARTY_NOTICES.md)。
