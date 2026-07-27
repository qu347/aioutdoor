import type { TranslatedDialogueDocument } from "@/services/localization/dialogue/types";
import type {
  MediaTimedDialogueDocument,
  MediaWarning,
  RenderManifest,
} from "@/services/localization/media/types";

export default class DialogueTimelineMapper {
  map(
    dialogues: TranslatedDialogueDocument,
    manifest: RenderManifest,
  ): MediaTimedDialogueDocument {
    if (
      dialogues.projectId !== manifest.projectId ||
      dialogues.episodeId !== manifest.episodeId
    ) {
      throw new Error(
        "Dialogue document and render manifest project/episode do not match.",
      );
    }
    const shotById = new Map(
      manifest.shots.map((shot) => [shot.shotId, shot]),
    );
    const mediaWarnings: MediaWarning[] = [];
    const timedDialogues = dialogues.dialogues.map((dialogue) => {
      const shot = shotById.get(dialogue.shotId);
      const hasBoundary =
        shot?.timelineStart !== null &&
        shot?.timelineStart !== undefined &&
        shot.timelineEnd !== null &&
        shot.timelineEnd !== undefined &&
        shot.mediaDuration !== null;
      if (!hasBoundary) {
        mediaWarnings.push({
          code: "SHOT_BOUNDARY_MISSING",
          message:
            "No selected-media boundary is available for this dialogue shot.",
          shotId: dialogue.shotId,
          shotIndex: dialogue.shotIndex,
          trackId: dialogue.trackId,
          details: { dialogueId: dialogue.dialogueId },
        });
      }
      return {
        ...dialogue,
        // The structured contract remains deliberately untouched.
        startTime: null,
        endTime: null,
        duration: null,
        mediaShotStart: hasBoundary ? shot.timelineStart : null,
        mediaShotEnd: hasBoundary ? shot.timelineEnd : null,
        mediaShotDuration: hasBoundary ? shot.mediaDuration : null,
        mediaTimingMode: "shot-media-boundary" as const,
        mediaTimingSource: "selected-media-probed" as const,
        mediaExact: false as const,
      };
    });
    return {
      ...dialogues,
      mediaTimingMode: "shot-media-boundary",
      mediaTimingSource: "selected-media-probed",
      mediaExact: false,
      dialogues: timedDialogues,
      mediaWarnings,
    };
  }
}
