import test from "node:test";
import assert from "node:assert/strict";
import SelectedVideoResolver from "./SelectedVideoResolver";
import type { ToonFlowMediaShot } from "./types";

function shot(overrides: Partial<ToonFlowMediaShot> = {}): ToonFlowMediaShot {
  return {
    shotId: 1,
    shotIndex: 0,
    trackId: 10,
    nominalDuration: 3,
    track: {
      id: 10,
      videoId: 100,
      selectVideoId: 101,
      nominalDuration: 3,
      state: "done",
    },
    videoCandidates: [
      {
        id: 100,
        videoTrackId: 10,
        relativeFilePath: "/project/video/a.mp4",
        absoluteFilePath: "C:\\media\\a.mp4",
        state: "done",
        createdAt: null,
      },
      {
        id: 101,
        videoTrackId: 10,
        relativeFilePath: "/project/video/b.mp4",
        absoluteFilePath: "C:\\media\\b.mp4",
        state: "done",
        createdAt: null,
      },
    ],
    ...overrides,
  };
}

test("resolver reports field conflict and keeps videoId authoritative", () => {
  const result = new SelectedVideoResolver().resolve(shot());
  assert.equal(result.selectedVideo?.id, 100);
  assert.equal(result.selectionField, "o_videoTrack.videoId");
  assert.ok(
    result.warnings.some(
      (warning) => warning.code === "SELECTED_VIDEO_FIELD_CONFLICT",
    ),
  );
});

test("resolver never guesses among candidates when videoId is null", () => {
  const source = shot();
  source.track = { ...source.track!, videoId: null, selectVideoId: null };
  const result = new SelectedVideoResolver().resolve(source);
  assert.equal(result.selectedVideo, null);
  assert.ok(
    result.warnings.some(
      (warning) => warning.code === "NO_SELECTED_VIDEO",
    ),
  );
  assert.ok(
    result.warnings.some(
      (warning) => warning.code === "MULTIPLE_VIDEO_CANDIDATES",
    ),
  );
});
