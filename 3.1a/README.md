# AI Short Drama Globalization Studio

> **版本说明：这里是 Phase 3.1a 当前快照。**
>
> 来源 commit：`4535774`。本版本在 Phase 2.5b 基础上加入 Character Voice Mapping、SiliconFlow Structured TTS Provider、English Voice Catalog、短试听与 Phase 3B readiness 校验。旧版请查看 [`../2.5b`](../2.5b/)，版本总览和运行方法请查看 [`../README.md`](../README.md)。

当前状态：SiliconFlow 鉴权及 8/8 候选试听已验证，试听统一为 48 kHz、mono、PCM WAV；林寒暂选 Alex、苏瑶暂选 Bella、护卫首领暂选 Charles、group fallback 暂选 David，均为可后续修改的人工测试映射。Structured TTS 路径未调用 WhisperX、ASR 或 Demucs。

本版本尚未生成全部 18 条 TTS，也未进行整集混音、MP4 音轨替换或自动永久选角。

个人使用的 AI 短剧生产与海外本地化项目。

项目以 ToonFlow 作为短剧主应用，以独立的 VideoLingo FastAPI 服务作为本地化 Worker。目前已完成结构化台词提取、英文翻译、媒体时间线恢复、英文字幕生成和字幕成片验证。

> 此快照对应 Phase 3.1a。项目按个人本地环境设计，不提供 SaaS、账户、支付或云 Worker。

## 当前成果

| 阶段 | 状态 | 结果 |
|---|---|---|
| Phase 1：VideoLingo API 集成 | 已完成 | 外部 MP4 可完成 ASR、翻译、字幕和成片；取消任务已验收 |
| Phase 2：Structured Dialogue | 已完成 | ToonFlow 自产短剧可直接提取角色台词并翻译，不经过 WhisperX |
| Phase 2.5：媒体时间线 | 已完成 | 可生成 Shot 媒体边界、English SRT 和英文字幕成片 |
| Phase 3：Character Voice Mapping | 已完成 | 使用 `characterId` 作为稳定键，支持 manual/suggested、fallback 与 readiness 校验 |
| Phase 3.1a：SiliconFlow Provider | 已完成生产准备验证 | Structured TTS、Catalog、8/8 短试听、48 kHz mono PCM 标准化与 ffprobe 验证 |
| 整集多角色 TTS | 未开始 | 当前仅完成人工选角准备，未生成全部台词或进行混音 |

已验收的真实项目：

- Project ID：`1784962505637`
- Episode ID：`2`
- Shots：24
- Dialogues：18
- 已解析角色 speaker：17
- 未绑定群体 speaker：1
- 媒体覆盖：24/24
- Structured Pipeline 调用 WhisperX：否
- Structured Pipeline 调用 ASR：否

Phase 2.5 实验成片结果：

- 1080 × 1920
- H.264
- AAC 48 kHz
- 时长 123.3321 秒
- 英文字幕 18 条
- 原音频保留

大型验收视频、运行数据库、API 密钥和本地迁移包不存放在 GitHub。

## 核心数据流

```mermaid
flowchart TD
    A["故事 / 小说"] --> B["ToonFlow Structured Script"]
    B --> C["Project / Episode / Shot / Character / Dialogue"]
    C --> D["StructuredScriptAdapter"]
    D --> E["dialogue.json"]
    E --> F["DeepSeek Translation"]
    F --> G["dialogue.en.json"]
    G --> H["Media Timeline"]
    H --> I["dialogue.en.timed.json"]
    I --> J["English SRT"]
    J --> K["FFmpeg"]
    K --> L["output.en-sub.mp4"]
```

本地化系统有两个 Dialogue Source：

```text
外部 MP4
  → WhisperX
  → Dialogues

ToonFlow 自产视频
  → Structured Script
  → Dialogues

Dialogues
  → Translation
  → Subtitle
  → 后续 Character Voice Mapping / TTS
  → Render
```

WhisperX 保留给外部视频。ToonFlow 自产短剧优先使用数据库和 Structured Script，不重新识别已经存在的台词。

## 系统结构

```text
ToonFlow / Electron
├─ Express API
├─ SQLite / Knex
├─ ScriptAgent / ProductionAgent
├─ Structured Dialogue
├─ Media Timeline
└─ LocalizationService
       │ HTTP
       ▼
VideoLingo FastAPI
├─ Job Queue
├─ WhisperX / ASR（外部视频）
├─ Translation
├─ Subtitle
├─ TTS（后续）
└─ FFmpeg Render
```

职责边界：

- ToonFlow：项目、剧本、角色、镜头、媒体和工作流入口。
- FastAPI：本地化任务状态、VideoLingo 调用和 Python 处理链。
- FFmpeg/ffprobe：媒体探测、字幕烧录和输出验证。
- WhisperX：仅作为外部视频的 Dialogue Provider。

## 代码目录

```text
toonflow/
├─ src/
│  ├─ routes/localization/
│  └─ services/localization/
│     ├─ dialogue/
│     │  ├─ StructuredScriptAdapter.ts
│     │  ├─ StructuredDialogueTranslationService.ts
│     │  └─ StructuredDialogueSrtService.ts
│     └─ media/
│        ├─ ToonFlowMediaRepository.ts
│        ├─ SelectedVideoResolver.ts
│        ├─ MediaProbeService.ts
│        ├─ RenderManifestBuilder.ts
│        ├─ DialogueTimelineMapper.ts
│        ├─ MediaDerivedSrtService.ts
│        └─ SubtitleVideoRenderer.ts
├─ scripts/
│  ├─ exportStructuredDialogues.ts
│  ├─ buildMediaTimeline.ts
│  └─ recoverWebavTimeline.ts
├─ data/
├─ docs/
└─ package.json
```

