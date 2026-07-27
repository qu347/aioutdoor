import type {
  TranslatedDialogue,
  TranslatedDialogueDocument,
} from "@/services/localization/dialogue/types";

export type MediaWarningCode =
  | "TRACK_MISSING"
  | "NO_SELECTED_VIDEO"
  | "SELECTED_VIDEO_FIELD_CONFLICT"
  | "SELECTED_VIDEO_ROW_MISSING"
  | "SELECTED_VIDEO_TRACK_MISMATCH"
  | "MULTIPLE_VIDEO_CANDIDATES"
  | "MEDIA_FILE_MISSING"
  | "MEDIA_PROBE_FAILED"
  | "TIMELINE_INCOMPLETE"
  | "FINAL_VIDEO_MISSING"
  | "FINAL_VIDEO_PROBE_FAILED"
  | "FINAL_DURATION_DIFFERENCE"
  | "WEBAV_ORPHAN_MEDIA_ROW"
  | "WEBAV_EDIT_METADATA_NOT_PERSISTED"
  | "SHOT_BOUNDARY_MISSING"
  | "SUBTITLE_DURATION_INSUFFICIENT"
  | "SUBTITLE_TIME_OVERLAP";

export interface MediaWarning {
  code: MediaWarningCode;
  message: string;
  shotId?: number;
  shotIndex?: number;
  trackId?: number | null;
  videoId?: number | null;
  details?: Record<string, unknown>;
}

export interface ToonFlowVideoCandidate {
  id: number;
  videoTrackId: number;
  relativeFilePath: string | null;
  absoluteFilePath: string | null;
  state: string | null;
  createdAt: number | null;
}

export interface ToonFlowVideoTrack {
  id: number;
  videoId: number | null;
  selectVideoId: number | null;
  nominalDuration: number | null;
  state: string | null;
}

export interface ToonFlowMediaShot {
  shotId: number;
  shotIndex: number;
  trackId: number | null;
  nominalDuration: number | null;
  track: ToonFlowVideoTrack | null;
  videoCandidates: ToonFlowVideoCandidate[];
}

export interface ToonFlowMediaGraph {
  projectId: number;
  episodeId: number;
  shots: ToonFlowMediaShot[];
}

export interface SelectedVideoResolution {
  selectedVideo: ToonFlowVideoCandidate | null;
  selectedVideoId: number | null;
  selectionField: "o_videoTrack.videoId";
  warnings: MediaWarning[];
}

export interface MediaStreamProbe {
  videoCodec: string | null;
  audioCodec: string | null;
  width: number | null;
  height: number | null;
  frameRate: number | null;
  sampleRate: number | null;
}

export interface MediaProbeSuccess extends MediaStreamProbe {
  ok: true;
  filePath: string;
  duration: number;
}

export interface MediaProbeFailure {
  ok: false;
  filePath: string;
  errorCode: "MEDIA_FILE_MISSING" | "MEDIA_PROBE_FAILED";
  errorMessage: string;
}

export type MediaProbeResult = MediaProbeSuccess | MediaProbeFailure;

export interface RenderManifestShot extends MediaStreamProbe {
  shotId: number;
  shotIndex: number;
  trackId: number | null;
  videoId: number | null;
  filePath: string | null;
  relativeFilePath: string | null;
  nominalDuration: number | null;
  mediaDuration: number | null;
  timelineStart: number | null;
  timelineEnd: number | null;
  contentSha256?: string;
  recoveryEvidence?: Array<{
    source: string;
    detail: string;
  }>;
  warnings: MediaWarning[];
}

export interface RenderManifestCoverage {
  totalShots: number;
  shotsWithSelectedVideo: number;
  shotsWithoutSelectedVideo: number;
  existingMediaCount: number;
  missingMediaCount: number;
  probeSuccessCount: number;
  probeFailureCount: number;
}

export interface FinalVideoValidation {
  filePath: string | null;
  exists: boolean;
  duration: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  width: number | null;
  height: number | null;
  frameRate: number | null;
  sampleRate: number | null;
  durationDifference: number | null;
  error: string | null;
}

export interface RenderManifest {
  schemaVersion: "1.0";
  provider:
    | "toonflow-selected-media"
    | "toonflow-webav-opfs-recovered";
  projectId: number;
  episodeId: number;
  selectionField:
    | "o_videoTrack.videoId"
    | "webav-opfs-leveldb-and-content-verification";
  ordering: "o_storyboard.index-ascending";
  timelineModel: {
    trim: "not-persisted";
    transition: "not-persisted";
    playbackRate: "not-persisted";
    interpolation: "not-persisted";
    introOutro: "not-persisted";
    blankGap: "not-persisted";
  };
  createdAt: string;
  shots: RenderManifestShot[];
  totalDuration: number | null;
  coverage: RenderManifestCoverage;
  finalVideo: FinalVideoValidation;
  warnings: MediaWarning[];
}

export interface MediaTimedDialogue extends TranslatedDialogue {
  mediaShotStart: number | null;
  mediaShotEnd: number | null;
  mediaShotDuration: number | null;
  mediaTimingMode: "shot-media-boundary";
  mediaTimingSource: "selected-media-probed";
  mediaExact: false;
}

export interface MediaTimedDialogueDocument
  extends Omit<TranslatedDialogueDocument, "dialogues"> {
  mediaTimingMode: "shot-media-boundary";
  mediaTimingSource: "selected-media-probed";
  mediaExact: false;
  dialogues: MediaTimedDialogue[];
  mediaWarnings: MediaWarning[];
}

export interface MediaDerivedSubtitleCue {
  index: number;
  dialogueId: string;
  shotId: number;
  startTime: number;
  endTime: number;
  text: string;
}

export interface MediaDerivedSubtitleMetadata {
  timingMode: "shot-media-derived";
  timingSource: "selected-media-probed";
  mediaExact: false;
  whisperxUsed: false;
  asrUsed: false;
  cueCount: number;
  minimumCueDuration: number;
  warnings: MediaWarning[];
}

export interface MediaDerivedSubtitleResult {
  cues: MediaDerivedSubtitleCue[];
  srt: string;
  metadata: MediaDerivedSubtitleMetadata;
}
