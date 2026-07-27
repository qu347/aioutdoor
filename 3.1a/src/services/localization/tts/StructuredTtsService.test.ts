import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { CharacterVoiceMapping } from "../voice/types";
import type { StructuredTtsProvider } from "./StructuredTtsProvider";
import { StructuredTtsError } from "./StructuredTtsProvider";
import StructuredTtsService from "./StructuredTtsService";

function request() {
  return {
    dialogueId: "dialogue-1",
    text: "A production test line.",
    targetLanguage: "en-US" as const,
    voiceId: "en-US-TestNeural",
    style: null,
    speakingRate: null,
    pitch: null,
  };
}

function mapping(
  overrides: Partial<CharacterVoiceMapping> = {},
): CharacterVoiceMapping {
  return {
    characterId: 11,
    characterName: "Character",
    provider: "azure-speech",
    voiceId: "en-US-TestNeural",
    targetLanguage: "en-US",
    enabled: true,
    style: null,
    speakingRate: null,
    pitch: null,
    source: "manual",
    ...overrides,
  };
}

test("disabled and suggested mappings cannot enter production synthesis", async () => {
  const provider: StructuredTtsProvider = {
    id: "azure-speech",
    defaultModel: "azure-neural-tts",
    isConfigured: () => true,
    listVoices: async () => [],
    synthesize: async () => {
      throw new Error("must not be called");
    },
  };
  const service = new StructuredTtsService(provider);
  await assert.rejects(
    service.synthesizeWithMapping(
      request(),
      mapping({ enabled: false }),
      "disabled.wav",
    ),
    (error: unknown) =>
      error instanceof StructuredTtsError &&
      error.code === "MAPPING_DISABLED",
  );
  await assert.rejects(
    service.synthesizeWithMapping(
      request(),
      mapping({ source: "suggested" }),
      "suggested.wav",
    ),
    (error: unknown) =>
      error instanceof StructuredTtsError &&
      error.code === "MAPPING_NOT_MANUAL",
  );
});

test("cache key covers provider, model, text, voice, speed, gain, and format", () => {
  const base = request();
  const baseline = StructuredTtsService.cacheKey("azure-speech", base);
  const variants = [
    { ...base, text: "Different" },
    { ...base, voiceId: "en-US-OtherNeural" },
    { ...base, targetLanguage: "en-US" as const, style: "cheerful" },
    { ...base, speakingRate: 1.1 },
    { ...base, pitch: 1 },
    { ...base, model: "other-model" },
    { ...base, gain: 1 },
    { ...base, responseFormat: "pcm" as const },
  ];
  for (const variant of variants) {
    assert.notEqual(
      StructuredTtsService.cacheKey("azure-speech", variant),
      baseline,
    );
  }
  assert.notEqual(
    StructuredTtsService.cacheKey("other-provider", base),
    baseline,
  );
});

test("valid cached PCM WAV is reused without a second provider call", async () => {
  const directory = await mkdtemp(
    path.join(os.tmpdir(), "structured-tts-test-"),
  );
  let synthesisCalls = 0;
  const provider: StructuredTtsProvider = {
    id: "azure-speech",
    defaultModel: "azure-neural-tts",
    isConfigured: () => true,
    listVoices: async () => [],
    synthesize: async (_request, outputPath) => {
      synthesisCalls += 1;
      await writeFile(outputPath, Buffer.alloc(64, 1));
      return {
        provider: "azure-speech",
        model: "azure-neural-tts",
        rawOutputPath: outputPath,
        traceId: "trace-id",
        requestParameters: {
          provider: "azure-speech",
          model: "azure-neural-tts",
          input: "A production test line.",
          voice: "en-US-TestNeural",
          response_format: "wav",
          sample_rate: 48000,
          speed: 1,
          gain: 0,
          stream: false,
        },
      };
    },
  };
  const verifier = {
    inspect: async () => ({
      formatName: "wav",
      codec: "pcm_s16le",
      sampleRate: 48000,
      channels: 1,
      duration: 4,
    }),
    probe: async () => ({
      formatName: "wav",
      codec: "pcm_s16le",
      sampleRate: 48000,
      channels: 1,
      duration: 4,
    }),
  };
  const normalizer = {
    normalize: async (inputPath: string, outputPath: string) => {
      await writeFile(outputPath, await readFile(inputPath));
      return {
        raw: await verifier.inspect(),
        normalized: await verifier.probe(),
      };
    },
  };
  const service = new StructuredTtsService(
    provider,
    verifier,
    normalizer,
    path.join(directory, "cache"),
  );
  const first = await service.synthesizePreview(
    request(),
    path.join(directory, "first.wav"),
  );
  const second = await service.synthesizePreview(
    request(),
    path.join(directory, "second.wav"),
  );
  assert.equal(synthesisCalls, 1);
  assert.deepEqual(first.warnings, []);
  assert.deepEqual(second.warnings, ["CACHE_HIT"]);
  assert.equal((await readFile(path.join(directory, "second.wav"))).length, 64);
});

test("Structured TTS source does not import WhisperX, ASR, or Demucs", async () => {
  const source = await readFile(
    path.resolve(
      "src/services/localization/tts/StructuredTtsService.ts",
    ),
    "utf8",
  );
  assert.doesNotMatch(source, /whisperx/iu);
  assert.doesNotMatch(source, /demucs/iu);
  assert.doesNotMatch(source, /from [^;]*asr/iu);
});