VideoLingo FastAPI 是同一台电脑上的独立服务，不在本仓库内：

```text
services/localization_api/
├─ main.py
├─ models/
├─ routes/
├─ services/
├─ requirements.txt
└─ start_api.bat
```

## 本地环境

当前主要环境：

- Windows
- Node.js
- TypeScript
- Electron
- SQLite
- Python
- FastAPI
- FFmpeg / ffprobe

安装 Node.js 依赖：

```powershell
npm install
```

开发运行：

```powershell
npm run dev
```

Electron 开发运行：

```powershell
npm run dev:gui
```

生产构建：

```powershell
npm run build
```

启动本地化服务：

```powershell
..\services\localization_api\start_api.bat
```

默认服务地址：

```text
http://127.0.0.1:10589
```

## Structured Dialogue 使用

导出一集结构化台词：

```powershell
npm run dialogue:export -- `
  --project 1784962505637 `
  --episode 2 `
  --output ..\dialogue.json
```

导出并翻译为英文：

```powershell
npm run dialogue:export -- `
  --project 1784962505637 `
  --episode 2 `
  --output ..\dialogue.json `
  --translate `
  --target-language en-US
```

主要输出：

```text
dialogue.json
dialogue.en.json
dialogue.en.srt
dialogue.en.srt.metadata.json
```

结构化 Dialogue 的精确时间字段在没有可靠对齐时必须保持：

```json
{
  "startTime": null,
  "endTime": null,
  "duration": null
}
```

禁止为了生成 JSON 而编造台词时间。

## 媒体时间线使用

从 ToonFlow 已保存的选中视频建立媒体时间线：

```powershell
npm run media:timeline -- `
  --project 1784962505637 `
  --episode 2 `
  --dialogue ..\dialogue.en.json `
  --output-dir .. `
  --final-video "D:\path\to\final.mp4" `
  --render
```

主要输出：

```text
render-manifest.json
dialogue.en.timed.json
dialogue.en.media-derived.srt
dialogue.en.media-derived.srt.metadata.json
output.en-sub.mp4
```

时间字段含义：

- `mediaShotStart/mediaShotEnd`：Shot 的媒体边界。
- `startTime/endTime`：台词精确边界，当前没有可靠数据时保持 `null`。
- `mediaExact=false`：不得把 Shot 边界冒充为精确台词时间。

## 媒体选择规则

ToonFlow 的权威选片字段是：

```text
o_videoTrack.videoId
```

处理原则：

- `videoId` 指向的媒体存在时才能作为选中媒体。
- 字段冲突必须输出 warning。
- `videoId=null` 时不得选择第一个候选视频猜测。
- 媒体不存在或 ffprobe 失败必须明确报错。

旧 WebAV 项目的时间线恢复使用独立 provider：

```text
toonflow-webav-opfs-recovered
```

它依据 OPFS、LevelDB、媒体 SHA-256 和最终 MP4 内容验证，不会伪装成数据库已经保存了 `videoId`。

## 验证

运行类型检查：

```powershell
npm run lint
```

运行测试：

```powershell
npm test
```

当前稳定版本：

- TypeScript 检查通过
- 19 项测试通过
- 生产构建通过

测试覆盖：

- Structured Dialogue 提取
- 角色解析与群体 speaker warning
- Structured Pipeline 不调用 WhisperX/ASR
- SelectedVideoResolver 字段冲突
- 不猜测候选视频
- 媒体缺失与 ffprobe 失败
- Shot 排序与 Manifest 总时长
- 多台词字幕分配
- 时间重叠检测
- 主 Dialogue 精确时间保持 `null`
- `mediaExact=false`

## 稳定节点

```text
phase1-stable
phase2-structured-dialogue-stable
phase2.5-webav-timeline-recovery-stable
phase2-media-timeline-stable
```

当前 GitHub `main`：

```text
9f0d93a feat: recover WebAV shot timeline and render English subtitles
```

## 当前限制

- 当前 Shot 媒体边界不是精确台词开口时间。
- 旧 WebAV 没有持久化 trim、变速、转场和空白间隔。
- 多角色 TTS 尚未完成。
- Character Voice Mapping 尚未进入稳定版本。
- 本项目按单机个人工作流维护，不考虑 Redis、云 Worker、SaaS、支付和用户系统。

## 下一阶段

下一阶段只推进最小 Character Voice Mapping：

```text
characterId
  → targetLanguage
  → voiceProvider
  → voiceId
  → preview
```

建议顺序：

1. 定义 Character Voice Mapping 数据合同。
2. 提供声音列表和单句试听。
3. 固定 Character → English Voice。
4. 生成独立 TTS 片段。
5. 处理 TTS 时长与 Shot 边界差异。
6. 最后再进行多角色合成和背景声保留。

暂不实现：

- 多语言批量
- LocalizationAgent
- Redis
- 云任务系统
- SaaS
- 支付
- 用户系统
- 复杂海外工作台

## 上游项目

本项目基于开源 ToonFlow，并增加个人使用的 VideoLingo 集成、Structured Dialogue 和媒体时间线能力。

- ToonFlow 上游：<https://github.com/HBAI-Ltd/Toonflow-app>
- VideoLingo 上游：<https://github.com/Huanshere/VideoLingo>

保留原项目许可证和版权声明。
