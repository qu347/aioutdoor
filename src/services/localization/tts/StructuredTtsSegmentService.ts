import crypto from "node:crypto";
import path from "node:path";
import { mkdir, readFile, rm } from "node:fs/promises";
import type { MediaTimedDialogueDocument } from "@/services/localization/media/types";
import SiliconFlowStructuredTtsProvider, {
  SILICONFLOW_DEFAULT_MODEL,
} from "@/services/localization/tts/SiliconFlowStructuredTtsProvider";
import {
  StructuredTtsError,
  type StructuredTtsProvider,
} from "@/services/localization/tts/StructuredTtsProvider";
import StructuredTtsService from "@/services/localization/tts/StructuredTtsService";
import TtsDurationFitAnalyzer, {
  type DialogueTimingAllocation,
} from "@/services/localization/tts/TtsDurationFitAnalyzer";
import TtsSegmentManifestService from "@/services/localization/tts/TtsSegmentManifestService";
import type {
  Phase3bReadinessDocument,
  StructuredTtsRequest,
  StructuredTtsResult,
  TtsDurationFitReport,
  TtsSegmentManifest,
  TtsSegmentManifestEntry,
} from "@/services/localization/tts/types";
import type {
  CharacterVoiceMapping,
  CharacterVoiceMappingDocument,
} from "@/services/localization/voice/types";

interface SegmentSynthesizer {
  synthesizePreview(
    request: StructuredTtsRequest,
    outputPath: string,
    rawOutputPath?: string,
  ): Promise<StructuredTtsResult>;
  synthesizeWithMapping(
    request: StructuredTtsRequest,
    mapping: CharacterVoiceMapping,
    outputPath: string,
    rawOutputPath?: string,
  ): Promise<StructuredTtsResult>;
}

export interface GenerateStructuredTtsSegmentsInput {
  dialogues: MediaTimedDialogueDocument;
  mapping: CharacterVoiceMappingDocument;
  readiness: Phase3bReadinessDocument;
  outputDirectory: string;
  expectedDialogueCount?: number;
}

export interface GenerateStructuredTtsSegmentsResult {
  manifest: TtsSegmentManifest;
  fitReport: TtsDurationFitReport;
  manifestFile: string;
  fitReportFile: string;
}

interface ResolvedVoice {
  voiceId: string;
  source:
    | "character"
    | "group-fallback"
    | "narrator-fallback"
    | "unknown-fallback";
  mapping: CharacterVoiceMapping | null;
}

