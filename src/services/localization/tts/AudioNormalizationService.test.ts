import test from "node:test";
import assert from "node:assert/strict";
import AudioNormalizationService from "./AudioNormalizationService";

test("44.1 kHz provider output is normalized to 48 kHz mono PCM WAV", async () => {
  const calls: string[][] = [];
  const inspector = {
    inspect: async () => ({
      formatName: "wav",
      codec: "pcm_s16le",
      sampleRate: 44100,
      channels: 2,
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
  const service = new AudioNormalizationService(
    inspector,
    async (_executable, args) => {
      calls.push(args);
      return { stdout: "", stderr: "" };
    },
    "ffmpeg",
  );
  const result = await service.normalize("raw.wav", "normalized.wav");
  assert.equal(result.raw.sampleRate, 44100);
  assert.equal(result.normalized.sampleRate, 48000);
  assert.equal(result.normalized.channels, 1);
  assert.deepEqual(calls[0], [
    "-y",
    "-v",
    "error",
    "-i",
    "raw.wav",
    "-ar",
    "48000",
    "-ac",
    "1",
    "-c:a",
    "pcm_s16le",
    "normalized.wav",
  ]);
});
