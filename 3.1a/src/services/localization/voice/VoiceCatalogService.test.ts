import test from "node:test";
import assert from "node:assert/strict";
import VoiceCatalogService from "./VoiceCatalogService";

test("catalog returns only enabled en-US voices in deterministic order", async () => {
  const service = new VoiceCatalogService(async () => ({
    stdout: JSON.stringify([
      {
        Name: "Voice B",
        Culture: "en-US",
        Gender: "Male",
        Enabled: true,
      },
      {
        Name: "Voice A",
        Culture: "en-US",
        Gender: "Female",
        Enabled: true,
      },
      {
        Name: "Chinese",
        Culture: "zh-CN",
        Gender: "Female",
        Enabled: true,
      },
    ]),
    stderr: "",
  }));
  const result = await service.list("en-US");
  assert.deepEqual(
    result.voices.map((voice) => voice.voiceId),
    ["Voice A", "Voice B"],
  );
  assert.ok(result.voices.every((voice) => voice.locale === "en-US"));
});
