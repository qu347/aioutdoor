import test from "node:test";
import assert from "node:assert/strict";
import CharacterVoiceMappingService from "./CharacterVoiceMappingService";
import type { TranslatedDialogueDocument } from "../dialogue/types";
import type {
  BuildCharacterVoiceMappingInput,
  VoiceCatalogEntry,
} from "./types";

const catalog: VoiceCatalogEntry[] = [
  {
    provider: "test-provider",
    voiceId: "en-voice",
    displayName: "English Voice",
    locale: "en-US",
    genderMetadata: "unknown",
    styleCapability: [],
    ssmlCapability: false,
    sampleRate: 24000,
    availability: "available",
    licenseNotes: "test",
  },
  {
    provider: "test-provider",
    voiceId: "zh-voice",
    displayName: "Chinese Voice",
    locale: "zh-CN",
    genderMetadata: "unknown",
    styleCapability: [],
    ssmlCapability: false,
    sampleRate: 24000,
    availability: "available",
    licenseNotes: "test",
  },
];

function document(): TranslatedDialogueDocument {
  return {
    schemaVersion: "1.0",
    provider: "toonflow-structured-script",
    projectId: 1,
    projectName: "test",
    episodeId: 2,
    episodeName: "episode",
    sourceLanguage: "zh-CN",
    targetLanguage: "en-US",
    timingMode: "none",
    createdAt: "ignored",
    translatedAt: "ignored",
    translationProvider: "toonflow-text-model",
    translationModel: "test",
    shots: [],
    coverage: {} as never,
    warnings: [],
    dialogues: [
      {
        dialogueId: "root",
        speakerName: "Hero",
        speakerType: "character",
        characterId: 10,
        characterAssetId: 10,
        characterName: "Hero",
      },
      {
        dialogueId: "derived",
        speakerName: "Hero",
        speakerType: "character",
        characterId: 10,
        characterAssetId: 99,
        characterName: "Hero",
      },
      {
        dialogueId: "same-name-other-id",
        speakerName: "Hero",
        speakerType: "character",
        characterId: 11,
        characterAssetId: 11,
        characterName: "Hero",
      },
      {
        dialogueId: "group",
        speakerName: "Crowd",
        speakerType: "group",
        characterId: null,
        characterAssetId: null,
        characterName: null,
      },
      {
        dialogueId: "narrator",
        speakerName: "Narrator",
        speakerType: "narrator",
        characterId: null,
        characterAssetId: null,
        characterName: null,
      },
      {
        dialogueId: "unknown",
        speakerName: "Someone",
        speakerType: "unknown",
        characterId: null,
        characterAssetId: null,
        characterName: null,
      },
    ],
  } as unknown as TranslatedDialogueDocument;
}

function input(
  overrides: Partial<BuildCharacterVoiceMappingInput> = {},
): BuildCharacterVoiceMappingInput {
  return {
    dialogues: document(),
    provider: "test-provider",
    targetLanguage: "en-US",
    mappings: [
      {
        characterId: 10,
        characterName: "Hero",
        voiceId: "en-voice",
        enabled: true,
        source: "manual",
      },
      {
        characterId: 11,
        characterName: "Hero",
        voiceId: "en-voice",
        enabled: true,
        source: "manual",
      },
    ],
    fallbacks: {
      groupVoiceId: "group-voice",
      narratorVoiceId: "narrator-voice",
      unknownVoiceId: null,
    },
    catalog,
    ...overrides,
  };
}

test("root character and derived assets resolve to one mapping", () => {
  const service = new CharacterVoiceMappingService();
  const mapping = service.build(input());
  assert.equal(mapping.mappings.length, 2);
  assert.equal(
    service.resolve(document().dialogues[0], mapping).voiceId,
    "en-voice",
  );
  assert.equal(
    service.resolve(document().dialogues[1], mapping).voiceId,
    "en-voice",
  );
});

test("same character name with different ids is not merged", () => {
  const mapping = new CharacterVoiceMappingService().build(input());
  assert.deepEqual(
    mapping.mappings.map((item) => item.characterId),
    [10, 11],
  );
});

test("group and narrator use explicit fallbacks while unknown is not guessed", () => {
  const service = new CharacterVoiceMappingService();
  const mapping = service.build(input());
  assert.equal(
    service.resolve(document().dialogues[3], mapping).source,
    "group-fallback",
  );
  assert.equal(
    service.resolve(document().dialogues[4], mapping).source,
    "narrator-fallback",
  );
  const unknown = service.resolve(document().dialogues[5], mapping);
  assert.equal(unknown.voiceId, null);
  assert.equal(unknown.source, "missing");
});

test("missing voiceId produces a warning", () => {
  const source = input({
    mappings: [
      {
        characterId: 10,
        characterName: "Hero",
        voiceId: "",
        source: "manual",
      },
    ],
  });
  const mapping = new CharacterVoiceMappingService().build(source);
  assert.ok(
    mapping.warnings.some(
      (warning) => warning.code === "MISSING_VOICE_ID",
    ),
  );
});

test("voice with unsupported locale is rejected", () => {
  const source = input({
    mappings: [
      {
        characterId: 10,
        characterName: "Hero",
        voiceId: "zh-voice",
        source: "manual",
      },
    ],
  });
  const mapping = new CharacterVoiceMappingService().build(source);
  assert.equal(
    mapping.mappings.some((item) => item.characterId === 10),
    false,
  );
  assert.ok(
    mapping.warnings.some(
      (warning) => warning.code === "VOICE_LOCALE_UNSUPPORTED",
    ),
  );
});

test("mapping generation is deterministic", () => {
  const service = new CharacterVoiceMappingService();
  assert.deepEqual(service.build(input()), service.build(input()));
});
