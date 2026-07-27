import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import {
  access,
  mkdtemp,
  readFile,
  writeFile,
} from "node:fs/promises";
import type { MediaTimedDialogueDocument } from "../media/types";
import type { StructuredTtsProvider } from "./StructuredTtsProvider";
import { StructuredTtsError } from "./StructuredTtsProvider";
import StructuredTtsSegmentService from "./StructuredTtsSegmentService";
import type {
  Phase3bReadinessDocument,
  ProductionVoiceCatalogEntry,
  StructuredTtsRequest,
  StructuredTtsResult,
} from "./types";
import type {
  CharacterVoiceMapping,
  CharacterVoiceMappingDocument,
} from "../voice/types";

const voices = {
  11: "FunAudioLLM/CosyVoice2-0.5B:alex",
  12: "FunAudioLLM/CosyVoice2-0.5B:bella",
  13: "FunAudioLLM/CosyVoice2-0.5B:charles",
  group: "FunAudioLLM/CosyVoice2-0.5B:david",
} as const;

function catalogVoice(voiceId: string): ProductionVoiceCatalogEntry {
  return {
    provider: "siliconflow",
    voiceId,
    displayName: voiceId.split(":").at(-1) ?? voiceId,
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
      providerRequestFormat: "wav/44100Hz",
    },
    availability: "available",
    productionApproved: false,
    source: "provider-preset",
    localeCapability: "needs-real-preview-validation",
    licenseNotes: "test",
  };
}

function provider(
  configured = true,
): Pick<
  StructuredTtsProvider,
  "id" | "defaultModel" | "isConfigured" | "listVoices"
> {
  return {
    id: "siliconflow",
    defaultModel: "FunAudioLLM/CosyVoice2-0.5B",
    isConfigured: () => configured,
    listVoices: async () =>
      Object.values(voices).map((voiceId) => catalogVoice(voiceId)),
  };
}

function readiness(): Phase3bReadinessDocument {
  return {
    schemaVersion: "1.0",
    providerAvailable: true,
    primaryProvider: "siliconflow",
    providerAuthenticated: true,
    ffmpegAvailable: true,
    ffprobeAvailable: true,
    voiceCatalogCount: 8,
    enabledCharacterMappings: 3,
    requiredCharacterMappings: 3,
    groupFallbackEnabled: true,
    allMappingsManual: true,
    previewFormatVerified: true,
    requiredPreviewRoles: 4,
    rolesWithTwoPreviews: 4,
    successfulPresetVoices: 8,
    requiredSuccessfulPresetVoices: 4,
    englishCapabilityValidated: true,
    structuredTtsSkipsWhisperX: true,
    structuredTtsSkipsAsr: true,
    structuredTtsSkipsDemucs: true,
    readyForPhase3B: true,
    blockers: [],
  };
}

function mapping(): CharacterVoiceMappingDocument {
  const entry = (
    characterId: 11 | 12 | 13,
    characterName: string,
  ): CharacterVoiceMapping => ({
    characterId,
    characterName,
    voiceId: voices[characterId],
    provider: "siliconflow",
    targetLanguage: "en-US",
    enabled: true,
    style: null,
    speakingRate: null,
    pitch: null,
    source: "manual",
  });
  return {
    schemaVersion: "1.0",
    projectId: 1784962505637,
    episodeId: 2,
    targetLanguage: "en-US",
    provider: "siliconflow",
    mappings: [
      entry(11, "林寒"),
      entry(12, "苏瑶"),
      entry(13, "护卫首领"),
    ],
    fallbacks: {
      narratorVoiceId: null,
      groupVoiceId: voices.group,
      unknownVoiceId: null,
    },
    warnings: [],
  };
}

