import type {
  SpeakerType,
  TranslatedDialogue,
  TranslatedDialogueDocument,
} from "@/services/localization/dialogue/types";

export type VoiceMappingWarningCode =
  | "DUPLICATE_CHARACTER_MAPPING"
  | "MISSING_CHARACTER_MAPPING"
  | "MISSING_VOICE_ID"
  | "VOICE_NOT_IN_CATALOG"
  | "VOICE_LOCALE_UNSUPPORTED"
  | "GROUP_FALLBACK_MISSING"
  | "NARRATOR_FALLBACK_MISSING"
  | "UNKNOWN_FALLBACK_MISSING"
  | "SUGGESTION_REQUIRES_CONFIRMATION";

export interface VoiceMappingWarning {
  code: VoiceMappingWarningCode;
  message: string;
  characterId?: number;
  dialogueId?: string;
  speakerType?: SpeakerType;
  details?: Record<string, unknown>;
}

export interface CharacterVoiceMapping {
  characterId: number;
  characterName: string;
  voiceId: string;
  provider: string;
  targetLanguage: "en-US";
  enabled: boolean;
  style: string | null;
  speakingRate: number | null;
  pitch: number | null;
  source: "manual" | "suggested";
}

export interface CharacterVoiceFallbacks {
  narratorVoiceId: string | null;
  groupVoiceId: string | null;
  unknownVoiceId: string | null;
}

export interface CharacterVoiceMappingDocument {
  schemaVersion: "1.0";
  projectId: number;
  episodeId: number;
  targetLanguage: "en-US";
  provider: string;
  mappings: CharacterVoiceMapping[];
  fallbacks: CharacterVoiceFallbacks;
  warnings: VoiceMappingWarning[];
}

export type VoiceAvailability =
  | "available"
  | "unavailable"
  | "requires-credentials";

export interface VoiceCatalogEntry {
  provider: string;
  voiceId: string;
  displayName: string;
  locale: string;
  genderMetadata: "female" | "male" | "neutral" | "unknown";
  styleCapability: string[];
  ssmlCapability: boolean;
  sampleRate: number | null;
  availability: VoiceAvailability;
  licenseNotes: string;
}

export interface VoiceCatalogDocument {
  schemaVersion: "1.0";
  targetLanguage: "en-US";
  voices: VoiceCatalogEntry[];
  warnings: string[];
}

export interface CharacterVoiceMappingInput {
  characterId: number;
  characterName: string;
  voiceId: string;
  enabled?: boolean;
  style?: string | null;
  speakingRate?: number | null;
  pitch?: number | null;
  source: "manual" | "suggested";
}

export interface BuildCharacterVoiceMappingInput {
  dialogues: TranslatedDialogueDocument;
  provider: string;
  targetLanguage: "en-US";
  mappings: CharacterVoiceMappingInput[];
  fallbacks: CharacterVoiceFallbacks;
  catalog?: VoiceCatalogEntry[];
}

export interface ResolvedDialogueVoice {
  dialogueId: string;
  speakerType: SpeakerType;
  characterId: number | null;
  voiceId: string | null;
  source: "character" | "narrator-fallback" | "group-fallback" | "unknown-fallback" | "missing";
  warning: VoiceMappingWarning | null;
}

export interface VoicePreviewRequest {
  projectId: number;
  episodeId: number;
  characterId: number;
  characterName: string;
  dialogueId: string;
  text: string;
  provider: string;
  voiceId: string;
  targetLanguage: "en-US";
  outputFile: string;
  style: string | null;
  speakingRate: number | null;
  pitch: number | null;
}

export interface VoicePreviewResult {
  status: "completed" | "failed";
  projectId: number;
  episodeId: number;
  characterId: number;
  characterName: string;
  dialogueId: string;
  text: string;
  provider: string;
  voiceId: string;
  targetLanguage: "en-US";
  outputFile: string;
  parameters: {
    style: string | null;
    speakingRate: number | null;
    pitch: number | null;
  };
  format: "wav";
  codec: string | null;
  sampleRate: number | null;
  channels: number | null;
  duration: number | null;
  errorCode: string | null;
  errorMessage: string | null;
  warnings: string[];
  whisperxUsed: false;
  asrUsed: false;
}

export interface VoicePreviewManifest {
  schemaVersion: "1.0";
  projectId: number;
  episodeId: number;
  targetLanguage: "en-US";
  generatedAt: string;
  catalogFile: string;
  mappingFile: string;
  previews: VoicePreviewResult[];
  warnings: string[];
}

export type VoiceDialogue = Pick<
  TranslatedDialogue,
  "dialogueId" | "speakerType" | "characterId"
>;
