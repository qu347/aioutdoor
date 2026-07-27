import type { SpeakerType } from "@/services/localization/dialogue/types";

export type StructuredTtsLocale = "en-US";
export type StructuredTtsProviderId = "azure-speech" | "siliconflow";
export type StructuredTtsResponseFormat = "wav" | "mp3" | "opus" | "pcm";

export interface StructuredTtsRequest {
  dialogueId: string;
  text: string;
  targetLanguage: StructuredTtsLocale;
  voiceId: string;
  style: string | null;
  speakingRate: number | null;
  pitch: number | null;
  model?: string;
  gain?: number;
  responseFormat?: StructuredTtsResponseFormat;
  sampleRate?: number;
  stream?: boolean;
}

export interface StructuredTtsResult {
  dialogueId: string;
  provider: string;
  voiceId: string;
  outputPath: string;
  audioDuration: number;
  sampleRate: number;
  channels: number;
  codec: string;
  warnings: string[];
  model: string;
  rawOutputPath: string;
  rawAudio: AudioProbeResult;
  normalizedAudio: AudioProbeResult;
  providerTraceId: string | null;
  requestParameters: StructuredTtsPublicRequestParameters;
  cacheHit: boolean;
  retryCount: number;
}

export interface ProductionVoiceOutputFormat {
  container: "wav";
  codec: "pcm_s16le";
  sampleRate: 48000;
  channels: 1;
  providerRequestFormat: string;
}

export interface ProductionVoiceCatalogEntry {
  provider: StructuredTtsProviderId;
  voiceId: string;
  displayName: string;
  locale: string;
  genderMetadata: "female" | "male" | "neutral" | "unknown";
  styleCapability: boolean;
  supportedStyles: string[];
  ssmlCapability: boolean;
  rateCapability: boolean;
  pitchCapability: boolean;
  outputFormat: ProductionVoiceOutputFormat;
  availability: "available";
  productionApproved: false;
  source: "provider-preset" | "provider-live";
  localeCapability:
    | "verified"
    | "needs-real-preview-validation";
  licenseNotes: string;
}

export interface ProductionVoiceCatalogDocument {
  schemaVersion: "1.0";
  provider: StructuredTtsProviderId;
  targetLanguage: StructuredTtsLocale;
  providerAvailable: boolean;
  fetchedFromProvider: boolean;
  providerAuthenticated: boolean;
  model: string;
  voices: ProductionVoiceCatalogEntry[];
  requirements: {
    maleCandidates: number;
    femaleCandidates: number;
    groupFallbackCandidates: number;
    satisfied: boolean;
  };
  warnings: string[];
}

export interface AudioProbeResult {
  formatName: string;
  codec: string;
  sampleRate: number;
  channels: number;
  duration: number;
}

export interface StructuredTtsPublicRequestParameters {
  provider: StructuredTtsProviderId;
  model: string;
  input: string;
  voice: string;
  response_format: StructuredTtsResponseFormat;
  sample_rate: number;
  speed: number;
  gain: number;
  stream: boolean;
}

export interface ProviderSynthesisArtifact {
  provider: StructuredTtsProviderId;
  model: string;
  rawOutputPath: string;
  traceId: string | null;
  requestParameters: StructuredTtsPublicRequestParameters;
  retryCount?: number;
}

export type TtsDurationFitStatus =
  | "fits"
  | "slightly-over"
  | "materially-over"
  | "severely-over"
  | "missing-timing";

export interface TtsSegmentError {
  code: string;
  message: string;
  retryable: boolean;
}

export interface TtsSegmentManifestEntry {
  status: "completed" | "failed";
  sequence: number;
  dialogueId: string;
  shotId: number;
  characterId: number | null;
  characterName: string | null;
  characterAssetId: number | null;
  speakerType: SpeakerType;
  provider: "siliconflow";
  model: string;
  voiceId: string;
  voiceSource:
    | "character"
    | "group-fallback"
    | "narrator-fallback"
    | "unknown-fallback";
  targetLanguage: "en-US";
  translatedText: string;
  speed: number;
  gain: number;
  rawAudioPath: string | null;
  normalizedAudioPath: string | null;
  rawAudioSha256: string | null;
  normalizedAudioSha256: string | null;
  audioDuration: number | null;
  mediaShotStart: number | null;
  mediaShotEnd: number | null;
  allocatedDialogueStart: number | null;
  allocatedDialogueEnd: number | null;
  availableDuration: number | null;
  durationDifference: number | null;
  durationRatio: number | null;
  fitStatus: TtsDurationFitStatus | null;
  rawFfprobe: AudioProbeResult | null;
  ffprobe: AudioProbeResult | null;
  providerTraceId: string | null;
  requestParameters: StructuredTtsPublicRequestParameters | null;
  cacheKey: string;
  cacheHit: boolean;
  retryCount: number;
  error: TtsSegmentError | null;
  whisperxUsed: false;
  asrUsed: false;
  demucsUsed: false;
  warnings: string[];
}

