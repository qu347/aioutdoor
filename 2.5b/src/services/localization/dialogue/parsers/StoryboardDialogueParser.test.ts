import test from "node:test";
import assert from "node:assert/strict";
import StoryboardDialogueParser from "./StoryboardDialogueParser";

const parser = new StoryboardDialogueParser();

test("parses a dialogue with emotion and Chinese book-title quotes", () => {
  const result = parser.parse(
    "画面描述。台词：苏瑶（冷漠）：『林寒，三年了。』音效：脚步声。",
  );
  assert.deepEqual(result.dialogues, [
    {
      speakerName: "苏瑶",
      sourceText: "林寒，三年了。",
      emotion: "冷漠",
      dialogueType: "dialogue",
      rawText: "苏瑶（冷漠）：『林寒，三年了。』",
    },
  ]);
  assert.equal(result.warnings.length, 0);
});

test("parses no-emotion dialogue with English punctuation and quotes", () => {
  const result = parser.parse('Dialogue setup. 台词: 林寒: "事情结束了。" 环境音：风声。');
  assert.equal(result.dialogues.length, 1);
  assert.equal(result.dialogues[0].speakerName, "林寒");
  assert.equal(result.dialogues[0].emotion, null);
  assert.equal(result.dialogues[0].sourceText, "事情结束了。");
});

test("parses multiple dialogues in one shot with mixed quotes", () => {
  const result = parser.parse(
    "台词：林寒：『别动。』；苏瑶（惊讶）: “为什么？” 无音效。关联资产：林寒。",
  );
  assert.equal(result.dialogues.length, 2);
  assert.deepEqual(
    result.dialogues.map(({ speakerName, sourceText, emotion }) => ({
      speakerName,
      sourceText,
      emotion,
    })),
    [
      { speakerName: "林寒", sourceText: "别动。", emotion: null },
      { speakerName: "苏瑶", sourceText: "为什么？", emotion: "惊讶" },
    ],
  );
  assert.equal(result.warnings.length, 0);
});

test("treats explicit no-dialogue shot as valid", () => {
  const result = parser.parse("人物走进房间。无台词。环境音：脚步声。");
  assert.equal(result.dialogues.length, 0);
  assert.equal(result.hasExplicitNoDialogue, true);
  assert.equal(result.warnings.length, 0);
});

test("returns a warning instead of guessing malformed dialogue", () => {
  const result = parser.parse("台词：林寒说了没有引号的内容。音效：无。");
  assert.equal(result.dialogues.length, 0);
  assert.equal(result.dialogueCandidateCount, 1);
  assert.equal(result.warnings[0]?.code, "DIALOGUE_PARSE_FAILED");
});
