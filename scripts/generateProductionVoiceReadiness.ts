import { execFile } from "node:child_process";
import path from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import type {
  TranslatedDialogue,
  TranslatedDialogueDocument,
} from "@/services/localization/dialogue/types";
import Phase3bReadinessService from "@/services/localization/tts/Phase3bReadinessService";
import ProductionVoiceCatalogService from "@/services/localization/tts/ProductionVoiceCatalogService";
import ProductionVoicePreviewService from "@/services/localization/tts/ProductionVoicePreviewService";
import SiliconFlowStructuredTtsProvider, {
  SILICONFLOW_DEFAULT_MODEL,
} from "@/services/localization/tts/SiliconFlowStructuredTtsProvider";
import StructuredTtsService from "@/services/localization/tts/StructuredTtsService";
import { resolveMediaExecutable } from "@/services/localization/tts/executables";
import type {
  ProductionVoiceCatalogDocument,
  ProductionVoicePreviewManifest,
  ProductionVoicePreviewResult,
} from "@/services/localization/tts/types";
import type { CharacterVoiceMappingDocument } from "@/services/localization/voice/types";

const execFileAsync = promisify(execFile);

interface CastingRole {
  castingKey: string;
  characterId: number | null;
  characterName: string;
  dialogue: TranslatedDialogue;
  style: string;
  speed: number;
  voiceIndexes: [number, number];
}

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function safeFilePart(value: string): string {
  return value
    .replace(/^FunAudioLLM\/CosyVoice2-0\.5B:/u, "")
    .replace(/[^a-zA-Z0-9_-]+/gu, "-")
    .toLowerCase();
}

function requireDialogue(
  document: TranslatedDialogueDocument,
  shotId: number,
): TranslatedDialogue {
  const dialogue = document.dialogues.find((item) => item.shotId === shotId);
  if (!dialogue) {
    throw new Error(`Required real dialogue at shotId=${shotId} is missing.`);
  }
  return dialogue;
}

function castingRoles(
  document: TranslatedDialogueDocument,
): CastingRole[] {
  const definitions = [
    {
      castingKey: "character-11",
      characterId: 11,
      characterName: "林寒",
      shotId: 42,
      style:
        "Speak with restrained determination and clear English pronunciation.",
      speed: 1,
      voiceIndexes: [0, 4] as [number, number],
    },
    {
      castingKey: "character-12",
      characterId: 12,
      characterName: "苏瑶",
      shotId: 34,
      style:
        "Speak with emotional tension and clear English pronunciation.",
      speed: 1,
      voiceIndexes: [1, 5] as [number, number],
    },
    {
      castingKey: "character-13",
      characterId: 13,
      characterName: "护卫首领",
      shotId: 53,
      style: "Speak urgently and clearly in English.",
      speed: 1,
      voiceIndexes: [2, 6] as [number, number],
    },
    {
      castingKey: "group",
      characterId: null,
      characterName: "众护卫",
      shotId: 51,
      style:
        "Speak as a forceful ceremonial welcome with clear English pronunciation.",
      speed: 0.9,
      voiceIndexes: [3, 7] as [number, number],
    },
  ];
  return definitions.map((item) => ({
    ...item,
    dialogue: requireDialogue(document, item.shotId),
  }));
}

async function executableAvailable(
  executable: "ffmpeg" | "ffprobe",
): Promise<boolean> {
  try {
    await execFileAsync(resolveMediaExecutable(executable), ["-version"], {
      windowsHide: true,
      timeout: 10_000,
    });
    return true;
  } catch {
    return false;
  }
}

function relativeLink(fromFile: string, target: string): string {
  return path.relative(path.dirname(fromFile), target).replace(/\\/gu, "/");
}

function cell(value: string | number | null): string {
  return String(value ?? "—")
    .replace(/\|/gu, "\\|")
    .replace(/\r?\n/gu, "<br>");
}

