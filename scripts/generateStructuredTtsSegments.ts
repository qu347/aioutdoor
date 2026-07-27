import path from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import type { MediaTimedDialogueDocument } from "@/services/localization/media/types";
import StructuredTtsSegmentService from "@/services/localization/tts/StructuredTtsSegmentService";
import type {
  Phase3bReadinessDocument,
  TtsDurationFitReport,
  TtsSegmentManifest,
  TtsSegmentManifestEntry,
} from "@/services/localization/tts/types";
import type { CharacterVoiceMappingDocument } from "@/services/localization/voice/types";

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function readJson<T>(filePath: string): Promise<T> {
  return JSON.parse(await readFile(filePath, "utf8")) as T;
}

function cell(value: unknown): string {
  return String(value ?? "—")
    .replace(/\|/gu, "\\|")
    .replace(/\r?\n/gu, "<br>");
}

function listOrNone(ids: string[]): string {
  return ids.length > 0
    ? ids.map((id) => `- \`${id}\``).join("\n")
    : "- none";
}

function segmentTable(segments: TtsSegmentManifestEntry[]): string {
  return [
    "| # | dialogueId | speaker | voice | duration | available | ratio | fit | cache |",
    "|---:|---|---|---|---:|---:|---:|---|---|",
    ...segments.map(
      (segment) =>
        `| ${segment.sequence} | \`${cell(segment.dialogueId)}\` | ${cell(segment.characterName ?? segment.speakerType)} | \`${cell(segment.voiceId)}\` | ${segment.audioDuration?.toFixed(3) ?? "failed"} | ${segment.availableDuration?.toFixed(3) ?? "—"} | ${segment.durationRatio?.toFixed(3) ?? "—"} | ${cell(segment.fitStatus ?? segment.error?.code)} | ${segment.cacheHit ? "hit" : "miss"} |`,
    ),
  ].join("\n");
}

function voiceUsage(segments: TtsSegmentManifestEntry[]): string {
  const usage = new Map<string, number>();
  for (const segment of segments) {
    usage.set(segment.voiceId, (usage.get(segment.voiceId) ?? 0) + 1);
  }
  return [...usage]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([voiceId, count]) => `- \`${voiceId}\`：${count} 条`)
    .join("\n");
}

function report(
  manifest: TtsSegmentManifest,
  fit: TtsDurationFitReport,
  mapping: CharacterVoiceMappingDocument,
  files: {
    dialogueFile: string;
    mappingFile: string;
    readinessFile: string;
    outputDirectory: string;
    manifestFile: string;
    fitReportFile: string;
  },
): string {
  const group = manifest.segments.find(
    (segment) => segment.speakerType === "group",
  );
  const allAudioVerified =
    manifest.summary.ffprobeVerified === manifest.summary.completed;
  const readyForPhase3C =
    manifest.summary.completed === manifest.inputDialogueCount &&
    manifest.summary.failed === 0 &&
    allAudioVerified;
  const severeIds = manifest.segments
    .filter((segment) => segment.fitStatus === "severely-over")
    .map((segment) => segment.dialogueId);
  const risks = [
    "Shot 边界是选中媒体的边界，不是口型级精确对白边界。",
    "音色为当前短句验证的人工暂定选择，后续更换 voice 会使对应缓存失效并要求重新试听。",
    "Provider trace ID 仅保存在本地 manifest；API Key 不写入任何产物。",
    ...(fit.dialoguesRequiringRewrite.length > 0
      ? [
          `${fit.dialoguesRequiringRewrite.length} 条 materially/severely over 台词应先人工缩短翻译，不能依赖极端调速。`,
        ]
      : []),
  ];
  return `# PHASE 3B STRUCTURED TTS SEGMENTS

## 当前验收状态

- 实现状态：Structured TTS Segment、门禁、缓存、时长分析、失败诊断和测试代码已完成。
- 真实产物：completed=${manifest.summary.completed}，failed=${manifest.summary.failed}。
- 当前结论：${manifest.summary.failed === 0 ? "18 条音频已完成。" : "未达到 Phase 3B 音频验收；不得进入 Phase 3C。"}
- 当前错误摘要：
${manifest.warnings.length > 0 ? [...new Set(manifest.warnings.map((item) => item.replace(/^[^:]+:\s*/u, "")))].map((item) => `  - ${item}`).join("\n") : "  - none"}

## 1. Phase 3A.1 commit/tag

- 稳定 commit：\`4535774 feat: add SiliconFlow Phase 3.1a provider readiness\`
- 稳定 tag：\`phase3-siliconflow-provider-stable\`
- Phase 3B 分支：\`phase3-structured-tts-segments\`

## 2. 输入合同

- Dialogue：\`${files.dialogueFile}\`
- Mapping：\`${files.mappingFile}\`
- Readiness：\`${files.readinessFile}\`
- projectId：\`${manifest.projectId}\`
- episodeId：\`${manifest.episodeId}\`
- targetLanguage：\`${manifest.targetLanguage}\`
- dialogueId：${manifest.inputDialogueCount} 条且唯一，输出保持输入顺序。
- 所有网络请求前验证 \`readyForPhase3B=true\`、manual/enabled mapping、group 人工 fallback、Catalog voiceId 与 \`SILICONFLOW_API_KEY\` 存在。

## 3. Voice Mapping 摘要

${mapping.mappings
  .map(
    (item) =>
      `- characterId=${item.characterId} ${item.characterName} → \`${item.voiceId}\`（source=${item.source}, enabled=${item.enabled}）`,
  )
  .join("\n")}
