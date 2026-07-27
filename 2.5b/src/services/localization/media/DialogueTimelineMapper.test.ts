import test from "node:test";
import assert from "node:assert/strict";
import DialogueTimelineMapper from "./DialogueTimelineMapper";
import type { TranslatedDialogueDocument } from "../dialogue/types";
import type { RenderManifest } from "./types";

test("mapper adds media boundaries while precise dialogue timing remains null", () => {
  const dialogues = {
    projectId: 1,
    episodeId: 2,
    dialogues: [
      {
        dialogueId: "d1",
        shotId: 10,
        shotIndex: 0,
        trackId: 20,
        startTime: null,
        endTime: null,
        duration: null,
        translatedText: "Hello.",
      },
    ],
  } as unknown as TranslatedDialogueDocument;
  const manifest = {
    projectId: 1,
    episodeId: 2,
    shots: [
      {
        shotId: 10,
        shotIndex: 0,
        timelineStart: 1,
        timelineEnd: 4,
        mediaDuration: 3,
      },
    ],
  } as unknown as RenderManifest;
  const result = new DialogueTimelineMapper().map(dialogues, manifest);
  assert.equal(result.dialogues[0].startTime, null);
  assert.equal(result.dialogues[0].endTime, null);
  assert.equal(result.dialogues[0].duration, null);
  assert.equal(result.dialogues[0].mediaShotStart, 1);
  assert.equal(result.dialogues[0].mediaShotEnd, 4);
  assert.equal(result.dialogues[0].mediaExact, false);
});
