# aioutdoor 版本归档

本仓库按项目阶段保存两份相互独立、可单独安装和运行的 ToonFlow 源码快照。
**并不是所有代码都变成了 3.1a。** 查看旧版请进入 `2.5b/`，查看当前版请进入 `3.1a/`。

| 目录 | 版本 | 来源 commit | 用途 |
| --- | --- | --- | --- |
| [`2.5b`](./2.5b/) | Phase 2.5b 冻结版 | `5bd4303` | Phase 3.1a 开发前的稳定源码，用于回看和对照。 |
| [`3.1a`](./3.1a/) | Phase 3.1a 当前版 | `4535774` | Character Voice Mapping 与 SiliconFlow Structured TTS Provider 准备版本。 |

## 如何查看和运行

在 GitHub 页面点击上表中的目录即可浏览对应版本。下载或克隆仓库后，请先进入所选版本目录，再安装依赖和启动：

```powershell
# 查看旧版 2.5b
cd 2.5b
yarn install --frozen-lockfile
yarn dev

# 查看当前版 3.1a
cd ..\3.1a
yarn install --frozen-lockfile
yarn dev
```

两个目录各自包含独立的 `package.json`、源码、文档与构建配置。运行其中一个版本不会把另一个版本自动升级或覆盖。

## 3.1a 凭据与产物边界

Phase 3.1a 只从进程环境变量读取 SiliconFlow 凭据：

```text
SILICONFLOW_API_KEY
```

仓库未包含 API Key、本地数据库、浏览器存储、项目生成视频、正式试听音频或 TTS 缓存。