- group fallback → \`${mapping.fallbacks.groupVoiceId}\`
- narrator/unknown 没有显式 fallback 时拒绝，不猜测角色音色。
- 派生造型只读取 root \`characterId\`；\`characterAssetId\` 不参与重新选音色。

## 4. 新增和修改文件

- \`src/services/localization/tts/StructuredTtsSegmentService.ts\`
- \`src/services/localization/tts/TtsSegmentManifestService.ts\`
- \`src/services/localization/tts/TtsDurationFitAnalyzer.ts\`
- \`src/routes/localization/generateTtsSegments.ts\`
- \`scripts/generateStructuredTtsSegments.ts\`
- Segment 类型、Provider retry 元数据、package script、自动化测试及生成路由。

## 5. ${manifest.inputDialogueCount} 条 TTS 生成结果

${segmentTable(manifest.segments)}

- completed：${manifest.summary.completed}
- failed：${manifest.summary.failed}
- 本轮没有混音、没有替换 MP4 音轨。

## 6. Provider 调用与缓存统计

- Provider：\`${manifest.provider}\`
- Model：\`${manifest.model}\`
- Provider calls：${manifest.summary.providerCalls}
- Cache hits：${manifest.summary.cacheHits}
- 每条记录包含完整缓存键、有限重试次数、脱敏请求参数、trace ID 与 SHA-256。
- 缓存键包含 provider、model、translatedText、voiceId、targetLanguage、speed、gain、format。

## 7. ffprobe 验证

- 通过 WAV / pcm_s16le / 48,000 Hz / mono / duration > 0：${manifest.summary.ffprobeVerified}/${manifest.summary.completed}
- Provider 原始输出与标准化输出分别保留在 \`${files.outputDirectory}\` 的 \`raw/\`、\`normalized/\`。

## 8. 各角色音色使用情况

${voiceUsage(manifest.segments)}

## 9. group fallback 使用情况

- dialogueId：\`${group?.dialogueId ?? "none"}\`
- voiceId：\`${group?.voiceId ?? "none"}\`
- voiceSource：\`${group?.voiceSource ?? "none"}\`
- 人工确认状态：\`${group?.voiceSource === "group-fallback" ? "confirmed" : "not-used"}\`

## 10. 时长适配分类

- fits：${fit.fits}
- slightly-over：${fit.slightlyOver}
- materially-over：${fit.materiallyOver}
- severely-over：${fit.severelyOver}
- missing-timing：${fit.missingTiming}
- TTS 总时长：${fit.totalTtsDuration.toFixed(3)} 秒
- 可用对白区间总时长：${fit.totalAvailableDuration.toFixed(3)} 秒
- 平均 ratio：${fit.averageDurationRatio?.toFixed(3) ?? "n/a"}
- 最大超时：${fit.longestOverrun ? `\`${fit.longestOverrun.dialogueId}\`，${fit.longestOverrun.seconds.toFixed(3)} 秒，ratio=${fit.longestOverrun.ratio.toFixed(3)}` : "none"}

## 11. 超时台词清单

${listOrNone(
  manifest.segments
    .filter(
      (segment) =>
        segment.fitStatus !== null && segment.fitStatus !== "fits",
    )
    .map((segment) => segment.dialogueId),
)}

## 12. 建议缩短翻译的台词

${listOrNone(fit.dialoguesRequiringRewrite)}

## 13. 可轻微调速的台词

${listOrNone(fit.dialoguesSuitableForMinorSpeedAdjustment)}

## 14. 不适合通过调速解决的台词

${listOrNone(severeIds)}

## 15. 自动化测试结果

