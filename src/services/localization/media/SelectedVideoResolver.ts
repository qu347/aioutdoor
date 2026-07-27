import type {
  MediaWarning,
  SelectedVideoResolution,
  ToonFlowMediaShot,
} from "@/services/localization/media/types";

export default class SelectedVideoResolver {
  resolve(shot: ToonFlowMediaShot): SelectedVideoResolution {
    const warnings: MediaWarning[] = [];
    const warningBase = {
      shotId: shot.shotId,
      shotIndex: shot.shotIndex,
      trackId: shot.trackId,
    };

    if (!shot.track) {
      warnings.push({
        code: "TRACK_MISSING",
        message: "Storyboard track row is missing.",
        ...warningBase,
      });
      return {
        selectedVideo: null,
        selectedVideoId: null,
        selectionField: "o_videoTrack.videoId",
        warnings,
      };
    }

    if (
      shot.track.videoId !== null &&
      shot.track.selectVideoId !== null &&
      shot.track.videoId !== shot.track.selectVideoId
    ) {
      warnings.push({
        code: "SELECTED_VIDEO_FIELD_CONFLICT",
        message:
          "o_videoTrack.videoId conflicts with legacy selectVideoId; videoId remains authoritative.",
        videoId: shot.track.videoId,
        details: { selectVideoId: shot.track.selectVideoId },
        ...warningBase,
      });
    }

    if (shot.track.videoId === null) {
      warnings.push({
        code: "NO_SELECTED_VIDEO",
        message:
          "No selected video is persisted in o_videoTrack.videoId; no candidate was guessed.",
        videoId: null,
        ...warningBase,
      });
      if (shot.videoCandidates.length > 1) {
        warnings.push({
          code: "MULTIPLE_VIDEO_CANDIDATES",
          message:
            "Multiple generated candidates exist but none is selected.",
          videoId: null,
          details: {
            candidateIds: shot.videoCandidates.map((candidate) => candidate.id),
          },
          ...warningBase,
        });
      }
      return {
        selectedVideo: null,
        selectedVideoId: null,
        selectionField: "o_videoTrack.videoId",
        warnings,
      };
    }

    const selectedVideo = shot.videoCandidates.find(
      (candidate) => candidate.id === shot.track?.videoId,
    );
    if (!selectedVideo) {
      warnings.push({
        code: "SELECTED_VIDEO_ROW_MISSING",
        message:
          "The selected video id does not resolve to an o_video row for this track.",
        videoId: shot.track.videoId,
        ...warningBase,
      });
      return {
        selectedVideo: null,
        selectedVideoId: shot.track.videoId,
        selectionField: "o_videoTrack.videoId",
        warnings,
      };
    }

    if (selectedVideo.videoTrackId !== shot.track.id) {
      warnings.push({
        code: "SELECTED_VIDEO_TRACK_MISMATCH",
        message: "The selected o_video row belongs to another track.",
        videoId: selectedVideo.id,
        details: { candidateTrackId: selectedVideo.videoTrackId },
        ...warningBase,
      });
      return {
        selectedVideo: null,
        selectedVideoId: selectedVideo.id,
        selectionField: "o_videoTrack.videoId",
        warnings,
      };
    }

    return {
      selectedVideo,
      selectedVideoId: selectedVideo.id,
      selectionField: "o_videoTrack.videoId",
      warnings,
    };
  }
}
