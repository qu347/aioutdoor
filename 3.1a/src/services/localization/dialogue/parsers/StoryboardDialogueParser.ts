import type {
  DialogueType,
  DialogueWarning,
} from "@/services/localization/dialogue/types";

export interface ParsedStoryboardDialogue {
  speakerName: string;
  sourceText: string;
  emotion: string | null;
  dialogueType: DialogueType;
  rawText: string;
}

export interface StoryboardDialogueParseResult {
  dialogues: ParsedStoryboardDialogue[];
  warnings: DialogueWarning[];
  dialogueCandidateCount: number;
  hasExplicitNoDialogue: boolean;
}

const QUOTED_TEXT_PATTERN = /『([^』]*)』|「([^」]*)」|“([^”]*)”|"([^"]*)"|'([^']*)'/gu;
const DIALOGUE_MARKER_PATTERN = /台词\s*[:：]/gu;
const STOP_PATTERN = /(?:音效|环境音|关联资产)\s*[:：]|无音效/gu;
const NO_DIALOGUE_PATTERN = /(?:^|[。；;，,\s])无台词(?:[。；;，,\s]|$)/u;

function quotedValue(match: RegExpExecArray): string {
  return (match.slice(1).find((value) => value !== undefined) ?? "").trim();
}

function stripSeparators(value: string): string {
  return value.replace(/^[\s；;，,。.!！?？]+|[\s；;，,。.!！?？]+$/gu, "");
}

function classifyDialogueType(speakerName: string, emotion: string | null): DialogueType {
  const marker = `${speakerName} ${emotion ?? ""}`;
  if (/(?:\bOS\b|内心|独白)/iu.test(marker)) return "os";
  if (/(?:\bVO\b|画外音)/iu.test(marker)) return "vo";
  return "dialogue";
}

function parseDialogueSegment(segment: string): {
  dialogues: ParsedStoryboardDialogue[];
  leftover: string;
} {
  const dialogues: ParsedStoryboardDialogue[] = [];
  let previousQuoteEnd = 0;

  QUOTED_TEXT_PATTERN.lastIndex = 0;
  for (let match = QUOTED_TEXT_PATTERN.exec(segment); match; match = QUOTED_TEXT_PATTERN.exec(segment)) {
    const rawPrefix = segment.slice(previousQuoteEnd, match.index);
    const prefix = stripSeparators(rawPrefix);
    const colonIndex = Math.max(prefix.lastIndexOf("："), prefix.lastIndexOf(":"));
    if (colonIndex < 1) {
      previousQuoteEnd = match.index + match[0].length;
      continue;
    }

    const speakerAndEmotion = prefix.slice(0, colonIndex).trim();
    const emotionMatch = speakerAndEmotion.match(/^(.*?)[（(]([^）)]*)[）)]$/u);
    const speakerName = (emotionMatch?.[1] ?? speakerAndEmotion).trim();
    const emotion = emotionMatch?.[2]?.trim() || null;
    const sourceText = quotedValue(match);

    if (speakerName && sourceText) {
      dialogues.push({
        speakerName,
        sourceText,
        emotion,
        dialogueType: classifyDialogueType(speakerName, emotion),
        rawText: `${prefix}${match[0]}`,
      });
      previousQuoteEnd = match.index + match[0].length;
    }
  }

  const leftover = stripSeparators(segment.slice(previousQuoteEnd));
  return { dialogues, leftover };
}

function segmentEnd(videoDesc: string, start: number, nextMarkerStart: number): number {
  let end = nextMarkerStart;
  STOP_PATTERN.lastIndex = start;
  const stopMatch = STOP_PATTERN.exec(videoDesc);
  if (stopMatch && stopMatch.index < end) end = stopMatch.index;
  return end;
}

export class StoryboardDialogueParser {
  parse(videoDesc: string): StoryboardDialogueParseResult {
    const warnings: DialogueWarning[] = [];
    const dialogues: ParsedStoryboardDialogue[] = [];
    const markers = [...videoDesc.matchAll(DIALOGUE_MARKER_PATTERN)];
    let dialogueCandidateCount = 0;

    if (markers.length === 0) {
      const hasExplicitNoDialogue = NO_DIALOGUE_PATTERN.test(videoDesc);
      if (/台词/u.test(videoDesc) && !hasExplicitNoDialogue) {
        warnings.push({
          code: "DIALOGUE_PARSE_FAILED",
          message: "发现“台词”文本，但没有识别到“台词：”结构。",
          rawText: videoDesc,
        });
        dialogueCandidateCount = 1;
      }
      return {
        dialogues,
        warnings,
        dialogueCandidateCount,
        hasExplicitNoDialogue,
      };
    }

    markers.forEach((marker, markerIndex) => {
      const start = (marker.index ?? 0) + marker[0].length;
      const nextMarkerStart = markers[markerIndex + 1]?.index ?? videoDesc.length;
      const end = segmentEnd(videoDesc, start, nextMarkerStart);
      const segment = videoDesc.slice(start, end).trim();

      if (/^(?:无|无台词|none|no\s+dialogue)[。；;，,\s]*$/iu.test(segment)) return;

      const parsed = parseDialogueSegment(segment);
      if (parsed.dialogues.length === 0) {
        dialogueCandidateCount += 1;
        warnings.push({
          code: "DIALOGUE_PARSE_FAILED",
          message: "台词段存在，但无法安全解析 speaker 和带引号的文本。",
          rawText: segment,
        });
        return;
      }

      dialogueCandidateCount += parsed.dialogues.length;
      dialogues.push(...parsed.dialogues);
      if (parsed.leftover) {
        warnings.push({
          code: "DIALOGUE_PARTIALLY_PARSED",
          message: "台词段仅部分解析，剩余文本未做猜测。",
          rawText: parsed.leftover,
        });
      }
    });

    return {
      dialogues,
      warnings,
      dialogueCandidateCount,
      hasExplicitNoDialogue: false,
    };
  }
}

export default StoryboardDialogueParser;
