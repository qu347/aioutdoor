import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import MediaProbeService from "./MediaProbeService";

test("probe reports a missing media file explicitly", async () => {
  const service = new MediaProbeService("ffprobe", async () => {
    throw new Error("runner must not be called");
  });
  const result = await service.probe(
    path.join(os.tmpdir(), `toonflow-missing-${Date.now()}.mp4`),
  );
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.errorCode, "MEDIA_FILE_MISSING");
});

test("probe reports ffprobe process failure", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "toonflow-probe-"));
  const file = path.join(directory, "invalid.mp4");
  await writeFile(file, "not a video");
  const service = new MediaProbeService("ffprobe", async () => {
    throw new Error("invalid media");
  });
  const result = await service.probe(file);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.errorCode, "MEDIA_PROBE_FAILED");
    assert.match(result.errorMessage, /invalid media/u);
  }
});
