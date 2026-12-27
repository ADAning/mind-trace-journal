import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bundle = await build({
  entryPoints: [path.join(root, "src", "llm-contract.ts")],
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  target: "es2022"
});
const moduleUrl = `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString("base64")}`;
// The URL is generated from the local esbuild output immediately above.
// eslint-disable-next-line no-unsanitized/method -- The URL is generated from the local bundle above.
const contract = await import(moduleUrl);
const metadataBundle = await build({
  entryPoints: [path.join(root, "src", "llm-metadata.ts")],
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  target: "es2022"
});
const metadataUrl = `data:text/javascript;base64,${Buffer.from(metadataBundle.outputFiles[0].contents).toString("base64")}`;
// The URL is generated from the local esbuild output immediately above.
// eslint-disable-next-line no-unsanitized/method -- The URL is generated from the local bundle above.
const metadata = await import(metadataUrl);
const providersSource = await fs.readFile(path.join(root, "src", "providers.ts"), "utf8");

assert.deepEqual(contract.chatCompletionStructuredOutputParams("deepseek", "journal"), {
  response_format: { type: "json_object" }
});
assert.deepEqual(contract.chatCompletionStructuredOutputParams("deepseek", "repair"), {
  response_format: { type: "json_object" }
});
assert.deepEqual(contract.chatCompletionStructuredOutputParams("deepseek", "weekly-report"), {
  response_format: { type: "json_object" }
});
assert.deepEqual(contract.chatCompletionStructuredOutputParams("deepseek", "monthly-report"), {
  response_format: { type: "json_object" }
});
assert.deepEqual(contract.chatCompletionStructuredOutputParams("deepseek", "test"), {});
assert.deepEqual(contract.chatCompletionStructuredOutputParams("kimi", "journal"), {
  response_format: { type: "json_object" }
});
assert.deepEqual(contract.chatCompletionStructuredOutputParams("qwen", "journal"), {
  response_format: { type: "json_object" }
});
assert.deepEqual(contract.chatCompletionStructuredOutputParams("openai-compatible", "journal"), {});
assert.doesNotMatch(providersSource, /max_output_tokens\s*:/);
assert.doesNotMatch(providersSource, /maxOutputTokens\s*[,}]/);
assert.doesNotMatch(providersSource, /\bmax_tokens\s*:/);
assert.doesNotMatch(providersSource, /anthropicMaxTokens|ANTHROPIC_MAX_TOKENS/);
assert.deepEqual(contract.openAiStructuredOutputParams("journal"), {
  text: { format: { type: "json_object" } }
});
assert.deepEqual(contract.openAiStructuredOutputParams("test"), {});
assert.deepEqual(contract.geminiStructuredOutputParams("journal"), {
  responseMimeType: "application/json"
});
assert.deepEqual(contract.geminiStructuredOutputParams("test"), {});
assert.equal(contract.anthropicStructuredOutputParams("journal").tools[0].name, contract.ANTHROPIC_JSON_TOOL_NAME);
assert.deepEqual(contract.anthropicStructuredOutputParams("journal").tool_choice, {
  type: "tool",
  name: contract.ANTHROPIC_JSON_TOOL_NAME,
  disable_parallel_tool_use: true
});
assert.deepEqual(contract.anthropicStructuredOutputParams("test"), {});
assert.equal(contract.openAiIncompleteMessage("completed", undefined), null);
assert.match(contract.openAiIncompleteMessage("incomplete", "max_output_tokens"), /截断/);
assert.equal(contract.isRecoverableOutputTruncation("openai", "max_output_tokens"), true);
assert.equal(contract.isRecoverableOutputTruncation("openai", "content_filter"), false);
assert.equal(contract.anthropicStopReasonMessage("tool_use"), null);
assert.match(contract.anthropicStopReasonMessage("max_tokens"), /截断/);
assert.equal(contract.isRecoverableOutputTruncation("anthropic", "max_tokens"), true);
assert.equal(contract.isRecoverableOutputTruncation("anthropic", "refusal"), false);
assert.equal(contract.geminiFinishReasonMessage("STOP"), null);
assert.match(contract.geminiFinishReasonMessage("MAX_TOKENS"), /截断/);
assert.equal(contract.isRecoverableOutputTruncation("gemini", "MAX_TOKENS"), true);
assert.equal(contract.isRecoverableOutputTruncation("gemini", "SAFETY"), false);
assert.equal(contract.chatCompletionFinishReasonMessage("DeepSeek", "stop"), null);
assert.equal(contract.chatCompletionFinishReasonMessage("DeepSeek", "length"), null);
assert.equal(contract.isRecoverableOutputTruncation("deepseek", "length"), true);
assert.equal(contract.isRecoverableOutputTruncation("kimi", "length"), true);
assert.equal(contract.isRecoverableOutputTruncation("qwen", "length"), true);
assert.equal(contract.isRecoverableOutputTruncation("openai-compatible", "length"), true);
assert.equal(contract.chatCompletionFinishReasonMessage("Kimi", "length"), null);
assert.equal(contract.chatCompletionFinishReasonMessage("Qwen", "length"), null);
assert.equal(contract.chatCompletionFinishReasonMessage("OpenAI-compatible", "length"), null);

assert.deepEqual(metadata.normalizeLlmGenerationMetadata({ provider: " openai ", model: " gpt-5-mini " }), {
  provider: "openai",
  model: "gpt-5-mini"
});
assert.equal(metadata.normalizeLlmGenerationMetadata({ provider: "openai", model: "" }), null);
assert.deepEqual(metadata.llmFrontmatterLines({ provider: "anthropic", model: "claude-sonnet-4-5" }), [
  'llm-provider: "anthropic"',
  'llm-model: "claude-sonnet-4-5"'
]);
assert.deepEqual(metadata.llmCollectionFrontmatterLines([
  { provider: "openai", model: "gpt-5-mini" },
  { provider: "openai", model: "gpt-5-mini" },
  { provider: "anthropic", model: "claude-sonnet-4-5" }
]), [
  'llm-providers: ["openai", "anthropic"]',
  'llm-models: ["gpt-5-mini", "claude-sonnet-4-5"]'
]);

process.stdout.write("Provider contract checks passed.\n");
