export type TimingMode = "none" | "shot-nominal" | "media-exact";

export type DialogueTimingSource =
  | "missing"
  | "shot-duration-derived"
  | "media-probed"
  | "render-manifest";

export type SpeakerType = "character" | "narrator" | "group" | "unknown";

export type DialogueType = "dialogue" | "os" | "vo" | "screen-text" | "system";

export type DialogueWarningCode =
  | "DIALOGUE_PARSE_FAILED"
  | "DIALOGUE_PARTIALLY_PARSED"
  | "SPEAKER_UNRESOLVED"
  | "SPEAKER_AMBIGUOUS"
  | "SCRIPT_DIALOGUE_PARSE_FAILED"
  | "SCRIPT_ONLY_DIALOGUE"
  | "STORYBOARD_ONLY_DIALOGUE";

export interface DialogueWarning {
  code: DialogueWarningCode;
  message: string;
  shotId?: number;
  shotIndex?: number;
  dialogueId?: string;
  rawText?: string;
  details?: Record<string, unknown>;
}

export interface SceneAssetReference {
  assetId: number;
  name: string;
  describe: string | null;
}

export interface UnifiedShotReference {
  shotId: number;
  shotIndex: number;
  trackId: number | null;
  shotDuration: number | null;
  sceneAssets: SceneAssetReference[];
}

export interface DialogueSourceReference {
  table: "o_script" | "o_storyboard";
  recordId: number;
  field: "content" | "videoDesc";
}

export interface UnifiedDialogue {
  dialogueId: string;
  sequence: number;
  projectId: number;
  episodeId: number;
  shotId: number;
  shotIndex: number;
  trackId: number | null;
  lineIndexInShot: number;
  speakerName: string;
  speakerType: SpeakerType;
  characterId: number | null;
  characterAssetId: number | null;
  characterName: string | null;
  dialogueType: DialogueType;
  sourceText: string;
  emotion: string | null;
  sceneAssets: SceneAssetReference[];
  shotDuration: number | null;
  startTime: null;
  endTime: null;
  duration: null;
  timingSource: "missing";
  sourceReferences: DialogueSourceReference[];
}

export interface DialogueCoverageSummary {
  totalShots: number;
  dialogueCount: number;
  parsedDialogueCount: number;
  resolvedSpeakerCount: number;
  unresolvedSpeakerCount: number;
  speakerResolutionRate: number;
  scriptDialogueCount: number;
  scriptOnlyDialogueCount: number;
  storyboardOnlyDialogueCount: number;
  warningCount: number;
}

export interface UnifiedDialogueDocument {
  schemaVersion: "1.0";
  provider: "toonflow-structured-script";
  projectId: number;
  projectName: string | null;
  episodeId: number;
  episodeName: string | null;
  sourceLanguage: string;
  timingMode: "none";
  createdAt: string;
  shots: UnifiedShotReference[];
  dialogues: UnifiedDialogue[];
  coverage: DialogueCoverageSummary;
  warnings: DialogueWarning[];
}

export interface TranslatedDialogue extends UnifiedDialogue {
  targetLanguage: string;
  translatedText: string;
}

export interface TranslatedDialogueDocument
  extends Omit<UnifiedDialogueDocument, "dialogues"> {
  translationProvider: "toonflow-text-model";
  translationModel: string;
  targetLanguage: string;
  translatedAt: string;
  dialogues: TranslatedDialogue[];
}

export interface NominalSubtitleCue {
  index: number;
  shotId: number;
  startTime: number;
  endTime: number;
  text: string;
}

export interface NominalSubtitleResult {
  timingMode: "shot-nominal";
  timingSource: "shot-duration-derived";
  warning: string;
  cues: NominalSubtitleCue[];
  srt: string;
}