function dialogues(): MediaTimedDialogueDocument {
  const names = new Map<number, string>([
    [11, "林寒"],
    [12, "苏瑶"],
    [13, "护卫首领"],
  ]);
  const entries = Array.from({ length: 18 }, (_, index) => {
    const sequence = index + 1;
    const isGroup = sequence === 14;
    const characterId = isGroup
      ? null
      : ([11, 12, 13] as const)[index % 3];
    const start = index * 5;
    return {
      dialogueId: `tf:1784962505637:2:${100 + index}:1`,
      sequence,
      projectId: 1784962505637,
      episodeId: 2,
      shotId: 100 + index,
      shotIndex: sequence,
      trackId: 1000 + index,
      lineIndexInShot: 1,
      speakerName: isGroup ? "众护卫" : (names.get(characterId ?? 0) ?? ""),
      speakerType: isGroup ? ("group" as const) : ("character" as const),
      characterId,
      characterAssetId:
        sequence === 15 ? 18 : characterId,
      characterName: isGroup ? null : (names.get(characterId ?? 0) ?? null),
      dialogueType: "dialogue" as const,
      sourceText: `source ${sequence}`,
      emotion: null,
      sceneAssets: [],
      shotDuration: 5,
      startTime: null,
      endTime: null,
      duration: null,
      timingSource: "missing" as const,
      sourceReferences: [],
      targetLanguage: "en-US",
      translatedText: `English dialogue number ${sequence}.`,
      mediaShotStart: start,
      mediaShotEnd: start + 5,
      mediaShotDuration: 5,
      mediaTimingMode: "shot-media-boundary" as const,
      mediaTimingSource: "selected-media-probed" as const,
      mediaExact: false as const,
    };
  });
  return {
    schemaVersion: "1.0",
    provider: "toonflow-structured-script",
    projectId: 1784962505637,
    projectName: "test",
    episodeId: 2,
    episodeName: "test",
    sourceLanguage: "zh-CN",
    timingMode: "none",
    createdAt: "2026-01-01T00:00:00.000Z",
    shots: [],
    coverage: {
      totalShots: 18,
      dialogueCount: 18,
      parsedDialogueCount: 18,
      resolvedSpeakerCount: 17,
      unresolvedSpeakerCount: 1,
      speakerResolutionRate: 17 / 18,
      scriptDialogueCount: 18,
      scriptOnlyDialogueCount: 0,
      storyboardOnlyDialogueCount: 0,
      warningCount: 0,
    },
    warnings: [],
    translationProvider: "toonflow-text-model",
    translationModel: "test",
    targetLanguage: "en-US",
    translatedAt: "2026-01-01T00:00:00.000Z",
    mediaTimingMode: "shot-media-boundary",
    mediaTimingSource: "selected-media-probed",
    mediaExact: false,
    dialogues: entries,
    mediaWarnings: [],
  };
}

class FakeSynthesizer {
  calls: StructuredTtsRequest[] = [];

  constructor(private readonly failDialogueId: string | null = null) {}

  async synthesizePreview(
    request: StructuredTtsRequest,
    outputPath: string,
    rawOutputPath = `${outputPath}.raw.wav`,
  ): Promise<StructuredTtsResult> {
    return this.synthesize(request, outputPath, rawOutputPath);
  }

  async synthesizeWithMapping(
    request: StructuredTtsRequest,
    _mapping: CharacterVoiceMapping,
    outputPath: string,
    rawOutputPath = `${outputPath}.raw.wav`,
  ): Promise<StructuredTtsResult> {
    return this.synthesize(request, outputPath, rawOutputPath);
  }

  private async synthesize(
    request: StructuredTtsRequest,
    outputPath: string,
    rawOutputPath: string,
  ): Promise<StructuredTtsResult> {
    this.calls.push(request);
    if (request.dialogueId === this.failDialogueId) {
      throw new StructuredTtsError(
        "PROVIDER_REQUEST_FAILED",
        "diagnosable provider failure",
        true,
        500,
        2,
      );
    }
    await Promise.all([
      writeFile(rawOutputPath, Buffer.alloc(64, 1)),
      writeFile(outputPath, Buffer.alloc(64, 2)),
    ]);
    const probe = {
      formatName: "wav",
      codec: "pcm_s16le",
      sampleRate: 48000,
      channels: 1,
      duration: 4,
    };
    return {
      dialogueId: request.dialogueId,
      provider: "siliconflow",
      voiceId: request.voiceId,
      outputPath,
      rawOutputPath,
      audioDuration: 4,
      sampleRate: 48000,
      channels: 1,
      codec: "pcm_s16le",
      warnings: [],
      model: "FunAudioLLM/CosyVoice2-0.5B",
      rawAudio: { ...probe, sampleRate: 44100 },
      normalizedAudio: probe,
      providerTraceId: "trace-test",
      requestParameters: {
        provider: "siliconflow",
        model: "FunAudioLLM/CosyVoice2-0.5B",
        input: request.text,
        voice: request.voiceId,
        response_format: "wav",
        sample_rate: 44100,
        speed: 1,
        gain: 0,
        stream: false,
      },
      cacheHit: false,
      retryCount: 0,
    };
  }
}

test("18 segments preserve order, root mappings, derived voice, and group fallback", async () => {
  const outputDirectory = await mkdtemp(
    path.join(os.tmpdir(), "tts-segments-"),
  );
  const synthesizer = new FakeSynthesizer();
  const result = await new StructuredTtsSegmentService(
    provider(),
    synthesizer,
  ).generate({
    dialogues: dialogues(),
    mapping: mapping(),
    readiness: readiness(),
    outputDirectory,
    expectedDialogueCount: 18,
  });
  assert.equal(result.manifest.summary.completed, 18);
  assert.equal(result.manifest.summary.failed, 0);
  assert.deepEqual(
    result.manifest.segments.map((segment) => segment.dialogueId),
    dialogues().dialogues.map((dialogue) => dialogue.dialogueId),
  );
  assert.match(
    result.manifest.segments[0].normalizedAudioPath ?? "",
    /001_tf-1784962505637-2-100-1\.wav$/u,
  );
  const derived = result.manifest.segments[14];
  assert.equal(derived.characterAssetId, 18);
  assert.equal(derived.characterId, 13);
  assert.equal(derived.voiceId, voices[13]);
  const group = result.manifest.segments[13];
  assert.equal(group.voiceSource, "group-fallback");
  assert.equal(group.voiceId, voices.group);
  assert.ok(
    result.manifest.segments.every(
      (segment) =>
        segment.ffprobe?.codec === "pcm_s16le" &&
        segment.ffprobe.sampleRate === 48000 &&
        segment.ffprobe.channels === 1,
    ),
  );
});

