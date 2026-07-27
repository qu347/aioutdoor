import type {
  FinalVideoValidation,
  MediaWarning,
  RenderManifest,
  RenderManifestShot,
  ToonFlowMediaGraph,
} from "@/services/localization/media/types";
import MediaProbeService from "@/services/localization/media/MediaProbeService";
import SelectedVideoResolver from "@/services/localization/media/SelectedVideoResolver";

function roundTime(value: number): number {
  return Number(value.toFixed(6));
}

export default class RenderManifestBuilder {
  constructor(
    private readonly resolver = new SelectedVideoResolver(),
    private readonly probeService = new MediaProbeService(),
  ) {}

  async build(
    graph: ToonFlowMediaGraph,
    finalVideoPath?: string,
  ): Promise<RenderManifest> {
    const manifestShots: RenderManifestShot[] = [];
    const warnings: MediaWarning[] = [];
    let timelineCursor = 0;
    let timelineComplete = true;
    let existingMediaCount = 0;
    let missingMediaCount = 0;
    let probeSuccessCount = 0;
    let probeFailureCount = 0;
    let shotsWithSelectedVideo = 0;

    const orderedShots = [...graph.shots].sort(
      (left, right) =>
        left.shotIndex - right.shotIndex || left.shotId - right.shotId,
    );

    for (const shot of orderedShots) {
      const resolution = this.resolver.resolve(shot);
      const shotWarnings = [...resolution.warnings];
      warnings.push(...resolution.warnings);
      let result: RenderManifestShot = {
        shotId: shot.shotId,
        shotIndex: shot.shotIndex,
        trackId: shot.trackId,
        videoId: resolution.selectedVideoId,
        filePath: resolution.selectedVideo?.absoluteFilePath ?? null,
        relativeFilePath:
          resolution.selectedVideo?.relativeFilePath ?? null,
        nominalDuration: shot.nominalDuration,
        mediaDuration: null,
        timelineStart: null,
        timelineEnd: null,
        videoCodec: null,
        audioCodec: null,
        width: null,
        height: null,
        frameRate: null,
        sampleRate: null,
        warnings: shotWarnings,
      };

      const selectedVideo = resolution.selectedVideo;
      if (!selectedVideo) {
        timelineComplete = false;
        manifestShots.push(result);
        continue;
      }

      shotsWithSelectedVideo += 1;
      if (!selectedVideo.absoluteFilePath) {
        const warning: MediaWarning = {
          code: "MEDIA_FILE_MISSING",
          message:
            "Selected video has no safe local OSS path and cannot be probed.",
          shotId: shot.shotId,
          shotIndex: shot.shotIndex,
          trackId: shot.trackId,
          videoId: selectedVideo.id,
        };
        shotWarnings.push(warning);
        warnings.push(warning);
        missingMediaCount += 1;
        timelineComplete = false;
        manifestShots.push(result);
        continue;
      }

      const probe = await this.probeService.probe(
        selectedVideo.absoluteFilePath,
      );
      if (!probe.ok) {
        const warning: MediaWarning = {
          code: probe.errorCode,
          message: probe.errorMessage,
          shotId: shot.shotId,
          shotIndex: shot.shotIndex,
          trackId: shot.trackId,
          videoId: selectedVideo.id,
        };
        shotWarnings.push(warning);
        warnings.push(warning);
        if (probe.errorCode === "MEDIA_FILE_MISSING") {
          missingMediaCount += 1;
        } else {
          existingMediaCount += 1;
          probeFailureCount += 1;
        }
        timelineComplete = false;
        manifestShots.push(result);
        continue;
      }

      existingMediaCount += 1;
      probeSuccessCount += 1;
      const timelineStart = timelineComplete ? timelineCursor : null;
      const timelineEnd =
        timelineStart === null
          ? null
          : roundTime(timelineStart + probe.duration);
      if (timelineEnd !== null) timelineCursor = timelineEnd;
      result = {
        ...result,
        mediaDuration: roundTime(probe.duration),
        timelineStart,
        timelineEnd,
        videoCodec: probe.videoCodec,
        audioCodec: probe.audioCodec,
        width: probe.width,
        height: probe.height,
        frameRate: probe.frameRate,
        sampleRate: probe.sampleRate,
      };
      manifestShots.push(result);
    }

    if (!timelineComplete) {
      warnings.push({
        code: "TIMELINE_INCOMPLETE",
        message:
          "The complete timeline cannot be calculated until every shot has a selected, probeable media file.",
      });
    }

    const totalDuration = timelineComplete ? roundTime(timelineCursor) : null;
    const finalVideo = await this.validateFinalVideo(
      finalVideoPath,
      totalDuration,
      warnings,
    );

    return {
      schemaVersion: "1.0",
      provider: "toonflow-selected-media",
      projectId: graph.projectId,
      episodeId: graph.episodeId,
      selectionField: "o_videoTrack.videoId",
      ordering: "o_storyboard.index-ascending",
      timelineModel: {
        trim: "not-persisted",
        transition: "not-persisted",
        playbackRate: "not-persisted",
        interpolation: "not-persisted",
        introOutro: "not-persisted",
        blankGap: "not-persisted",
      },
      createdAt: new Date().toISOString(),
      shots: manifestShots,
      totalDuration,
      coverage: {
        totalShots: orderedShots.length,
        shotsWithSelectedVideo,
        shotsWithoutSelectedVideo:
          orderedShots.length - shotsWithSelectedVideo,
        existingMediaCount,
        missingMediaCount,
        probeSuccessCount,
        probeFailureCount,
      },
      finalVideo,
      warnings,
    };
  }

  private async validateFinalVideo(
    finalVideoPath: string | undefined,
    totalDuration: number | null,
    warnings: MediaWarning[],
  ): Promise<FinalVideoValidation> {
    const empty: FinalVideoValidation = {
      filePath: finalVideoPath ?? null,
      exists: false,
      duration: null,
      videoCodec: null,
      audioCodec: null,
      width: null,
      height: null,
      frameRate: null,
      sampleRate: null,
      durationDifference: null,
      error: null,
    };
    if (!finalVideoPath) return empty;
    const probe = await this.probeService.probe(finalVideoPath);
    if (!probe.ok) {
      const warning: MediaWarning = {
        code:
          probe.errorCode === "MEDIA_FILE_MISSING"
            ? "FINAL_VIDEO_MISSING"
            : "FINAL_VIDEO_PROBE_FAILED",
        message: probe.errorMessage,
      };
      warnings.push(warning);
      return { ...empty, error: probe.errorMessage };
    }
    return {
      filePath: finalVideoPath,
      exists: true,
      duration: roundTime(probe.duration),
      videoCodec: probe.videoCodec,
      audioCodec: probe.audioCodec,
      width: probe.width,
      height: probe.height,
      frameRate: probe.frameRate,
      sampleRate: probe.sampleRate,
      durationDifference:
        totalDuration === null
          ? null
          : roundTime(probe.duration - totalDuration),
      error: null,
    };
  }
}
