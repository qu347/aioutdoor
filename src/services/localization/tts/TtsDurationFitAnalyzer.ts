import type { MediaTimedDialogue } from "@/services/localization/media/types";
import type {
  TtsDurationFitReport,
  TtsDurationFitStatus,
  TtsSegmentManifestEntry,
} from "@/services/localization/tts/types";

export interface DialogueTimingAllocation {
  mediaShotStart: number | null;
  mediaShotEnd: number | null;
  allocatedDialogueStart: number | null;
  allocatedDialogueEnd: number | null;
  availableDuration: number | null;
}

function rounded(value: number): number {
  return Number(value.toFixed(6));
}

function hasBoundary(
  dialogue: MediaTimedDialogue,
): dialogue is MediaTimedDialogue & {
  mediaShotStart: number;
  mediaShotEnd: number;
} {
  return (
    Number.isFinite(dialogue.mediaShotStart) &&
    Number.isFinite(dialogue.mediaShotEnd) &&
    (dialogue.mediaShotEnd ?? 0) > (dialogue.mediaShotStart ?? 0)
  );
}

function dialogueWeight(text: string): number {
  return Math.max(1, text.trim().split(/\s+/u).filter(Boolean).length);
}

export default class TtsDurationFitAnalyzer {
  allocate(
    dialogues: MediaTimedDialogue[],
  ): Map<string, DialogueTimingAllocation> {
    const result = new Map<string, DialogueTimingAllocation>();
    const byShot = new Map<number, MediaTimedDialogue[]>();
    for (const dialogue of dialogues) {
      const group = byShot.get(dialogue.shotId) ?? [];
      group.push(dialogue);
      byShot.set(dialogue.shotId, group);
    }

    for (const shotDialogues of byShot.values()) {
      const ordered = [...shotDialogues].sort(
        (left, right) =>
          left.lineIndexInShot - right.lineIndexInShot ||
          left.sequence - right.sequence,
      );
      const first = ordered[0];
      const consistentBoundary =
        first !== undefined &&
        hasBoundary(first) &&
        ordered.every(
          (dialogue) =>
            hasBoundary(dialogue) &&
            Math.abs(dialogue.mediaShotStart - first.mediaShotStart) <
              0.000001 &&
            Math.abs(dialogue.mediaShotEnd - first.mediaShotEnd) < 0.000001,
        );
      if (!first || !consistentBoundary) {
        for (const dialogue of ordered) {
          result.set(dialogue.dialogueId, {
            mediaShotStart: dialogue.mediaShotStart,
            mediaShotEnd: dialogue.mediaShotEnd,
            allocatedDialogueStart: null,
            allocatedDialogueEnd: null,
            availableDuration: null,
          });
        }
        continue;
      }

      const duration = first.mediaShotEnd - first.mediaShotStart;
      const weights = ordered.map((dialogue) =>
        dialogueWeight(dialogue.translatedText),
      );
      const totalWeight = weights.reduce((sum, value) => sum + value, 0);
      let cursor = first.mediaShotStart;
      for (const [index, dialogue] of ordered.entries()) {
        const allocatedDuration =
          index === ordered.length - 1
            ? first.mediaShotEnd - cursor
            : (duration * weights[index]) / totalWeight;
        const end =
          index === ordered.length - 1
            ? first.mediaShotEnd
            : cursor + allocatedDuration;
        result.set(dialogue.dialogueId, {
          mediaShotStart: rounded(first.mediaShotStart),
          mediaShotEnd: rounded(first.mediaShotEnd),
          allocatedDialogueStart: rounded(cursor),
          allocatedDialogueEnd: rounded(end),
          availableDuration: rounded(end - cursor),
        });
        cursor = end;
      }
    }
    return result;
  }

  classify(
    audioDuration: number,
    availableDuration: number | null,
  ): {
    durationDifference: number | null;
    durationRatio: number | null;
    fitStatus: TtsDurationFitStatus;
  } {
    if (
      !Number.isFinite(availableDuration) ||
      (availableDuration ?? 0) <= 0
    ) {
      return {
        durationDifference: null,
        durationRatio: null,
        fitStatus: "missing-timing",
      };
    }
    const available = Number(availableDuration);
    const difference = rounded(audioDuration - available);
    const ratio = rounded(audioDuration / available);
    const fitStatus: TtsDurationFitStatus =
      ratio <= 1
        ? "fits"
        : ratio <= 1.1
          ? "slightly-over"
          : ratio <= 1.25
            ? "materially-over"
            : "severely-over";
    return {
      durationDifference: difference,
      durationRatio: ratio,
      fitStatus,
    };
  }

  report(
    projectId: number,
    episodeId: number,
    segments: TtsSegmentManifestEntry[],
    generatedAt = new Date().toISOString(),
  ): TtsDurationFitReport {
    const completed = segments.filter(
      (segment) => segment.status === "completed",
    );
    const ratios = completed
      .map((segment) => segment.durationRatio)
      .filter((value): value is number => value !== null);
    const overruns = completed
      .filter(
        (segment) =>
          segment.durationDifference !== null &&
          segment.durationDifference > 0 &&
          segment.durationRatio !== null,
      )
      .sort(
        (left, right) =>
          (right.durationDifference ?? 0) -
          (left.durationDifference ?? 0),
      );
    const longest = overruns[0];
    return {
      schemaVersion: "1.0",
      projectId,
      episodeId,
      generatedAt,
      totalDialogues: segments.length,
      completed: completed.length,
      failed: segments.length - completed.length,
      fits: completed.filter((segment) => segment.fitStatus === "fits")
        .length,
      slightlyOver: completed.filter(
        (segment) => segment.fitStatus === "slightly-over",
      ).length,
      materiallyOver: completed.filter(
        (segment) => segment.fitStatus === "materially-over",
      ).length,
      severelyOver: completed.filter(
        (segment) => segment.fitStatus === "severely-over",
      ).length,
      missingTiming: segments.filter(
        (segment) => segment.availableDuration === null,
      ).length,
      totalTtsDuration: rounded(
        completed.reduce(
          (sum, segment) => sum + (segment.audioDuration ?? 0),
          0,
        ),
      ),
      totalAvailableDuration: rounded(
        segments.reduce(
          (sum, segment) => sum + (segment.availableDuration ?? 0),
          0,
        ),
      ),
      longestOverrun: longest
        ? {
            dialogueId: longest.dialogueId,
            seconds: longest.durationDifference ?? 0,
            ratio: longest.durationRatio ?? 0,
          }
        : null,
      averageDurationRatio:
        ratios.length > 0
          ? rounded(
              ratios.reduce((sum, value) => sum + value, 0) /
                ratios.length,
            )
          : null,
      dialoguesRequiringRewrite: completed
        .filter(
          (segment) =>
            segment.fitStatus === "materially-over" ||
            segment.fitStatus === "severely-over",
        )
        .map((segment) => segment.dialogueId),
      dialoguesSuitableForMinorSpeedAdjustment: completed
        .filter((segment) => segment.fitStatus === "slightly-over")
        .map((segment) => segment.dialogueId),
    };
  }
}