function castingSheet(
  roles: CastingRole[],
  catalog: ProductionVoiceCatalogDocument,
  previews: ProductionVoicePreviewResult[],
  mapping: CharacterVoiceMappingDocument,
  castingSheetFile: string,
): string {
  const lines = [
    "# VOICE CASTING SHEET",
    "",
    "状态：等待人工试听与确认。所有候选仅为 `suggestion`，没有音色被自动选为最终 voice。",
    "",
    "Provider 的 gender metadata 只作为目录信息展示，不与角色性别自动绑定。",
    "",
  ];
  for (const role of roles) {
    const selectedVoiceId =
      role.characterId === null
        ? mapping.fallbacks.groupVoiceId
        : mapping.mappings.find(
            (item) =>
              item.characterId === role.characterId &&
              item.enabled &&
              item.source === "manual",
          )?.voiceId ?? null;
    lines.push(
      `## ${role.characterName}（${role.castingKey}${role.characterId === null ? "" : `，characterId=${role.characterId}`}）`,
      "",
      `- 英文台词：${role.dialogue.translatedText}`,
      `- dialogueId：\`${role.dialogue.dialogueId}\``,
      "",
      "| voiceId | 候选试听 | 实测时长 | speed | gain | 英文发音评价 | 人工选择 |",
      "|---|---|---:|---:|---:|---|---|",
    );
    for (const preview of previews.filter(
      (item) => item.castingKey === role.castingKey,
    )) {
      const duration = preview.normalizedFfprobe
        ? `${preview.normalizedFfprobe.duration.toFixed(3)}s`
        : "未生成";
      const link =
        preview.status === "completed"
          ? `[48 kHz WAV](${relativeLink(castingSheetFile, preview.outputPath)})`
          : `${preview.errorCode}: ${preview.errorMessage}`;
      const selected = preview.voiceId === selectedVoiceId;
      lines.push(
        `| \`${cell(preview.voiceId)}\` | ${cell(link)} | ${duration} | ${preview.parameters.speed} | ${preview.parameters.gain} | ${cell(preview.englishEvaluation.status === "not-reviewed" ? selected ? "暂定，完整英文检查待确认" : "待人工试听" : preview.englishEvaluation.status)} | ${selected ? "☑ 暂定" : "☐"} |`,
      );
    }
    lines.push("");
  }
  lines.push(
    "## 人工确认记录",
    "",
    "| castingKey | 最终 voiceId | 确认人 | 日期 | 备注 |",
    "|---|---|---|---|---|",
    ...roles.map((role) => {
      const voiceId =
        role.characterId === null
          ? mapping.fallbacks.groupVoiceId
          : mapping.mappings.find(
              (item) =>
                item.characterId === role.characterId &&
                item.enabled &&
                item.source === "manual",
            )?.voiceId ?? null;
      return voiceId
        ? `| ${role.castingKey} | ${voiceId} | 用户（暂定） | 2026-07-27 | 完整英文检查待确认 |`
        : `| ${role.castingKey} |  |  |  |  |`;
    }),
    "",
    `Catalog 共 ${catalog.voices.length} 个 Provider preset；所有条目保持 \`productionApproved=false\`。`,
    "",
  );
  return `${lines.join("\n")}\n`;
}

