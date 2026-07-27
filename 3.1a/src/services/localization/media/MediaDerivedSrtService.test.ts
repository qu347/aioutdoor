import test from "node:test";
import assert from "node:assert/strict";
import MediaDerivedSrtService from "./MediaDerivedSrtService";
import type { MediaTimedDialogueDocument } from "./types";

function document(
  items: Array<{
    id: string;
    shotId: number;
    shotIndex: number;
    line: number;
    start: number;
    end: number;
    text: string;
  }>,
): MediaTimedDialogueDocument {
  return {
    projectId: 1,
    episodeId: 2,
    mediaWarnings: [],
    dialogues: items.map((item, sequence) => ({
      dialogueId: item.id,
      shotId: item.shotId,
      shotIndex: item.shotIndex,
      lineIndexInShot: item.line,
      sequence,
      trackId: item.shotId + 100,
      translatedText: item.text,
      mediaShotStart: item.start,
      mediaShotEnd: item.end,
      mediaShotDuration: item.end - item.start,
    })),
  } as unknown as MediaTimedDialogueDocument;
}

test("multiple lines in one shot are allocated by text weight with minimum duration", () => {
  const result = new MediaDerivedSrtService(1, 0.05).generate(
    document([
      {
        id: "short",
        shotId: 1,
        shotIndex: 0,
        line: 0,
        start: 0,
        end: 6,
        text: "No.",
      },
      {
        id: "long",
        shotId: 1,
        shotIndex: 0,
        line: 1,
        start: 0,
        end: 6,
        text: "This is a substantially longer subtitle.",
      },
    ]),
  );
  assert.equal(result.cues.length, 2);
  assert.ok(
    result.cues[0].endTime - result.cues[0].startTime >= 1,
  );
  assert.ok(
    result.cues[1].endTime - result.cues[1].startTime >= 1,
  );
  assert.ok(
    result.cues[1].endTime - result.cues[1].startTime >
      result.cues[0].endTime - result.cues[0].startTime,
  );
  assert.equal(result.metadata.mediaExact, false);
  assert.equal(result.metadata.whisperxUsed, false);
  assert.equal(result.metadata.asrUsed, false);
});

test("overlapping shot boundaries produce an explicit warning", () => {
  const result = new MediaDerivedSrtService().generate(
    document([
      {
        id: "a",
        shotId: 1,
        shotIndex: 0,
        line: 0,
        start: 0,
        end: 3,
        text: "First",
      },
      {
        id: "b",
        shotId: 2,
        shotIndex: 1,
        line: 0,
        start: 2,
        end: 4,
        text: "Second",
      },
    ]),
  );
  assert.ok(
    result.metadata.warnings.some(
      (warning) => warning.code === "SUBTITLE_TIME_OVERLAP",
    ),
  );
});