function segmentFileBase(index: number, dialogueId: string): string {
  const stableId = dialogueId
    .replace(/[^a-zA-Z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
  return `${String(index + 1).padStart(3, "0")}_${stableId}`;
}

function round(value: number): number {
  return Number(value.toFixed(6));
}

async function sha256(filePath: string): Promise<string> {
  return crypto
    .createHash("sha256")
    .update(await readFile(filePath))
    .digest("hex");
}

function safeErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const secret = process.env.SILICONFLOW_API_KEY?.trim() ?? "";
  return secret ? message.replaceAll(secret, "[REDACTED]") : message;
}

export default class StructuredTtsSegmentService {
  constructor(
    private readonly provider: Pick<
      StructuredTtsProvider,
      "id" | "defaultModel" | "isConfigured" | "listVoices"
    > = new SiliconFlowStructuredTtsProvider(),
    private readonly ttsService: SegmentSynthesizer = new StructuredTtsService(
      new SiliconFlowStructuredTtsProvider(),
    ),
    private readonly durationAnalyzer = new TtsDurationFitAnalyzer(),
    private readonly manifestService = new TtsSegmentManifestService(),
  ) {}

  async generate(
    input: GenerateStructuredTtsSegmentsInput,
  ): Promise<GenerateStructuredTtsSegmentsResult> {
    const catalog = await this.provider.listVoices("en-US");
    const catalogVoiceIds = new Set(catalog.map((voice) => voice.voiceId));
    this.validateInput(input, catalogVoiceIds);

    const generatedAt = new Date().toISOString();
    const allocations = this.durationAnalyzer.allocate(
      input.dialogues.dialogues,
    );
    const rawDirectory = path.join(input.outputDirectory, "raw");
    const normalizedDirectory = path.join(
      input.outputDirectory,
      "normalized",
    );
    await Promise.all([
      mkdir(rawDirectory, { recursive: true }),
      mkdir(normalizedDirectory, { recursive: true }),
    ]);

    const segments: TtsSegmentManifestEntry[] = [];
    for (const [index, dialogue] of input.dialogues.dialogues.entries()) {
      const resolved = this.resolveVoice(dialogue, input.mapping);
      const base = segmentFileBase(index, dialogue.dialogueId);
      const rawOutputPath = path.join(
        rawDirectory,
        `${base}.raw-44100.wav`,
      );
      const normalizedOutputPath = path.join(
        normalizedDirectory,
        `${base}.wav`,
      );
      const request: StructuredTtsRequest = {
        dialogueId: dialogue.dialogueId,
        text: dialogue.translatedText,
        targetLanguage: "en-US",
        voiceId: resolved.voiceId,
        style: resolved.mapping?.style ?? null,
        speakingRate: 1,
        pitch: null,
        model: SILICONFLOW_DEFAULT_MODEL,
        gain: 0,
        responseFormat: "wav",
        sampleRate: 44100,
        stream: false,
      };
      const cacheKey = StructuredTtsService.cacheKey(
        "siliconflow",
        request,
      );
      const allocation =
        allocations.get(dialogue.dialogueId) ??
        this.missingAllocation(dialogue);
      await Promise.all([
        rm(rawOutputPath, { force: true }),
        rm(normalizedOutputPath, { force: true }),
      ]);

      try {
        const synthesized = resolved.mapping
          ? await this.ttsService.synthesizeWithMapping(
              request,
              resolved.mapping,
              normalizedOutputPath,
              rawOutputPath,
            )
          : await this.ttsService.synthesizePreview(
              request,
              normalizedOutputPath,
              rawOutputPath,
            );
        const fit = this.durationAnalyzer.classify(
          synthesized.audioDuration,
          allocation.availableDuration,
        );
        segments.push({
          status: "completed",
          sequence: dialogue.sequence,
          dialogueId: dialogue.dialogueId,
          shotId: dialogue.shotId,
          characterId: dialogue.characterId,
          characterName: dialogue.characterName,
          characterAssetId: dialogue.characterAssetId,
          speakerType: dialogue.speakerType,
          provider: "siliconflow",
          model: synthesized.model,
          voiceId: resolved.voiceId,
          voiceSource: resolved.source,
          targetLanguage: "en-US",
          translatedText: dialogue.translatedText,
          speed: 1,
          gain: 0,
          rawAudioPath: rawOutputPath,
          normalizedAudioPath: normalizedOutputPath,
          rawAudioSha256: await sha256(rawOutputPath),
          normalizedAudioSha256: await sha256(normalizedOutputPath),
          audioDuration: round(synthesized.audioDuration),
          ...allocation,
          ...fit,
          rawFfprobe: synthesized.rawAudio,
          ffprobe: synthesized.normalizedAudio,
          providerTraceId: synthesized.providerTraceId,
          requestParameters: synthesized.requestParameters,
          cacheKey,
          cacheHit: synthesized.cacheHit,
          retryCount: synthesized.retryCount,
          error: null,
          whisperxUsed: false,
          asrUsed: false,
          demucsUsed: false,
          warnings: synthesized.warnings,
        });
      } catch (error) {
        await Promise.all([
          rm(rawOutputPath, { force: true }),
          rm(normalizedOutputPath, { force: true }),
        ]);
        const structured =
          error instanceof StructuredTtsError ? error : null;
        segments.push({
          status: "failed",
          sequence: dialogue.sequence,
          dialogueId: dialogue.dialogueId,
          shotId: dialogue.shotId,
          characterId: dialogue.characterId,
          characterName: dialogue.characterName,
          characterAssetId: dialogue.characterAssetId,
          speakerType: dialogue.speakerType,
          provider: "siliconflow",
          model: SILICONFLOW_DEFAULT_MODEL,
          voiceId: resolved.voiceId,
          voiceSource: resolved.source,
          targetLanguage: "en-US",
          translatedText: dialogue.translatedText,
          speed: 1,
          gain: 0,
          rawAudioPath: null,
          normalizedAudioPath: null,
          rawAudioSha256: null,
          normalizedAudioSha256: null,
          audioDuration: null,
          ...allocation,
          durationDifference: null,
          durationRatio: null,
          fitStatus: null,
          rawFfprobe: null,
          ffprobe: null,
          providerTraceId: null,
          requestParameters: null,
          cacheKey,
          cacheHit: false,
          retryCount: structured?.retryCount ?? 0,
          error: {
            code: structured?.code ?? "PROVIDER_REQUEST_FAILED",
            message: safeErrorMessage(error),
            retryable: structured?.retryable ?? false,
          },
          whisperxUsed: false,
          asrUsed: false,
          demucsUsed: false,
          warnings: [],
        });
      }
    }

    const manifest: TtsSegmentManifest = {
      schemaVersion: "1.0",
      projectId: input.dialogues.projectId,
      episodeId: input.dialogues.episodeId,
      targetLanguage: "en-US",
      provider: "siliconflow",
      model: SILICONFLOW_DEFAULT_MODEL,
      generatedAt,
      inputDialogueCount: input.dialogues.dialogues.length,
      segments,
      summary: {
        completed: segments.filter(
          (segment) => segment.status === "completed",
        ).length,
        failed: segments.filter((segment) => segment.status === "failed")
          .length,
        cacheHits: segments.filter((segment) => segment.cacheHit).length,
        providerCalls: segments.filter(
          (segment) =>
            segment.status === "failed" || !segment.cacheHit,
        ).length,
        ffprobeVerified: segments.filter(
          (segment) =>
            segment.ffprobe?.codec === "pcm_s16le" &&
            segment.ffprobe.sampleRate === 48000 &&
            segment.ffprobe.channels === 1 &&
            segment.ffprobe.duration > 0,
        ).length,
      },
      warnings: segments
        .filter((segment) => segment.status === "failed")
        .map(
          (segment) =>
            `${segment.dialogueId}: ${segment.error?.code} ${segment.error?.message}`,
        ),
    };
    const fitReport = this.durationAnalyzer.report(
      input.dialogues.projectId,
      input.dialogues.episodeId,
      segments,
      generatedAt,
    );
    const files = await this.manifestService.write(
      input.outputDirectory,
      manifest,
      fitReport,
    );
    return { manifest, fitReport, ...files };
  }

  private validateInput(
    input: GenerateStructuredTtsSegmentsInput,
    catalogVoiceIds: Set<string>,
  ): void {
    const { dialogues, mapping, readiness } = input;
    if (!readiness.readyForPhase3B) {
      throw new StructuredTtsError(
        "INVALID_PARAMETER",
        "PHASE3B_READINESS.json does not allow Phase 3B.",
      );
    }
    if (
      readiness.primaryProvider !== "siliconflow" ||
      !readiness.providerAuthenticated ||
      !readiness.allMappingsManual ||
      !readiness.structuredTtsSkipsWhisperX ||
      !readiness.structuredTtsSkipsAsr ||
      !readiness.structuredTtsSkipsDemucs
    ) {
      throw new StructuredTtsError(
        "INVALID_PARAMETER",
        "Phase 3B readiness does not satisfy the structured TTS safety gates.",
      );
    }
    if (!this.provider.isConfigured()) {
      throw new StructuredTtsError(
        "PROVIDER_NOT_CONFIGURED",
        "SILICONFLOW_API_KEY is required before segment synthesis.",
      );
    }
    if (
      dialogues.projectId !== mapping.projectId ||
      dialogues.episodeId !== mapping.episodeId
    ) {
      throw new StructuredTtsError(
        "INVALID_PARAMETER",
        "Dialogue and voice mapping projectId/episodeId do not match.",
      );
    }
    if (
      dialogues.targetLanguage !== "en-US" ||
      mapping.targetLanguage !== "en-US" ||
      mapping.provider !== "siliconflow"
    ) {
      throw new StructuredTtsError(
        "VOICE_LOCALE_MISMATCH",
        "Phase 3B requires an en-US SiliconFlow mapping.",
      );
    }
    const expectedCount = input.expectedDialogueCount ?? 18;
    if (dialogues.dialogues.length !== expectedCount) {
      throw new StructuredTtsError(
        "INVALID_PARAMETER",
        `Expected ${expectedCount} dialogues, received ${dialogues.dialogues.length}.`,
      );
    }
    const ids = dialogues.dialogues.map((dialogue) => dialogue.dialogueId);
    if (new Set(ids).size !== ids.length) {
      throw new StructuredTtsError(
        "INVALID_PARAMETER",
        "Dialogue IDs must be unique.",
      );
    }
    if (
      dialogues.dialogues.some(
        (dialogue) =>
          dialogue.projectId !== dialogues.projectId ||
          dialogue.episodeId !== dialogues.episodeId ||
          dialogue.targetLanguage !== "en-US" ||
          !dialogue.translatedText.trim(),
      )
    ) {
      throw new StructuredTtsError(
        "INVALID_PARAMETER",
        "Every dialogue must match the project/episode, target en-US, and contain translatedText.",
      );
    }

    const requiredCharacterIds = new Set(
      dialogues.dialogues
        .filter((dialogue) => dialogue.speakerType === "character")
        .map((dialogue) => dialogue.characterId),
    );
    if (requiredCharacterIds.has(null)) {
      throw new StructuredTtsError(
        "INVALID_PARAMETER",
        "Character dialogue is missing its root characterId.",
      );
    }
    for (const characterId of requiredCharacterIds) {
      const mappingEntry = mapping.mappings.find(
        (candidate) => candidate.characterId === characterId,
      );
      if (!mappingEntry?.enabled) {
        throw new StructuredTtsError(
          "MAPPING_DISABLED",
          `Character ${characterId} does not have an enabled mapping.`,
        );
      }
      if (mappingEntry.source !== "manual") {
        throw new StructuredTtsError(
          "MAPPING_NOT_MANUAL",
          `Character ${characterId} mapping is not manual.`,
        );
      }
      if (
        mappingEntry.provider !== "siliconflow" ||
        mappingEntry.targetLanguage !== "en-US" ||
        !catalogVoiceIds.has(mappingEntry.voiceId)
      ) {
        throw new StructuredTtsError(
          "VOICE_NOT_FOUND",
          `Character ${characterId} voice is not in the validated SiliconFlow catalog.`,
        );
      }
    }

    const requiredFallbacks: Array<{
      present: boolean;
      voiceId: string | null;
      label: string;
    }> = [
      {
        present: dialogues.dialogues.some(
          (dialogue) => dialogue.speakerType === "group",
        ),
        voiceId: mapping.fallbacks.groupVoiceId,
        label: "group",
      },
      {
        present: dialogues.dialogues.some(
          (dialogue) => dialogue.speakerType === "narrator",
        ),
        voiceId: mapping.fallbacks.narratorVoiceId,
        label: "narrator",
      },
      {
        present: dialogues.dialogues.some(
          (dialogue) => dialogue.speakerType === "unknown",
        ),
        voiceId: mapping.fallbacks.unknownVoiceId,
        label: "unknown",
      },
    ];
    for (const fallback of requiredFallbacks.filter((item) => item.present)) {
      if (!fallback.voiceId) {
        throw new StructuredTtsError(
          "VOICE_NOT_FOUND",
          `No explicit ${fallback.label} fallback is configured.`,
        );
      }
      if (!catalogVoiceIds.has(fallback.voiceId)) {
        throw new StructuredTtsError(
          "VOICE_NOT_FOUND",
          `${fallback.label} fallback voice is not in the validated SiliconFlow catalog.`,
        );
      }
      if (
        fallback.label === "group" &&
        !readiness.groupFallbackEnabled
      ) {
        throw new StructuredTtsError(
          "MAPPING_NOT_MANUAL",
          "The group fallback is not manually confirmed.",
        );
      }
    }
  }

  private resolveVoice(
    dialogue: MediaTimedDialogueDocument["dialogues"][number],
    mapping: CharacterVoiceMappingDocument,
  ): ResolvedVoice {
    if (dialogue.speakerType === "character") {
      const entry = mapping.mappings.find(
        (candidate) => candidate.characterId === dialogue.characterId,
      );
      if (!entry) {
        throw new StructuredTtsError(
          "VOICE_NOT_FOUND",
          `No root-character mapping exists for ${dialogue.dialogueId}.`,
        );
      }
      return { voiceId: entry.voiceId, source: "character", mapping: entry };
    }
    if (dialogue.speakerType === "group") {
      return {
        voiceId: mapping.fallbacks.groupVoiceId as string,
        source: "group-fallback",
        mapping: null,
      };
    }
    if (dialogue.speakerType === "narrator") {
      return {
        voiceId: mapping.fallbacks.narratorVoiceId as string,
        source: "narrator-fallback",
        mapping: null,
      };
    }
    return {
      voiceId: mapping.fallbacks.unknownVoiceId as string,
      source: "unknown-fallback",
      mapping: null,
    };
  }

  private missingAllocation(
    dialogue: MediaTimedDialogueDocument["dialogues"][number],
  ): DialogueTimingAllocation {
    return {
      mediaShotStart: dialogue.mediaShotStart,
      mediaShotEnd: dialogue.mediaShotEnd,
      allocatedDialogueStart: null,
      allocatedDialogueEnd: null,
      availableDuration: null,
    };
  }
}
