import test from "node:test";
import assert from "node:assert/strict";
import StructuredDialogueSrtService from "./StructuredDialogueSrtService";
import type { TranslatedDialogueDocument } from "./types";

test("nominal SRT uses whole-shot timing and labels it as derived", () => {
  const document = {
    shots: [
      { shotId: 1, shotIndex: 0, trackId: null, shotDuration: 2, sceneAssets: [] },
      { shotId: 2, shotIndex: 1, trackId: null, shotDuration: 3, sceneAssets: [] },
    ],
    dialogues: [
      {
        shotId: 2,
        characterName: "林寒",
        speakerName: "林寒",
        translatedText: "The reckoning begins.",
      },
    ],
  } as unknown as TranslatedDialogueDocument;

  const result = new StructuredDialogueSrtService().generate(document);
  assert.equal(result.timingMode, "shot-nominal");
  assert.equal(result.timingSource, "shot-duration-derived");
  assert.equal(result.cues[0].startTime, 2);
  assert.equal(result.cues[0].endTime, 5);
  assert.match(result.srt, /00:00:02,000 --> 00:00:05,000/u);
});