export interface TtsSegmentManifest {
  schemaVersion: "1.0";
  projectId: number;
  episodeId: number;
  targetLanguage: "en-US";
  provider: "siliconflow";
  model: string;
  generatedAt: string;
  inputDialogueCount: number;
  segments: TtsSegmentManifestEntry[];
  summary: {
    completed: number;
    failed: number;
    cacheHits: number;
    providerCalls: number;
    ffprobeVerified: number;
  };
  warnings: string[];
}

export interface TtsDurationFitReport {
  schemaVersion: "1.0";
  projectId: number;
  episodeId: number;
  generatedAt: string;
  totalDialogues: number;
  completed: number;
  failed: number;
  fits: number;
  slightlyOver: number;
  materiallyOver: number;
  severelyOver: number;
  missingTiming: number;
  totalTtsDuration: number;
  totalAvailableDuration: number;
  longestOverrun: {
    dialogueId: string;
    seconds: number;
    ratio: number;
  } | null;
  averageDurationRatio: number | null;
  dialoguesRequiringRewrite: string[];
  dialoguesSuitableForMinorSpeedAdjustment: string[];
}

export interface ProductionVoicePreviewRequest extends StructuredTtsRequest {
  provider: StructuredTtsProviderId;
  projectId: number;
  episodeId: number;
  castingKey: string;
  characterId: number | null;
  characterName: string;
  outputPath: string;
  rawOutputPath: string;
}

export interface ProductionVoicePreviewResult {
  status: "completed" | "failed" | "skipped";
  projectId: number;
  episodeId: number;
  castingKey: string;
  characterId: number | null;
  characterName: string;
  dialogueId: string;
  originalText: string | null;
  text: string;
  provider: StructuredTtsProviderId;
  voiceId: string;
  targetLanguage: StructuredTtsLocale;
  outputPath: string;
  parameters: {
    model: string;
    style: string | null;
    speed: number;
    gain: number;
    responseFormat: StructuredTtsResponseFormat;
    requestedSampleRate: number;
    pitch: number | null;
  };
  rawOutputPath: string;
  rawFfprobe: AudioProbeResult | null;
  normalizedFfprobe: AudioProbeResult | null;
  providerTraceId: string | null;
  requestParameters: StructuredTtsPublicRequestParameters | null;
  englishEvaluation: {
    status: "not-reviewed" | "pass" | "fail";
    pronunciation: string;
    personNames: string;
    numbersAndPunctuation: string;
    longSentence: string;
    emotionPrompt: string;
    truncated: boolean | null;
    notes: string[];
  };
  errorCode: string | null;
  errorMessage: string | null;
  warnings: string[];
  whisperxUsed: false;
  asrUsed: false;
  demucsUsed: false;
}

export interface ProductionVoicePreviewManifest {
  schemaVersion: "1.0";
  projectId: number;
  episodeId: number;
  targetLanguage: StructuredTtsLocale;
  provider: StructuredTtsProviderId;
  model: string;
  generatedAt: string;
  catalogFile: string;
  previews: ProductionVoicePreviewResult[];
  warnings: string[];
}

export interface Phase3bReadinessDocument {
  schemaVersion: "1.0";
  providerAvailable: boolean;
  primaryProvider: StructuredTtsProviderId;
  providerAuthenticated: boolean;
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  voiceCatalogCount: number;
  enabledCharacterMappings: number;
  requiredCharacterMappings: number;
  groupFallbackEnabled: boolean;
  allMappingsManual: boolean;
  previewFormatVerified: boolean;
  requiredPreviewRoles: number;
  rolesWithTwoPreviews: number;
  successfulPresetVoices: number;
  requiredSuccessfulPresetVoices: number;
  englishCapabilityValidated: boolean;
  structuredTtsSkipsWhisperX: true;
  structuredTtsSkipsAsr: true;
  structuredTtsSkipsDemucs: true;
  readyForPhase3B: boolean;
  blockers: string[];
}