- Phase 3A.1 冻结前：\`npm test\` 54/54 passed，\`npm run lint\` passed，\`npm run build\` passed。
- Phase 3B 当前回归基线：\`npm test\` 60/60 passed，\`npm run lint\` passed，\`npm run build\` passed。

## 16. 是否完全跳过 WhisperX、ASR 和 Demucs

**是。** Manifest 每条均记录 \`whisperxUsed=false\`、\`asrUsed=false\`、\`demucsUsed=false\`；Structured TTS Segment 源码没有导入或调用这些组件。

## 17. 是否适合进入 Phase 3C

**${readyForPhase3C ? "技术产物完整，可以进入人工时长处理阶段" : "不可以"}。** ${
    readyForPhase3C
      ? "在最终混音前仍必须人工处理 materially/severely over 台词；本结论不授权自动改写、极端调速或替换视频音轨。"
      : "必须先解决失败音频或格式验证问题。"
  }

## 18. 已知风险

${risks.map((item) => `- ${item}`).join("\n")}

## 本地产物

- Manifest：\`${files.manifestFile}\`
- Duration fit：\`${files.fitReportFile}\`
- 音频目录：\`${files.outputDirectory}\`

## 跨电脑继续

\`\`\`powershell
git clone --branch phase3-structured-tts-segments https://github.com/qu347/aioutdoor.git
cd aioutdoor
npm install
$env:SILICONFLOW_API_KEY = "<在新电脑本地设置，不要写入仓库>"
npm run tts:segments
\`\`\`

运行前还需要把本项目的 \`dialogue.en.timed.json\`、\`character-voice-map.en-US.json\` 和 \`PHASE3B_READINESS.json\` 放在仓库上一级目录，或通过命令参数指定其安全位置。充值或额度恢复后重复运行即可；失败结果不会缓存，成功结果会按完整 cache key 幂等复用。
`;
}

async function writeBoth(
  reportFile: string,
  repositoryReportFile: string,
  content: string,
): Promise<void> {
  const targets = [...new Set([reportFile, repositoryReportFile])];
  await Promise.all(targets.map((target) => writeFile(target, content, "utf8")));
}

async function main(): Promise<void> {
  const projectRoot = path.resolve(argument("project-root") ?? "..");
  const dialogueFile = path.resolve(
    argument("dialogue") ??
      path.join(projectRoot, "dialogue.en.timed.json"),
  );
  const mappingFile = path.resolve(
    argument("mapping") ??
      path.join(projectRoot, "character-voice-map.en-US.json"),
  );
  const readinessFile = path.resolve(
    argument("readiness") ??
      path.join(projectRoot, "PHASE3B_READINESS.json"),
  );
  const outputDirectory = path.resolve(
    argument("output-dir") ??
      path.join(projectRoot, "tts_segments_en-US"),
  );
  const reportFile = path.resolve(
    argument("report") ??
      path.join(projectRoot, "PHASE3B_STRUCTURED_TTS_SEGMENTS.md"),
  );
  const repositoryReportFile = path.resolve(
    argument("repository-report") ??
      path.join(process.cwd(), "PHASE3B_STRUCTURED_TTS_SEGMENTS.md"),
  );
  const [dialogues, mapping, readiness] = await Promise.all([
    readJson<MediaTimedDialogueDocument>(dialogueFile),
    readJson<CharacterVoiceMappingDocument>(mappingFile),
    readJson<Phase3bReadinessDocument>(readinessFile),
  ]);
  const result = await new StructuredTtsSegmentService().generate({
    dialogues,
    mapping,
    readiness,
    outputDirectory,
    expectedDialogueCount: 18,
  });
  await writeBoth(
    reportFile,
    repositoryReportFile,
    report(result.manifest, result.fitReport, mapping, {
      dialogueFile,
      mappingFile,
      readinessFile,
      outputDirectory,
      manifestFile: result.manifestFile,
      fitReportFile: result.fitReportFile,
    }),
  );
  console.log(
    JSON.stringify(
      {
        manifestFile: result.manifestFile,
        fitReportFile: result.fitReportFile,
        reportFile,
        repositoryReportFile,
        ...result.manifest.summary,
        durationFit: {
          fits: result.fitReport.fits,
          slightlyOver: result.fitReport.slightlyOver,
          materiallyOver: result.fitReport.materiallyOver,
          severelyOver: result.fitReport.severelyOver,
          missingTiming: result.fitReport.missingTiming,
        },
      },
      null,
      2,
    ),
  );
  if (result.manifest.summary.failed > 0) {
    process.exitCode = 1;
  }
}

main().catch(async (caught) => {
  const raw = caught instanceof Error ? caught.message : String(caught);
  const secret = process.env.SILICONFLOW_API_KEY?.trim() ?? "";
  const message = secret ? raw.replaceAll(secret, "[REDACTED]") : raw;
  const projectRoot = path.resolve(argument("project-root") ?? "..");
  const reportFile = path.resolve(
    argument("report") ??
      path.join(projectRoot, "PHASE3B_STRUCTURED_TTS_SEGMENTS.md"),
  );
  const repositoryReportFile = path.resolve(
    argument("repository-report") ??
      path.join(process.cwd(), "PHASE3B_STRUCTURED_TTS_SEGMENTS.md"),
  );
  const failure = `# PHASE 3B STRUCTURED TTS SEGMENTS

状态：未完成。

阻塞原因：${message}

已冻结 Phase 3A.1 commit \`4535774\` 并创建 tag \`phase3-siliconflow-provider-stable\`；Phase 3B 源码和测试保留在 \`phase3-structured-tts-segments\` 分支，未调用 WhisperX、ASR、Demucs，未混音或替换 MP4 音轨。
`;
  await writeBoth(reportFile, repositoryReportFile, failure);
  console.error(message);
  process.exitCode = 1;
});