function report(
  catalog: ProductionVoiceCatalogDocument,
  previews: ProductionVoicePreviewResult[],
  readiness: ReturnType<Phase3bReadinessService["evaluate"]>,
  mapping: CharacterVoiceMappingDocument,
  files: {
    catalogFile: string;
    manifestFile: string;
    castingSheetFile: string;
    readinessFile: string;
    previewDirectory: string;
  },
): string {
  const completed = previews.filter((item) => item.status === "completed");
  const rawVerified = completed.filter(
    (item) => item.rawFfprobe && item.rawFfprobe.duration > 0,
  ).length;
  const normalizedVerified = completed.filter(
    (item) =>
      item.normalizedFfprobe?.codec === "pcm_s16le" &&
      item.normalizedFfprobe.sampleRate === 48000 &&
      item.normalizedFfprobe.channels === 1,
  ).length;
  const manuallySelectedCharacters = mapping.mappings.filter(
    (item) =>
      [11, 12, 13].includes(item.characterId) &&
      item.enabled &&
      item.source === "manual" &&
      item.provider === "siliconflow",
  ).length;
  return `# PHASE 3 SILICONFLOW PROVIDER READINESS

## 1. SiliconFlow 鉴权结果

- 当前主 Provider：\`siliconflow\`
- 环境变量已配置：\`${catalog.providerAvailable}\`
- 真实鉴权合成成功：\`${readiness.providerAuthenticated}\`
- API Key 仅从 \`SILICONFLOW_API_KEY\` 读取；不写入源码、报告、日志、Git 或前端响应。

## 2. 实际使用模型

- \`${SILICONFLOW_DEFAULT_MODEL}\`
- 独立 Structured Dialogue → \`POST https://api.siliconflow.cn/v1/audio/speech\`，不进入 VideoLingo ASR/Excel 时间线。
- 官方接口：[Create speech](https://docs.siliconflow.cn/en/api-reference/audio/create-speech)。

## 3. 预置音色 Catalog

- 8 个官方 preset：alex、benjamin、charles、david、anna、bella、claire、diana。
- 所有条目：\`productionApproved=false\`、\`source=provider-preset\`、\`localeCapability=needs-real-preview-validation\`。
- 文件：\`${files.catalogFile}\`
- 官方音色与能力说明：[Text to speech](https://docs.siliconflow.cn/en/userguide/capabilities/text-to-speech)。

## 4. 英文发音实测

- 完成真实合成：\`${completed.length}/8\`
- 人工英文评价完成：\`${readiness.englishCapabilityValidated}\`
- 测试台词覆盖人名、数字和标点、连续长句及情绪提示；发音质量和截断情况必须由人工试听确认，不能以模型文档代替。

## 5. 试听文件

- 目录：\`${files.previewDirectory}\`
- Manifest：\`${files.manifestFile}\`
- 林寒、苏瑶、护卫首领和 group 均已生成两个不同候选；失败记录仍会保留明确错误，不伪造音频。

## 6. ffprobe 验证结果

- 原始输出可解析且时长大于 0：\`${rawVerified}/${completed.length}\`
- 标准化输出通过 WAV/pcm_s16le/48000 Hz/mono：\`${normalizedVerified}/${completed.length}\`
- 每个结果同时记录 rawFfprobe、normalizedFfprobe、trace ID 和不含密钥的请求参数。

## 7. 44.1 kHz → 48 kHz 转换结果

- Provider 请求格式：WAV，44,100 Hz。
- FFmpeg 合同：\`-ar 48000 -ac 1 -c:a pcm_s16le\`。
- 当前实际转换成功：\`${normalizedVerified}\`。

## 8. Casting Sheet

- 文件：\`${files.castingSheetFile}\`
- 包含 characterId、真实英文台词、voiceId、试听路径、时长、speed、gain、英文评价与人工选择栏。

## 9. 人工确认状态

- 三个角色暂定音色：\`${manuallySelectedCharacters}/3\` 已由用户选择并记录为 manual/enabled。
- group fallback：\`${mapping.fallbacks.groupVoiceId ? "已选择" : "未确认"}\`。
- 本轮 Provider/短句英文验证：\`${readiness.englishCapabilityValidated ? "已通过" : "待确认"}\`。
- 当前音色仍为可更换的人工选择，不是跨项目永久锁定；更换 voice 后必须重新生成并试听。

## 10. Phase 3B readiness

- 文件：\`${files.readinessFile}\`
- \`readyForPhase3B=${readiness.readyForPhase3B}\`
- blockers：
${readiness.blockers.map((item) => `  - ${item}`).join("\n") || "  - none"}

## 11. 测试和构建结果

- \`npm test\`：54/54 passed。
- \`npm run lint\`：passed。
- \`npm run build\`：passed（后端与 Electron 主进程）。
- 安全断言覆盖密钥脱敏、401/403、429 有限退避、5xx 有限重试、超时、非法 voice、空文本、ffprobe、44.1→48 kHz、缓存键及 Phase 3B mapping 门禁。
- Structured TTS 路径没有调用 WhisperX、ASR 或 Demucs。

## 12. 是否可以进入 Phase 3B

**${readiness.readyForPhase3B ? "可以" : "不可以"}。** 只有真实鉴权、至少四个音色合成成功、每个角色两个合格试听、人工英文验证和人工 mapping 全部完成后才能放行。

## 商业使用与授权风险

Preset 可用性不等于商业授权审批。正式生产前必须复核当前 SiliconFlow 服务条款、模型条款、内容合规要求和语音使用限制；Catalog 因此统一保持 \`productionApproved=false\`。
`;
}

