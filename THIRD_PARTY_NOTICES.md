# 第三方声明

RPEN++ 的原创代码与素材版权归 Moyukanade，采用 MIT 许可。以下内容保留上游许可。

## RPENext 适配代码

来源：[kclg-YSJ/rpe-next](https://github.com/kclg-YSJ/rpe-next)，许可为 [PolyForm Noncommercial 1.0.0](LICENSES/PolyForm-Noncommercial-1.0.0.txt)。

相对于 `mod/rpen-plus/`：

| 文件 | 来源 |
| --- | --- |
| `curve-generator.mjs` | core/curve-notes.mjs |
| `quick-curve-compat.mjs` | ui/quick-curve.mjs |
| `sampling-grid.mjs` | core/sampling-grid.mjs |
| `grid-timeline.mjs` | 时间轴网格绘制 |
| `grid-noise.mjs` | NoiseAreaEditor.drawTimeline |
| `local-animation-curve.mjs` | 动画曲线实现 |

其他适配来源见各文件中的声明及 `main.mjs` 中的[参考提交](https://github.com/pashippercode/rpe-next/commit/43b558704166ad61f09c6af41062c5017b4b8d42)。

上游 Required Notice：

> Copyright 2026 cmdysj.
>
> Re:PhiEdit Next is reconstructed from the original Re:PhiEdit (RPE) project using AI (GPT).

`@rpen/` 模块由 RPENext 宿主提供，宿主代码适用其原许可。

## 图像素材

- `assets/jump.png`、`assets/play.png`：RPE 原生素材，保留上游许可。
- `cover.png` 及其他图像素材：Moyukanade 原创，MIT。

## 大厅依赖

- [nodemailer](https://github.com/nodemailer/nodemailer)：[MIT-0](LICENSES/nodemailer-MIT-0.txt)。
- [ws](https://github.com/websockets/ws)：[MIT](LICENSES/ws-MIT.txt)。

依赖版本见 `lobby-server/package-lock.json`。
