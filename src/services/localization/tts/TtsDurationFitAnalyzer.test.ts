import test from "node:test";
import assert from "node:assert/strict";
import type { MediaTimedDialogue } from "../media/types";
import TtsDurationFitAnalyzer from "./TtsDurationFitAnalyzer";

function dialogue(
  dialogueId: string,
  sequence: number,
  text: string,
): MediaTimedDialogue {
  return {
    dialogueId,
    sequence,
    projectId: 1,
    episodeId: 2,
    shotId: 10,
    shotIndex: 1,
    trackId: 100,
    lineIndexInShot: sequence,
    speakerName: "Character",
    speakerType: "character",
    characterId: 11,
    characterAssetId: 11,
    characterName: "Character",
    dialogueType: "dialogue",
    sourceText: "source",
    emotion: null,
    sceneAssets: [],
    shotDuration: 8,
    startTime: null,
    endTime: null,
    duration: null,
    timingSource: "missing",
    sourceReferences: [],
    targetLanguage: "en-US",
    translatedText: text,
    mediaShotStart: 10,
    mediaShotEnd: 18,
    mediaShotDuration: 8,
    mediaTimingMode: "shot-media-boundary",
    mediaTimingSource: "selected-media-probed",
    mediaExact: false,
  };
}

test("same-shot dialogues divide one boundary in line order", () => {
  const analyzer = new TtsDurationFitAnalyzer();
  const allocations = analyzer.allocate([
    dialogue("second", 2, "two three four"),
    dialogue("first", 1, "one"),
  ]);
  assert.deepEqual(allocations.get("first"), {
    mediaShotStart: 10,
    mediaShotEnd: 18,
    allocatedDialogueStart: 10,
    allocatedDialogueEnd: 12,
    availableDuration: 2,
  });
  assert.deepEqual(allocations.get("second"), {
    mediaShotStart: 10,
    mediaShotEnd: 18,
    allocatedDialogueStart: 12,
    allocatedDialogueEnd: 18,
    availableDuration: 6,
  });
  assert.notEqual(
    allocations.get("first")?.availableDuration,
    8,
    "a dialogue must not consume the entire shared shot",
  );
});

test("duration ratios use the Phase 3B thresholds", () => {
  const analyzer = new TtsDurationFitAnalyzer();
  assert.equal(analyzer.classify(10, 10).fitStatus, "fits");
  assert.equal(analyzer.classify(10.5, 10).fitStatus, "slightly-over");
  assert.equal(
    analyzer.classify(11.5, 10).fitStatus,
    "materially-over",
  );
  assert.equal(analyzer.classify(13, 10).fitStatus, "severely-over");
  assert.equal(analyzer.classify(3, null).fitStatus, "missing-timing");
});