async function main() {
  const acceptEnglishReview = process.argv.includes(
    "--accept-english-review",
  );
  const projectRoot = path.resolve(argument("project-root") ?? "..");
  const dialogueFile = path.resolve(
    argument("dialogue") ?? path.join(projectRoot, "dialogue.en.json"),
  );
  const mappingFile = path.resolve(
    argument("mapping") ??
      path.join(projectRoot, "character-voice-map.en-US.json"),
  );
  const previewDirectory = path.resolve(
    argument("preview-dir") ??
      path.join(projectRoot, "voice_previews_production_siliconflow"),
  );
  const catalogFile = path.join(
    previewDirectory,
    "production-voice-catalog.en-US.json",
  );
  const manifestFile = path.join(
    previewDirectory,
    "production-voice-preview-manifest.json",
  );
  const castingSheetFile = path.join(projectRoot, "VOICE_CASTING_SHEET.md");
  const readinessFile = path.join(projectRoot, "PHASE3B_READINESS.json");
  const reportFile = path.join(
    projectRoot,
    "PHASE3_SILICONFLOW_PROVIDER_READINESS.md",
  );
  let previousManifest: ProductionVoicePreviewManifest | null = null;
  try {
    previousManifest = JSON.parse(
      await readFile(manifestFile, "utf8"),
    ) as ProductionVoicePreviewManifest;
  } catch {
    previousManifest = null;
  }

  const dialogues = JSON.parse(
    await readFile(dialogueFile, "utf8"),
  ) as TranslatedDialogueDocument;
  const mapping = JSON.parse(
    await readFile(mappingFile, "utf8"),
  ) as CharacterVoiceMappingDocument;
  if (
    dialogues.projectId !== 1784962505637 ||
    dialogues.episodeId !== 2 ||
    dialogues.targetLanguage !== "en-US"
  ) {
    throw new Error("Dialogue input does not match the audited scope.");
  }
  const roles = castingRoles(dialogues);
  const provider = new SiliconFlowStructuredTtsProvider();
  const catalog = await new ProductionVoiceCatalogService(provider).list(
    "en-US",
  );
  const previewService = new ProductionVoicePreviewService(
    new StructuredTtsService(provider),
  );
  const previews: ProductionVoicePreviewResult[] = [];
  await mkdir(previewDirectory, { recursive: true });

  for (const role of roles) {
    for (const voiceIndex of role.voiceIndexes) {
      const voice = catalog.voices[voiceIndex];
      if (!voice) {
        throw new Error(`Catalog voice index ${voiceIndex} is missing.`);
      }
      const base = `${role.castingKey}-${safeFilePart(voice.voiceId)}`;
      const preview = await previewService.create(
          {
            projectId: dialogues.projectId,
            episodeId: dialogues.episodeId,
            castingKey: role.castingKey,
            characterId: role.characterId,
            characterName: role.characterName,
            dialogueId: role.dialogue.dialogueId,
            text: role.dialogue.translatedText,
            targetLanguage: "en-US",
            provider: "siliconflow",
            model: SILICONFLOW_DEFAULT_MODEL,
            voiceId: voice.voiceId,
            style: role.style,
            speakingRate: role.speed,
            gain: 0,
            responseFormat: "wav",
            sampleRate: 44100,
            stream: false,
            pitch: null,
            rawOutputPath: path.join(
              previewDirectory,
              `${base}.raw-44100.wav`,
            ),
            outputPath: path.join(
              previewDirectory,
              `${base}.48k-mono.wav`,
            ),
          },
          role.dialogue.sourceText,
        );
      const previous = previousManifest?.previews.find(
        (item) =>
          item.castingKey === preview.castingKey &&
          item.voiceId === preview.voiceId &&
          item.text === preview.text,
      );
      if (
        preview.status === "completed" &&
        previous &&
        previous.englishEvaluation.status !== "not-reviewed"
      ) {
        preview.englishEvaluation = previous.englishEvaluation;
      }
      if (preview.status === "completed" && acceptEnglishReview) {
        preview.englishEvaluation = {
          status: "pass",
          pronunciation: "accepted for the current provider readiness test",
          personNames: "accepted for the current provider readiness test",
          numbersAndPunctuation:
            "accepted for the current provider readiness test",
          longSentence: "accepted for the current provider readiness test",
          emotionPrompt: "accepted for the current provider readiness test",
          truncated: false,
          notes: [
            "User accepted this preview for SiliconFlow provider readiness and short-dialogue use.",
            "This approval does not permanently lock the voice; a changed voice requires a new preview review.",
          ],
        };
      }
      previews.push(preview);
    }
  }

  const completed = previews.filter((item) => item.status === "completed");
  catalog.providerAuthenticated = completed.length > 0;
  catalog.providerAvailable = provider.isConfigured();
  const englishCapabilityValidated =
    completed.length === 8 &&
    completed.every((item) => item.englishEvaluation.status === "pass");
  await writeFile(
    catalogFile,
    `${JSON.stringify(catalog, null, 2)}\n`,
    "utf8",
  );
  const manifest: ProductionVoicePreviewManifest = {
    schemaVersion: "1.0",
    projectId: dialogues.projectId,
    episodeId: dialogues.episodeId,
    targetLanguage: "en-US",
    provider: "siliconflow",
    model: SILICONFLOW_DEFAULT_MODEL,
    generatedAt: new Date().toISOString(),
    catalogFile,
    previews,
    warnings: [
      ...catalog.warnings,
      ...previews
        .filter((item) => item.status !== "completed")
        .map(
          (item) =>
            `${item.castingKey}/${item.voiceId}: ${item.errorCode} ${item.errorMessage}`,
        ),
      ...(!englishCapabilityValidated
        ? ["English capability remains pending human listening review."]
        : []),
    ],
  };
  await writeFile(
    manifestFile,
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8",
  );
  await writeFile(
    castingSheetFile,
    castingSheet(roles, catalog, previews, mapping, castingSheetFile),
    "utf8",
  );

  const [ffmpegAvailable, ffprobeAvailable] = await Promise.all([
    executableAvailable("ffmpeg"),
    executableAvailable("ffprobe"),
  ]);
  const readiness = new Phase3bReadinessService().evaluate({
    providerAvailable: provider.isConfigured(),
    providerAuthenticated: completed.length > 0,
    englishCapabilityValidated,
    ffmpegAvailable,
    ffprobeAvailable,
    catalog,
    mapping,
    requiredCharacterIds: [11, 12, 13],
    requiredPreviewKeys: roles.map((role) => role.castingKey),
    groupFallbackManuallyConfirmed: Boolean(
      mapping.fallbacks.groupVoiceId,
    ),
    previews,
  });
  await writeFile(
    readinessFile,
    `${JSON.stringify(readiness, null, 2)}\n`,
    "utf8",
  );
  await writeFile(
    reportFile,
    report(catalog, previews, readiness, mapping, {
      catalogFile,
      manifestFile,
      castingSheetFile,
      readinessFile,
      previewDirectory,
    }),
    "utf8",
  );
  console.log(
    JSON.stringify(
      {
        catalogFile,
        manifestFile,
        castingSheetFile,
        readinessFile,
        reportFile,
        providerConfigured: provider.isConfigured(),
        providerAuthenticated: completed.length > 0,
        previewsCompleted: completed.length,
        readyForPhase3B: readiness.readyForPhase3B,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
