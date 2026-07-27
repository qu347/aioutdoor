import type {
  MediaDerivedSubtitleCue,
  MediaDerivedSubtitleResult,
  MediaTimedDialogue,
  MediaTimedDialogueDocument,
  MediaWarning,
} from "@/services/localization/media/types";

function roundTime(value: number): number {
  return Number(value.toFixed(6));
}

function srtTime(seconds: number): string {
  const milliseconds = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor((milliseconds % 3_600_000) / 60_000);
  const secs = Math.floor((milliseconds % 60_000) / 1000);
  const millis = milliseconds % 1000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")},${String(millis).padStart(3, "0")}`;
}

function textWeight(dialogue: MediaTimedDialogue): number {
  const text = dialogue.translatedText.trim();
  return Math.max(1, [...text.replace(/\s+/g, "")].length);
}

export default class MediaDerivedSrtService {
  constructor(
    private readonly minimumCueDuration = 1,
    private readonly cueGap = 0.05,
  ) {}

  generate(document: MediaTimedDialogueDocument): MediaDerivedSubtitleResult {
    const warnings: MediaWarning[] = [...document.mediaWarnings];
    const cues: MediaDerivedSubtitleCue[] = [];
    const byShot = new Map<number, MediaTimedDialogue[]>();
    for (const dialogue of document.dialogues) {
      const list = byShot.get(dialogue.shotId) ?? [];
      list.push(dialogue);
      byShot.set(dialogue.shotId, list);
    }

    const orderedShots = [...byShot.entries()].sort((left, right) => {
      const leftDialogue = left[1][0];
      const rightDialogue = right[1][0];
      return (
        leftDialogue.shotIndex - rightDialogue.shotIndex ||
        left[0] - right[0]
      );
    });

    for (const [shotId, rawDialogues] of orderedShots) {
      const dialogues = [...rawDialogues].sort(
        (left, right) =>
          left.lineIndexInShot - right.lineIndexInShot ||
          left.sequence - right.sequence,
      );
      const first = dialogues[0];
      const shotStart = first.mediaShotStart;
      const shotEnd = first.mediaShotEnd;
      if (
        shotStart === null ||
        shotEnd === null ||
        shotEnd <= shotStart
      ) {
        continue;
      }

      if (dialogues.length === 1) {
        cues.push({
          index: 0,
          dialogueId: first.dialogueId,
          shotId,
          startTime: shotStart,
          endTime: shotEnd,
          text: first.translatedText,
        });
        continue;
      }

      const shotDuration = shotEnd - shotStart;
      const gapsDuration = this.cueGap * (dialogues.length - 1);
      const minimumDuration = this.minimumCueDuration * dialogues.length;
      if (shotDuration + 1e-9 < minimumDuration + gapsDuration) {
        warnings.push({
          code: "SUBTITLE_DURATION_INSUFFICIENT",
          message:
            "Shot duration is too short to allocate all dialogue cues at the configured minimum duration.",
          shotId,
          shotIndex: first.shotIndex,
          trackId: first.trackId,
          details: {
            shotDuration,
            dialogueCount: dialogues.length,
            requiredDuration: minimumDuration + gapsDuration,
          },
        });
        continue;
      }

      const distributable = shotDuration - minimumDuration - gapsDuration;
      const totalWeight = dialogues.reduce(
        (sum, dialogue) => sum + textWeight(dialogue),
        0,
      );
      let cursor = shotStart;
      dialogues.forEach((dialogue, index) => {
        const isLast = index === dialogues.length - 1;
        const allocatedDuration =
          this.minimumCueDuration +
          distributable * (textWeight(dialogue) / totalWeight);
        const endTime = isLast
          ? shotEnd
          : Math.min(shotEnd, cursor + allocatedDuration);
        cues.push({
          index: 0,
          dialogueId: dialogue.dialogueId,
          shotId,
          startTime: roundTime(cursor),
          endTime: roundTime(endTime),
          text: dialogue.translatedText,
        });
        cursor = endTime + this.cueGap;
      });
    }

    cues.sort(
      (left, right) =>
        left.startTime - right.startTime ||
        left.endTime - right.endTime ||
        left.dialogueId.localeCompare(right.dialogueId),
    );
    for (let index = 0; index < cues.length; index += 1) {
      cues[index].index = index + 1;
      const previous = cues[index - 1];
      if (previous && cues[index].startTime < previous.endTime - 1e-6) {
        warnings.push({
          code: "SUBTITLE_TIME_OVERLAP",
          message: "Generated subtitle cues overlap.",
          shotId: cues[index].shotId,
          details: {
            previousDialogueId: previous.dialogueId,
            dialogueId: cues[index].dialogueId,
            previousEnd: previous.endTime,
            currentStart: cues[index].startTime,
          },
        });
      }
    }

    const srt =
      cues
        .map(
          (cue) =>
            `${cue.index}\n${srtTime(cue.startTime)} --> ${srtTime(cue.endTime)}\n${cue.text.trim()}\n`,
        )
        .join("\n") + (cues.length > 0 ? "\n" : "");

    return {
      cues,
      srt,
      metadata: {
        timingMode: "shot-media-derived",
        timingSource: "selected-media-probed",
        mediaExact: false,
        whisperxUsed: false,
        asrUsed: false,
        cueCount: cues.length,
        minimumCueDuration: this.minimumCueDuration,
        warnings,
      },
    };
  }
}
