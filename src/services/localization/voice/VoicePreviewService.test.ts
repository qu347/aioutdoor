import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import VoicePreviewService from "./VoicePreviewService";
import type {
  VoiceCatalogDocument,
  VoicePreviewRequest,
} from "./types";

const catalog: VoiceCatalogDocument = {
  schemaVersion: "1.0",
  targetLanguage: "en-US",
  voices: [
    {
      provider: "windows-sapi",
      voiceId: "Test Voice",
      displayName: "Test Voice",
      locale: "en-US",
      genderMetadata: "unknown",
      styleCapability: [],
      ssmlCapability: false,
      sampleRate: 22050,
      availability: "available",
      licenseNotes: "test",
    },
  ],
  warnings: [],
};

async function request(): Promise<VoicePreviewRequest> {
  const directory = await mkdtemp(
    path.join(os.tmpdir(), "toonflow-voice-preview-"),
  );
  return {
    projectId: 1,
    episodeId: 2,
    characterId: 10,
    characterName: "Hero",
    dialogueId: "d1",
    text: "This is a short preview sentence.",
    provider: "windows-sapi",
    voiceId: "Test Voice",
    targetLanguage: "en-US",
    outputFile: path.join(directory, "preview.wav"),
    style: null,
    speakingRate: null,
    pitch: null,
  };
}

test("voice preview does not invoke WhisperX or ASR", async () => {
  const commands: string[] = [];
  const source = await request();
  const service = new VoicePreviewService(
    { async list() { return catalog; } },
    async (executable, args) => {
      commands.push([executable, ...args].join(" "));
      await writeFile(source.outputFile, "test");
      return { stdout: "", stderr: "" };
    },
    async (executable, args) => {
      commands.push([executable, ...args].join(" "));
      return {
        stdout: JSON.stringify({
          format: { duration: "4.2" },
          streams: [
            {
              codec_type: "audio",
              codec_name: "pcm_s16le",
              sample_rate: "22050",
              channels: 1,
            },
          ],
        }),
        stderr: "",
      };
    },
    "ffprobe",
  );
  const result = await service.create(source);
  assert.equal(result.status, "completed");
  assert.equal(result.duration, 4.2);
  assert.equal(result.whisperxUsed, false);
  assert.equal(result.asrUsed, false);
  assert.doesNotMatch(commands.join(" "), /whisper|asr/iu);
});

test("provider failure remains diagnosable", async () => {
  const source = await request();
  const service = new VoicePreviewService(
    { async list() { return catalog; } },
    async () => {
      throw new Error("provider unavailable");
    },
    async () => ({ stdout: "", stderr: "" }),
  );
  const result = await service.create(source);
  assert.equal(result.status, "failed");
  assert.equal(result.errorCode, "PREVIEW_GENERATION_FAILED");
  assert.match(result.errorMessage ?? "", /provider unavailable/u);
});
