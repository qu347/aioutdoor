import type { CharacterVoiceMappingDocument } from "@/services/localization/voice/types";
import type {
  Phase3bReadinessDocument,
  ProductionVoiceCatalogDocument,
  ProductionVoicePreviewResult,
} from "@/services/localization/tts/types";

export interface Phase3bReadinessInput {
  providerAvailable: boolean;
  providerAuthenticated: boolean;
  englishCapabilityValidated: boolean;
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  catalog: ProductionVoiceCatalogDocument;
  mapping: CharacterVoiceMappingDocument;
  requiredCharacterIds: number[];
  requiredPreviewKeys: string[];
  groupFallbackManuallyConfirmed: boolean;
  previews: ProductionVoicePreviewResult[];
}

export default class Phase3bReadinessService {
  evaluate(input: Phase3bReadinessInput): Phase3bReadinessDocument {
    const requiredMappings = input.requiredCharacterIds.map((characterId) =>
      input.mapping.mappings.find(
        (mapping) => mapping.characterId === characterId,
      ),
    );
    const enabledCharacterMappings = requiredMappings.filter(
      (mapping) => mapping?.enabled === true,
    ).length;
    const allMappingsManual = requiredMappings.every(
      (mapping) =>
        mapping?.enabled === true &&
        mapping.source === "manual" &&
        mapping.provider === "siliconflow" &&
        mapping.voiceId.trim().length > 0 &&
        input.catalog.voices.some(
          (voice) => voice.voiceId === mapping.voiceId,
        ),
    );
    const groupFallbackEnabled = Boolean(
      input.mapping.fallbacks.groupVoiceId &&
        input.groupFallbackManuallyConfirmed &&
        input.catalog.voices.some(
          (voice) =>
            voice.voiceId === input.mapping.fallbacks.groupVoiceId,
        ),
    );
    const completedByRole = new Map<string, number>();
    const successfulVoiceIds = new Set<string>();
    for (const preview of input.previews) {
      if (
        preview.status !== "completed" ||
        preview.normalizedFfprobe?.formatName.split(",").includes("wav") !==
          true ||
        preview.normalizedFfprobe.codec !== "pcm_s16le" ||
        preview.normalizedFfprobe.sampleRate !== 48000 ||
        preview.normalizedFfprobe.channels !== 1 ||
        preview.normalizedFfprobe.duration <= 0
      ) {
        continue;
      }
      successfulVoiceIds.add(preview.voiceId);
      completedByRole.set(
        preview.castingKey,
        (completedByRole.get(preview.castingKey) ?? 0) + 1,
      );
    }
    const rolesWithTwoPreviews = input.requiredPreviewKeys.filter(
      (key) => (completedByRole.get(key) ?? 0) >= 2,
    ).length;
    const previewFormatVerified =
      rolesWithTwoPreviews === input.requiredPreviewKeys.length;
    const blockers: string[] = [];
    if (!input.providerAvailable) {
      blockers.push(
        "SILICONFLOW_API_KEY is not configured in the current process.",
      );
    }
    if (!input.providerAuthenticated) {
      blockers.push(
        "SiliconFlow has not completed a real authenticated synthesis request.",
      );
    }
    if (!input.ffmpegAvailable || !input.ffprobeAvailable) {
      blockers.push("FFmpeg and ffprobe must both be executable.");
    }
    if (!input.catalog.requirements.satisfied) {
      blockers.push(
        "The SiliconFlow preset catalog does not meet the minimum casting candidate count.",
      );
    }
    if (successfulVoiceIds.size < 4) {
      blockers.push(
        "At least four distinct SiliconFlow preset voices must synthesize successfully.",
      );
    }
    if (!input.englishCapabilityValidated) {
      blockers.push(
        "English pronunciation, names, numbers/punctuation, long sentences, emotion, and truncation require real human preview validation.",
      );
    }
    if (enabledCharacterMappings !== input.requiredCharacterIds.length) {
      blockers.push(
        "All three required character mappings must be enabled after manual confirmation.",
      );
    }
    if (!allMappingsManual) {
      blockers.push(
        "All required character mappings must use source=manual.",
      );
    }
    if (!groupFallbackEnabled) {
      blockers.push("The group fallback has not been manually confirmed.");
    }
    if (!previewFormatVerified) {
      blockers.push(
        "Each required casting role needs at least two ffprobe-verified 48 kHz mono PCM WAV previews.",
      );
    }
    return {
      schemaVersion: "1.0",
      providerAvailable: input.providerAvailable,
      primaryProvider: "siliconflow",
      providerAuthenticated: input.providerAuthenticated,
      ffmpegAvailable: input.ffmpegAvailable,
      ffprobeAvailable: input.ffprobeAvailable,
      voiceCatalogCount: input.catalog.voices.length,
      enabledCharacterMappings,
      requiredCharacterMappings: input.requiredCharacterIds.length,
      groupFallbackEnabled,
      allMappingsManual,
      previewFormatVerified,
      requiredPreviewRoles: input.requiredPreviewKeys.length,
      rolesWithTwoPreviews,
      successfulPresetVoices: successfulVoiceIds.size,
      requiredSuccessfulPresetVoices: 4,
      englishCapabilityValidated: input.englishCapabilityValidated,
      structuredTtsSkipsWhisperX: true,
      structuredTtsSkipsAsr: true,
      structuredTtsSkipsDemucs: true,
      readyForPhase3B: blockers.length === 0,
      blockers,
    };
  }
}
