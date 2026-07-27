# PHASE 3B STRUCTURED TTS SEGMENTS

## 当前验收状态

- 实现状态：Structured TTS Segment、输入门禁、缓存、时长分析、失败诊断和测试代码已完成。
- 真实产物：`completed=0`，`failed=18`。
- 当前 blocker：SiliconFlow 账户余额不足（HTTP 402）。这是外部额度问题，不是鉴权、voiceId、输入合同或音频标准化错误。
- 当前结论：没有生成 18 个真实 WAV，Phase 3B 尚未完成验收，不得进入 Phase 3C。
- 安全边界：没有伪造空 WAV、没有降级到 Windows SAPI 或其他角色音色、没有调用 WhisperX/ASR/Demucs、没有混音或替换 MP4。

## 1. Phase 3A.1 commit/tag

- 稳定 commit：`4535774 feat: add SiliconFlow Phase 3.1a provider readiness`
- 稳定 tag：`phase3-siliconflow-provider-stable`
- Phase 3B 分支：`phase3-structured-tts-segments`

## 2. 输入合同

- Dialogue：`D:\公司项目\海外ai短剧\dialogue.en.timed.json`
- Mapping：`D:\公司项目\海外ai短剧\character-voice-map.en-US.json`
- Readiness：`D:\公司项目\海外ai短剧\PHASE3B_READINESS.json`
- projectId：`1784962505637`
- episodeId：`2`
- targetLanguage：`en-US`
- dialogueId：18 条且唯一，输出保持输入顺序。
- 所有网络请求前验证 `readyForPhase3B=true`、manual/enabled mapping、group 人工 fallback、Catalog voiceId 与 `SILICONFLOW_API_KEY` 存在。

## 3. Voice Mapping 摘要

- characterId=11 林寒 → `FunAudioLLM/CosyVoice2-0.5B:alex`（source=manual, enabled=true）
- characterId=12 苏瑶 → `FunAudioLLM/CosyVoice2-0.5B:bella`（source=manual, enabled=true）
- characterId=13 护卫首领 → `FunAudioLLM/CosyVoice2-0.5B:charles`（source=manual, enabled=true）
- group fallback → `FunAudioLLM/CosyVoice2-0.5B:david`
- narrator/unknown 没有显式 fallback 时拒绝，不猜测角色音色。
- 派生造型只读取 root `characterId`；`characterAssetId` 不参与重新选音色。

## 4. 新增和修改文件

- `src/services/localization/tts/StructuredTtsSegmentService.ts`
- `src/services/localization/tts/TtsSegmentManifestService.ts`
- `src/services/localization/tts/TtsDurationFitAnalyzer.ts`
- `src/routes/localization/generateTtsSegments.ts`
- `scripts/generateStructuredTtsSegments.ts`
- Segment 类型、Provider retry 元数据、package script、自动化测试及生成路由。

## 5. 18 条 TTS 生成结果

| # | dialogueId | speaker | voice | duration | available | ratio | fit | cache |
|---:|---|---|---|---:|---:|---:|---|---|
| 1 | `tf:1784962505637:2:34:1` | 苏瑶 | `FunAudioLLM/CosyVoice2-0.5B:bella` | failed | 5.088 | — | PROVIDER_REQUEST_FAILED | miss |
| 2 | `tf:1784962505637:2:35:1` | 林寒 | `FunAudioLLM/CosyVoice2-0.5B:alex` | failed | 5.088 | — | PROVIDER_REQUEST_FAILED | miss |
| 3 | `tf:1784962505637:2:36:1` | 苏瑶 | `FunAudioLLM/CosyVoice2-0.5B:bella` | failed | 5.088 | — | PROVIDER_REQUEST_FAILED | miss |
| 4 | `tf:1784962505637:2:37:1` | 林寒 | `FunAudioLLM/CosyVoice2-0.5B:alex` | failed | 5.088 | — | PROVIDER_REQUEST_FAILED | miss |
| 5 | `tf:1784962505637:2:38:1` | 苏瑶 | `FunAudioLLM/CosyVoice2-0.5B:bella` | failed | 5.088 | — | PROVIDER_REQUEST_FAILED | miss |
| 6 | `tf:1784962505637:2:41:1` | 苏瑶 | `FunAudioLLM/CosyVoice2-0.5B:bella` | failed | 5.088 | — | PROVIDER_REQUEST_FAILED | miss |
| 7 | `tf:1784962505637:2:42:1` | 林寒 | `FunAudioLLM/CosyVoice2-0.5B:alex` | failed | 5.088 | — | PROVIDER_REQUEST_FAILED | miss |
| 8 | `tf:1784962505637:2:43:1` | 林寒 | `FunAudioLLM/CosyVoice2-0.5B:alex` | failed | 5.088 | — | PROVIDER_REQUEST_FAILED | miss |
| 9 | `tf:1784962505637:2:44:1` | 苏瑶 | `FunAudioLLM/CosyVoice2-0.5B:bella` | failed | 5.088 | — | PROVIDER_REQUEST_FAILED | miss |
| 10 | `tf:1784962505637:2:45:1` | 林寒 | `FunAudioLLM/CosyVoice2-0.5B:alex` | failed | 5.088 | — | PROVIDER_REQUEST_FAILED | miss |
| 11 | `tf:1784962505637:2:46:1` | 林寒 | `FunAudioLLM/CosyVoice2-0.5B:alex` | failed | 5.088 | — | PROVIDER_REQUEST_FAILED | miss |
| 12 | `tf:1784962505637:2:47:1` | 林寒 | `FunAudioLLM/CosyVoice2-0.5B:alex` | failed | 5.088 | — | PROVIDER_REQUEST_FAILED | miss |
| 13 | `tf:1784962505637:2:48:1` | 林寒 | `FunAudioLLM/CosyVoice2-0.5B:alex` | failed | 5.088 | — | PROVIDER_REQUEST_FAILED | miss |
| 14 | `tf:1784962505637:2:51:1` | group | `FunAudioLLM/CosyVoice2-0.5B:david` | failed | 5.088 | — | PROVIDER_REQUEST_FAILED | miss |
| 15 | `tf:1784962505637:2:52:1` | 林寒 | `FunAudioLLM/CosyVoice2-0.5B:alex` | failed | 5.088 | — | PROVIDER_REQUEST_FAILED | miss |
| 16 | `tf:1784962505637:2:53:1` | 护卫首领 | `FunAudioLLM/CosyVoice2-0.5B:charles` | failed | 6.080 | — | PROVIDER_REQUEST_FAILED | miss |
| 17 | `tf:1784962505637:2:54:1` | 林寒 | `FunAudioLLM/CosyVoice2-0.5B:alex` | failed | 5.088 | — | PROVIDER_REQUEST_FAILED | miss |
| 18 | `tf:1784962505637:2:55:1` | 林寒 | `FunAudioLLM/CosyVoice2-0.5B:alex` | failed | 5.088 | — | PROVIDER_REQUEST_FAILED | miss |

