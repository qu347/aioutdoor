import type { DialogueType } from "@/services/localization/dialogue/types";

export interface ParsedScriptDialogue {
  sequence: number;
  lineNumber: number;
  speakerName: string;
  sourceText: string;
  emotion: string | null;
  dialogueType: DialogueType;
}

const NON_SPEAKER_LABELS = new Set([
  "人物",
  "平台",
  "风格",
  "目标时长",
  "剧情梗概",
  "关联资产",
  "环境音",
  "音效",
  "台词",
]);

function classifyDialogueType(speakerName: string, emotion: string | null): DialogueType {
  const marker = `${speakerName} ${emotion ?? ""}`;
  if (/(?:\bOS\b|内心|独白)/iu.test(marker)) return "os";
  if (/(?:\bVO\b|画外音)/iu.test(marker)) return "vo";
  return "dialogue";
}

function unwrapText(value: string): string {
  const trimmed = value.trim();
  const pairs: Array<[string, string]> = [
    ["『", "』"],
    ["「", "」"],
    ["“", "”"],
    ['"', '"'],
    ["'", "'"],
  ];
  for (const [open, close] of pairs) {
    if (trimmed.startsWith(open) && trimmed.endsWith(close)) {
      return trimmed.slice(open.length, -close.length).trim();
    }
  }
  return trimmed;
}

export class ScriptDialogueParser {
  parse(scriptContent: string): ParsedScriptDialogue[] {
    const dialogues: ParsedScriptDialogue[] = [];

    scriptContent.split(/\r?\n/u).forEach((rawLine, lineIndex) => {
      const line = rawLine.trim();
      if (!line || /^[#△\[\]-]/u.test(line)) return;

      const match = line.match(
        /^([^：:\n—]{1,40}?)(?:[（(]([^）)]*)[）)])?\s*(?:[:：]|——|--)\s*(.+)$/u,
      );
      if (!match) return;

      const speakerName = match[1].trim();
      if (
        !speakerName ||
        NON_SPEAKER_LABELS.has(speakerName) ||
        /[|/]/u.test(speakerName)
      ) {
        return;
      }

      const sourceText = unwrapText(match[3]);
      if (!sourceText) return;

      const emotion = match[2]?.trim() || null;
      dialogues.push({
        sequence: dialogues.length + 1,
        lineNumber: lineIndex + 1,
        speakerName,
        sourceText,
        emotion,
        dialogueType: classifyDialogueType(speakerName, emotion),
      });
    });

    return dialogues;
  }
}

export default ScriptDialogueParser;
