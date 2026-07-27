import test from "node:test";
import assert from "node:assert/strict";
import StructuredScriptAdapter from "./StructuredScriptAdapter";
import type {
  DialogueSourceRepository,
  ToonFlowDialogueSource,
} from "./repositories/ToonFlowDialogueRepository";

const source: ToonFlowDialogueSource = {
  project: { id: 10, name: "Test" },
  script: {
    id: 20,
    projectId: 10,
    name: "EP01",
    content: [
      "林寒：第一句和第二句。",
      "众护卫（齐声）：恭迎龙王归位！",
    ].join("\n"),
  },
  storyboards: [
    {
      id: 30,
      index: 0,
      trackId: 40,
      duration: "3",
      videoDesc:
        "台词：林寒：『第一句』；林寒（平静）：『和第二句。』关联资产：龙王战袍。",
    },
    {
      id: 31,
      index: 1,
      trackId: 41,
      duration: "2",
      videoDesc: "台词：众护卫（齐声）：『恭迎龙王归位！』无音效。",
    },
  ],
  assets: [
    {
      id: 1,
      name: "林寒",
      type: "role",
      describe: null,
      assetsId: null,
    },
    {
      id: 2,
      name: "龙王战袍",
      type: "role",
      describe: null,
      assetsId: 1,
    },
    {
      id: 3,
      name: "龙王殿",
      type: "scene",
      describe: "大殿",
      assetsId: null,
    },
  ],
  storyboardAssetLinks: [
    { storyboardId: 30, assetId: 2 },
    { storyboardId: 30, assetId: 3 },
    { storyboardId: 31, assetId: 2 },
    { storyboardId: 31, assetId: 3 },
  ],
  scriptAssetLinks: [
    { scriptId: 20, assetId: 1 },
    { scriptId: 20, assetId: 2 },
    { scriptId: 20, assetId: 3 },
  ],
};

const repository: DialogueSourceRepository = {
  async loadEpisode() {
    return source;
  },
};

test("adapter normalizes derived character assets and keeps missing timing null", async () => {
  const result = await new StructuredScriptAdapter(repository).extract(10, 20);
  assert.equal(result.coverage.totalShots, 2);
  assert.equal(result.coverage.dialogueCount, 3);
  assert.equal(result.coverage.parsedDialogueCount, 3);
  assert.equal(result.dialogues[0].characterAssetId, 2);
  assert.equal(result.dialogues[0].characterId, 1);
  assert.equal(result.dialogues[0].characterName, "林寒");
  assert.equal(result.dialogues[0].startTime, null);
  assert.equal(result.dialogues[0].endTime, null);
  assert.equal(result.dialogues[0].duration, null);
  assert.equal(result.dialogues[0].timingSource, "missing");
  assert.equal(result.timingMode, "none");
});

test("adapter classifies unresolved group speaker and reports coverage", async () => {
  const result = await new StructuredScriptAdapter(repository).extract(10, 20);
  const group = result.dialogues.find(
    (dialogue) => dialogue.speakerName === "众护卫",
  );
  assert.equal(group?.speakerType, "group");
  assert.equal(group?.characterId, null);
  assert.equal(result.coverage.resolvedSpeakerCount, 2);
  assert.equal(result.coverage.unresolvedSpeakerCount, 1);
  assert.equal(result.coverage.scriptOnlyDialogueCount, 0);
  assert.equal(result.coverage.storyboardOnlyDialogueCount, 0);
  assert.ok(
    result.warnings.some((warning) => warning.code === "SPEAKER_UNRESOLVED"),
  );
});

test("structured dialogue pipeline uses ToonFlow data without WhisperX or ASR", async () => {
  const result = await new StructuredScriptAdapter(repository).extract(10, 20);
  assert.equal(result.provider, "toonflow-structured-script");
  assert.equal(result.timingMode, "none");
  assert.ok(result.dialogues.length > 0);
});
