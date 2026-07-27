import test from "node:test";
import assert from "node:assert/strict";
import RenderManifestBuilder from "./RenderManifestBuilder";
import SelectedVideoResolver from "./SelectedVideoResolver";
import type {
  MediaProbeResult,
  ToonFlowMediaGraph,
  ToonFlowMediaShot,
} from "./types";

function mediaShot(
  shotId: number,
  shotIndex: number,
  duration: number,
): ToonFlowMediaShot {
  const trackId = 1000 + shotId;
  const videoId = 2000 + shotId;
  return {
    shotId,
    shotIndex,
    trackId,
    nominalDuration: duration,
    track: {
      id: trackId,
      videoId,
      selectVideoId: null,
      nominalDuration: duration,
      state: "done",
    },
    videoCandidates: [
      {
        id: videoId,
        videoTrackId: trackId,
        relativeFilePath: `/p/${videoId}.mp4`,
        absoluteFilePath: `C:\\media\\${videoId}.mp4`,
        state: "done",
        createdAt: null,
      },
    ],
  };
}

test("manifest follows storyboard index and sums probed durations", async () => {
  const durations = new Map([
    ["C:\\media\\2001.mp4", 2.5],
    ["C:\\media\\2002.mp4", 4],
  ]);
  const probe = {
    async probe(filePath: string): Promise<MediaProbeResult> {
      const duration = durations.get(filePath);
      assert.notEqual(duration, undefined);
      return {
        ok: true,
        filePath,
        duration: duration!,
        videoCodec: "h264",
        audioCodec: "aac",
        width: 1080,
        height: 1920,
        frameRate: 30,
        sampleRate: 48000,
      };
    },
  };
  const graph: ToonFlowMediaGraph = {
    projectId: 1,
    episodeId: 2,
    shots: [mediaShot(2, 1, 4), mediaShot(1, 0, 2.5)],
  };
  const manifest = await new RenderManifestBuilder(
    new SelectedVideoResolver(),
    probe as never,
  ).build(graph);
  assert.deepEqual(
    manifest.shots.map((shot) => shot.shotId),
    [1, 2],
  );
  assert.equal(manifest.shots[0].timelineStart, 0);
  assert.equal(manifest.shots[1].timelineStart, 2.5);
  assert.equal(manifest.totalDuration, 6.5);
  assert.equal(manifest.coverage.probeSuccessCount, 2);
});
