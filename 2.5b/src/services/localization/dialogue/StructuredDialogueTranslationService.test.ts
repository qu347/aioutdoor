import test from "node:test";
import assert from "node:assert/strict";
import StructuredDialogueTranslationService, {
  parseTranslationItems,
} from "./StructuredDialogueTranslationService";
import StructuredScriptAdapter from "./StructuredScriptAdapter";
import type { DialogueSourceRepository } from "./repositories/ToonFlowDialogueRepository";

test("translation parser accepts fenced JSON without accepting extra records", () => {
  const parsed = parseTranslationItems(
    '```json\n[{"dialogueId":"d1","translatedText":"Hello"}]\n```',
  );
  assert.deepEqual(parsed, [{ dialogueId: "d1", translatedText: "Hello" }]);
});

test("translation preserves structured metadata", async () => {
  const repository: DialogueSourceRepository = {
    async loadEpisode() {
      return {
        project: { id: 1, name: "P" },
        script: {
          id: 2,
          projectId: 1,
          name: "E",
          content: "林寒：你好。",
        },
        storyboards: [
          {
            id: 3,
            index: 0,
            trackId: 4,
            duration: "2",
            videoDesc: "台词：林寒：『你好。』",
          },
        ],
        assets: [
          {
            id: 5,
            name: "林寒",
            type: "role",
            describe: null,
            assetsId: null,
          },
        ],
        storyboardAssetLinks: [{ storyboardId: 3, assetId: 5 }],
        scriptAssetLinks: [{ scriptId: 2, assetId: 5 }],
      };
    },
  };
  const source = await new StructuredScriptAdapter(repository).extract(1, 2);
  const translator = new StructuredDialogueTranslationService(
    "deepseek:test",
    async () =>
      JSON.stringify([
        {
          dialogueId: source.dialogues[0].dialogueId,
          translatedText: "Hello.",
        },
      ]),
  );
  const translated = await translator.translate(source, "en-US");
  assert.equal(translated.dialogues[0].translatedText, "Hello.");
  assert.equal(translated.dialogues[0].shotId, 3);
  assert.equal(translated.dialogues[0].characterId, 5);
  assert.equal(translated.targetLanguage, "en-US");
});