test("production gates reject duplicate IDs, empty text, invalid mappings, and unknown fallback", async () => {
  const cases: Array<{
    name: string;
    mutate: (
      document: MediaTimedDialogueDocument,
      map: CharacterVoiceMappingDocument,
    ) => void;
    code: string;
  }> = [
    {
      name: "duplicate",
      mutate: (document) => {
        document.dialogues[1].dialogueId =
          document.dialogues[0].dialogueId;
      },
      code: "INVALID_PARAMETER",
    },
    {
      name: "empty",
      mutate: (document) => {
        document.dialogues[0].translatedText = " ";
      },
      code: "INVALID_PARAMETER",
    },
    {
      name: "disabled",
      mutate: (_document, map) => {
        map.mappings[0].enabled = false;
      },
      code: "MAPPING_DISABLED",
    },
    {
      name: "suggested",
      mutate: (_document, map) => {
        map.mappings[0].source = "suggested";
      },
      code: "MAPPING_NOT_MANUAL",
    },
    {
      name: "voice",
      mutate: (_document, map) => {
        map.mappings[0].voiceId = "not-in-catalog";
      },
      code: "VOICE_NOT_FOUND",
    },
    {
      name: "unknown",
      mutate: (document) => {
        document.dialogues[0].speakerType = "unknown";
        document.dialogues[0].characterId = null;
      },
      code: "VOICE_NOT_FOUND",
    },
  ];
  for (const item of cases) {
    const document = dialogues();
    const map = mapping();
    item.mutate(document, map);
    const service = new StructuredTtsSegmentService(
      provider(),
      new FakeSynthesizer(),
    );
    await assert.rejects(
      service.generate({
        dialogues: document,
        mapping: map,
        readiness: readiness(),
        outputDirectory: path.join(os.tmpdir(), `gate-${item.name}`),
        expectedDialogueCount: 18,
      }),
      (caught: unknown) =>
        caught instanceof StructuredTtsError &&
        caught.code === item.code,
      item.name,
    );
  }
});

test("one provider failure is recorded without a fake WAV or leaked key", async () => {
  const outputDirectory = await mkdtemp(
    path.join(os.tmpdir(), "tts-segment-failure-"),
  );
  const document = dialogues();
  const failedId = document.dialogues[3].dialogueId;
  const previousKey = process.env.SILICONFLOW_API_KEY;
  process.env.SILICONFLOW_API_KEY = "test-secret-must-not-leak";
  try {
    const result = await new StructuredTtsSegmentService(
      provider(),
      new FakeSynthesizer(failedId),
    ).generate({
      dialogues: document,
      mapping: mapping(),
      readiness: readiness(),
      outputDirectory,
      expectedDialogueCount: 18,
    });
    assert.equal(result.manifest.summary.completed, 17);
    assert.equal(result.manifest.summary.failed, 1);
    const failure = result.manifest.segments.find(
      (segment) => segment.dialogueId === failedId,
    );
    assert.equal(failure?.normalizedAudioPath, null);
    assert.equal(failure?.rawAudioPath, null);
    assert.equal(failure?.retryCount, 2);
    const expectedPath = path.join(
      outputDirectory,
      "normalized",
      "004_tf-1784962505637-2-103-1.wav",
    );
    await assert.rejects(access(expectedPath));
    const manifestJson = await readFile(result.manifestFile, "utf8");
    assert.doesNotMatch(manifestJson, /test-secret-must-not-leak/u);
    assert.match(manifestJson, /diagnosable provider failure/u);
  } finally {
    if (previousKey === undefined) {
      delete process.env.SILICONFLOW_API_KEY;
    } else {
      process.env.SILICONFLOW_API_KEY = previousKey;
    }
  }
});

test("segment source does not import or invoke ASR, WhisperX, or Demucs", async () => {
  const source = await readFile(
    path.resolve(
      "src/services/localization/tts/StructuredTtsSegmentService.ts",
    ),
    "utf8",
  );
  assert.doesNotMatch(
    source,
    /(?:from|import|require|execFile)[^\n]*(?:whisperx|demucs|\/asr)/iu,
  );
});
