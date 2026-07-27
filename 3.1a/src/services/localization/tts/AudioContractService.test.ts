import test from "node:test";
import assert from "node:assert/strict";
import AudioContractService from "./AudioContractService";
import { StructuredTtsError } from "./StructuredTtsProvider";

test("ffprobe verifies 48 kHz mono PCM WAV", async () => {
  const service = new AudioContractService(async () => ({
    stdout: JSON.stringify({
      format: { format_name: "wav", duration: "4.125" },
      streams: [
        {
          codec_type: "audio",
          codec_name: "pcm_s16le",
          sample_rate: "48000",
          channels: 1,
        },
      ],
    }),
    stderr: "",
  }));
  const result = await service.probe("preview.wav");
  assert.deepEqual(result, {
    formatName: "wav",
    codec: "pcm_s16le",
    sampleRate: 48000,
    channels: 1,
    duration: 4.125,
  });
});

test("audio extension must agree with the WAV contract", async () => {
  const service = new AudioContractService(async () => ({
    stdout: "{}",
    stderr: "",
  }));
  await assert.rejects(service.probe("preview.mp3"), (error: unknown) => {
    assert.ok(error instanceof StructuredTtsError);
    assert.equal(error.code, "OUTPUT_CONTRACT_FAILED");
    return true;
  });
});

test("wrong codec or sample rate fails the output contract", async () => {
  const service = new AudioContractService(async () => ({
    stdout: JSON.stringify({
      format: { format_name: "wav", duration: "4" },
      streams: [
        {
          codec_type: "audio",
          codec_name: "mp3",
          sample_rate: "24000",
          channels: 2,
        },
      ],
    }),
    stderr: "",
  }));
  await assert.rejects(service.probe("preview.wav"), (error: unknown) => {
    assert.ok(error instanceof StructuredTtsError);
    assert.equal(error.code, "OUTPUT_CONTRACT_FAILED");
    assert.match(error.message, /pcm_s16le\/48000Hz\/mono/u);
    return true;
  });
});

test("raw provider format is reported by ffprobe rather than the file extension", async () => {
  const service = new AudioContractService(async () => ({
    stdout: JSON.stringify({
      format: { format_name: "mp3", duration: "3.5" },
      streams: [
        {
          codec_type: "audio",
          codec_name: "mp3",
          sample_rate: "44100",
          channels: 2,
        },
      ],
    }),
    stderr: "",
  }));
  const result = await service.inspect("provider-output.wav");
  assert.equal(result.formatName, "mp3");
  assert.equal(result.codec, "mp3");
  assert.equal(result.sampleRate, 44100);
  assert.equal(result.channels, 2);
});