- completed：0
- failed：18
- 本轮没有混音、没有替换 MP4 音轨。

## 6. Provider 调用与缓存统计

- Provider：`siliconflow`
- Model：`FunAudioLLM/CosyVoice2-0.5B`
- Provider calls：18
- Cache hits：0
- 每条记录包含完整缓存键、有限重试次数、脱敏请求参数、trace ID 与 SHA-256。
- 缓存键包含 provider、model、translatedText、voiceId、targetLanguage、speed、gain、format。

## 7. ffprobe 验证

- 通过 WAV / pcm_s16le / 48,000 Hz / mono / duration > 0：0/0
- Provider 原始输出与标准化输出分别保留在 `D:\公司项目\海外ai短剧\tts_segments_en-US` 的 `raw/`、`normalized/`。

## 8. 各角色音色使用情况

- `FunAudioLLM/CosyVoice2-0.5B:alex`：11 条
- `FunAudioLLM/CosyVoice2-0.5B:bella`：5 条
- `FunAudioLLM/CosyVoice2-0.5B:charles`：1 条
- `FunAudioLLM/CosyVoice2-0.5B:david`：1 条

## 9. group fallback 使用情况

- dialogueId：`tf:1784962505637:2:51:1`
- voiceId：`FunAudioLLM/CosyVoice2-0.5B:david`
- voiceSource：`group-fallback`
- 人工确认状态：`confirmed`

## 10. 时长适配分类

- fits：0
- slightly-over：0
- materially-over：0
- severely-over：0
- missing-timing：0
- TTS 总时长：0.000 秒
- 可用对白区间总时长：92.576 秒
- 平均 ratio：n/a
- 最大超时：none

## 11. 超时台词清单

- none

## 12. 建议缩短翻译的台词

- none

## 13. 可轻微调速的台词

- none

## 14. 不适合通过调速解决的台词

- none

## 15. 自动化测试结果

- Phase 3A.1 冻结前：`npm test` 54/54 passed，`npm run lint` passed，`npm run build` passed。
- Phase 3B 回归：`npm test` 60/60 passed，`npm run lint` passed，`npm run build` passed。

## 16. 是否完全跳过 WhisperX、ASR 和 Demucs

**是。** Manifest 每条均记录 `whisperxUsed=false`、`asrUsed=false`、`demucsUsed=false`；Structured TTS Segment 源码没有导入或调用这些组件。

## 17. 是否适合进入 Phase 3C

**不可以。** 必须先解决失败音频或格式验证问题。

## 18. 已知风险

- Shot 边界是选中媒体的边界，不是口型级精确对白边界。
- 音色为当前短句验证的人工暂定选择，后续更换 voice 会使对应缓存失效并要求重新试听。
- Provider trace ID 仅保存在本地 manifest；API Key 不写入任何产物。

## 本地产物

- Manifest：`D:\公司项目\海外ai短剧\tts_segments_en-US\tts-segment-manifest.json`
- Duration fit：`D:\公司项目\海外ai短剧\tts_segments_en-US\tts-duration-fit-report.json`
- 音频目录：`D:\公司项目\海外ai短剧\tts_segments_en-US`

## 跨电脑继续

```powershell
git clone --branch phase3-structured-tts-segments https://github.com/qu347/aioutdoor.git
cd aioutdoor
npm install
$env:SILICONFLOW_API_KEY = "<在新电脑本地设置，不要写入仓库>"
npm run tts:segments
```

运行前还需要把本项目的 `dialogue.en.timed.json`、`character-voice-map.en-US.json` 和 `PHASE3B_READINESS.json` 放在仓库上一级目录，或通过命令参数指定其安全位置。充值或额度恢复后重复运行即可；失败结果不会缓存，成功结果会按完整 cache key 幂等复用。
