import type {
  NominalSubtitleCue,
  NominalSubtitleResult,
  TranslatedDialogueDocument,
} from "@/services/localization/dialogue/types";

function formatSrtTime(seconds: number): string {
  const totalMilliseconds = Math.max(0, Math.round(seconds * 1000));
  const milliseconds = totalMilliseconds % 1000;
  const totalSeconds = Math.floor(totalMilliseconds / 1000);
  const secs = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")},${String(milliseconds).padStart(3, "0")}`;
}

export class StructuredDialogueSrtService {
  generate(document: TranslatedDialogueDocument): NominalSubtitleResult {
    const dialoguesByShot = new Map<number, typeof document.dialogues>();
    for (const dialogue of document.dialogues) {
      const values = dialoguesByShot.get(dialogue.shotId) ?? [];
      values.push(dialogue);
      dialoguesByShot.set(dialogue.shotId, values);
    }

    const cues: NominalSubtitleCue[] = [];
    let cursor = 0;

    for (const shot of [...document.shots].sort(
      (a, b) => a.shotIndex - b.shotIndex || a.shotId - b.shotId,
    )) {
      const shotDialogues = dialoguesByShot.get(shot.shotId) ?? [];
      if (shotDialogues.length && shot.shotDuration === null) {
        throw new Error(
          `Cannot generate nominal SRT: shot ${shot.shotId} has dialogue but no duration.`,
        );
      }

      const shotDuration = shot.shotDuration ?? 0;
      if (shotDialogues.length) {
        cues.push({
          index: cues.length + 1,
          shotId: shot.shotId,
          startTime: cursor,
          endTime: cursor + shotDuration,
          text: shotDialogues
            .map(
              (dialogue) =>
                `${dialogue.characterName ?? dialogue.speakerName}: ${dialogue.translatedText}`,
            )
            .join("\n"),
        });
      }
      cursor += shotDuration;
    }

    const srt = cues
      .map(
        (cue) =>
          `${cue.index}\n${formatSrtTime(cue.startTime)} --> ${formatSrtTime(cue.endTime)}\n${cue.text}`,
      )
      .join("\n\n");

    return {
      timingMode: "shot-nominal",
      timingSource: "shot-duration-derived",
      warning:
        "Experimental timing derived from ToonFlow shot durations; it is not synchronized to final media.",
      cues,
      srt: srt ? `${srt}\n` : "",
    };
  }
}

export default StructuredDialogueSrtService;
