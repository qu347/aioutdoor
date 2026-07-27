import test from "node:test";
import assert from "node:assert/strict";
import type { CharacterVoiceMappingDocument } from "../voice/types";
import Phase3bReadinessService from "./Phase3bReadinessService";
import type {
  ProductionVoiceCatalogDocument,
  ProductionVoicePreviewResult,
} from "./types";

const catalog: ProductionVoiceCatalogDocument = {
  schemaVersion: "1.0",
  provider: "siliconflow",
  targetLanguage: "en-US",
  providerAvailable: true,
  fetchedFromProvider: true,
  providerAuthenticated: true,
  model: "FunAudioLLM/CosyVoice2-0.5B",
  voices: ["voice-11", "voice-12", "voice-13", "group-voice"].map(
    (voiceId) => ({
      provider: "siliconflow",
      voiceId,
      displayName: voiceId,
      locale: "en-US",
      genderMetadata: "unknown",
      styleCapability: true,
      supportedStyles: [],
      ssmlCapability: false,
      rateCapability: true,
      pitchCapability: false,
      outputFormat: {
        container: "wav",
        codec: "pcm_s16le",
        sampleRate: 48000,
        channels: 1,
        providerRequestFormat: "wav/44100",
      },
      availability: "available",
      productionApproved: false,
      source: "provider-preset",
      localeCapability: "needs-real-preview-validation",
      licenseNotes: "test",
    }),
  ),
  requirements: {
    maleCandidates: 2,
    femaleCandidates: 2,
    groupFallbackCandidates: 5,
    satisfied: true,
  },
  warnings: [],
};

function mapping(
  source: "manual" | "suggested",
  enabled: boolean,
): CharacterVoiceMappingDocument {
  return {
    schemaVersion: "1.0",
    projectId: 1784962505637,
    episodeId: 2,
    targetLanguage: "en-US",
    provider: "siliconflow",
    mappings: [11, 12, 13].map((characterId) => ({
      characterId,
      characterName: `Character ${characterId}`,
      voiceId: `voice-${characterId}`,
      provider: "siliconflow",
      targetLanguage: "en-US",
      enabled,
      style: null,
      speakingRate: null,
      pitch: null,
      source,
    })),
    fallbacks: {
      narratorVoiceId: null,
      groupVoiceId: "group-voice",
      unknownVoiceId: null,
    },
    warnings: [],
  };
}

function preview(castingKey: string, index: number): ProductionVoicePreviewResult {
  return {
    status: "completed",
    projectId: 1784962505637,
    episodeId: 2,
    castingKey,
    characterId: null,
    characterName: castingKey,
    dialogueId: `${castingKey}-${index}`,
    originalText: "原文",
    text: "English line",
    provider: "siliconflow",
    voiceId: `${castingKey}-voice-${index}`,
    targetLanguage: "en-US",
    outputPath: `${castingKey}-${index}.wav`,
    rawOutputPath: `${castingKey}-${index}.raw.wav`,
    parameters: {
      model: "FunAudioLLM/CosyVoice2-0.5B",
      style: null,
      speed: 1,
      gain: 0,
      responseFormat: "wav",
      requestedSampleRate: 44100,
      pitch: null,
    },
    rawFfprobe: {
      formatName: "wav",
      codec: "pcm_s16le",
      sampleRate: 44100,
      channels: 1,
      duration: 4,
    },
    normalizedFfprobe: {
      formatName: "wav",
      codec: "pcm_s16le",
      sampleRate: 48000,
      channels: 1,
      duration: 4,
    },
    providerTraceId: "trace",
    requestParameters: null,
    englishEvaluation: {
      status: "pass",
      pronunciation: "pass",
      personNames: "pass",
      numbersAndPunctuation: "pass",
      longSentence: "pass",
      emotionPrompt: "pass",
      truncated: false,
      notes: [],
    },
    errorCode: null,
    errorMessage: null,
    warnings: [],
    whisperxUsed: false,
    asrUsed: false,
    demucsUsed: false,
  };
}

test("suggested mappings and unconfirmed group fallback block Phase 3B", () => {
  const result = new Phase3bReadinessService().evaluate({
    providerAvailable: true,
    providerAuthenticated: true,
    englishCapabilityValidated: true,
    ffmpegAvailable: true,
    ffprobeAvailable: true,
    catalog,
    mapping: mapping("suggested", false),
    requiredCharacterIds: [11, 12, 13],
    requiredPreviewKeys: ["character-11", "character-12", "character-13", "group"],
    groupFallbackManuallyConfirmed: false,
    previews: [],
  });
  assert.equal(result.readyForPhase3B, false);
  assert.equal(result.enabledCharacterMappings, 0);
  assert.equal(result.allMappingsManual, false);
  assert.equal(result.groupFallbackEnabled, false);
  assert.ok(result.blockers.some((item) => item.includes("group fallback")));
});

test("readiness becomes true only after all manual mappings and previews pass", () => {
  const keys = ["character-11", "character-12", "character-13", "group"];
  const previews = keys.flatMap((key) => [preview(key, 1), preview(key, 2)]);
  const result = new Phase3bReadinessService().evaluate({
    providerAvailable: true,
    providerAuthenticated: true,
    englishCapabilityValidated: true,
    ffmpegAvailable: true,
    ffprobeAvailable: true,
    catalog,
    mapping: mapping("manual", true),
    requiredCharacterIds: [11, 12, 13],
    requiredPreviewKeys: keys,
    groupFallbackManuallyConfirmed: true,
    previews,
  });
  assert.equal(result.readyForPhase3B, true);
  assert.equal(result.previewFormatVerified, true);
  assert.deepEqual(result.blockers, []);
});
