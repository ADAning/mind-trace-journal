export { ANTHROPIC_JSON_TOOL_NAME, anthropicStopReasonMessage, anthropicStructuredOutputParams, chatCompletionFinishReasonMessage, chatCompletionStructuredOutputParams, geminiFinishReasonMessage, geminiStructuredOutputParams, isRecoverableOutputTruncation, openAiIncompleteMessage, openAiStructuredOutputParams, operationRequiresJson };

const ANTHROPIC_JSON_TOOL_NAME = "return_json";

const JSON_OPERATIONS = new Set([
  "follow-up",
  "journal",
  "repair",
  "weekly-report",
  "monthly-report",
  "observation",
  "event-backfill",
  "history-answer"
]);

function operationRequiresJson(operation) {
  return JSON_OPERATIONS.has(operation);
}

function isRecoverableOutputTruncation(kind, reason) {
  switch (kind) {
    case "openai":
      return reason === "max_output_tokens";
    case "anthropic":
      return reason === "max_tokens" || reason === "model_context_window_exceeded";
    case "gemini":
      return reason === "MAX_TOKENS";
    case "kimi":
    case "deepseek":
    case "qwen":
    case "openai-compatible":
      return reason === "length";
    default:
      return false;
  }
}

function chatCompletionStructuredOutputParams(kind, operation) {
  if (!operationRequiresJson(operation) || !["kimi", "deepseek", "qwen"].includes(kind)) {
    return {};
  }
  return {
    response_format: { type: "json_object" }
  };
}

function openAiStructuredOutputParams(operation) {
  if (!operationRequiresJson(operation)) {
    return {};
  }
  return {
    text: {
      format: { type: "json_object" }
    }
  };
}

function geminiStructuredOutputParams(operation) {
  if (!operationRequiresJson(operation)) {
    return {};
  }
  return {
    responseMimeType: "application/json"
  };
}

function anthropicStructuredOutputParams(operation) {
  if (!operationRequiresJson(operation)) {
    return {};
  }
  return {
    tools: [{
      name: ANTHROPIC_JSON_TOOL_NAME,
      description: "Return the complete requested result as one JSON object. Follow the field structure and constraints in the system prompt exactly.",
      input_schema: {
        type: "object"
      }
    }],
    tool_choice: {
      type: "tool",
      name: ANTHROPIC_JSON_TOOL_NAME,
      disable_parallel_tool_use: true
    }
  };
}

function openAiIncompleteMessage(status, reason) {
  if (status !== "incomplete") {
    return null;
  }
  if (reason === "max_output_tokens") {
    return "OpenAI 输出达到长度上限，返回内容可能被截断；请减少输入后重试";
  }
  if (reason === "content_filter") {
    return "OpenAI 因内容过滤未返回完整结果";
  }
  return "OpenAI 未能完成本次输出，请重试";
}

function anthropicStopReasonMessage(stopReason) {
  switch (stopReason) {
    case "max_tokens":
    case "model_context_window_exceeded":
      return "Anthropic 输出达到长度上限，返回内容可能被截断；请减少输入后重试";
    case "refusal":
      return "Anthropic 拒绝了本次请求，请调整内容后重试";
    case "pause_turn":
      return "Anthropic 暂停了本次生成，请重试";
    default:
      return null;
  }
}

function geminiFinishReasonMessage(finishReason) {
  switch (finishReason) {
    case "MAX_TOKENS":
      return "Gemini 输出达到长度上限，返回内容可能被截断；请减少输入后重试";
    case "SAFETY":
    case "RECITATION":
    case "LANGUAGE":
    case "BLOCKLIST":
    case "PROHIBITED_CONTENT":
    case "SPII":
    case "IMAGE_SAFETY":
      return "Gemini 因内容限制未返回完整结果";
    case "MALFORMED_FUNCTION_CALL":
      return "Gemini 返回了无效的函数调用而不是文本内容";
    case "OTHER":
      return "Gemini 未能完成本次输出，请重试";
    default:
      return null;
  }
}

function chatCompletionFinishReasonMessage(label, finishReason) {
  switch (finishReason) {
    case "length":
      // Keep the partial content so the caller can pass it through the
      // structured-output repair path. The limit is imposed by the service,
      // not by the plugin, and is shared by all Chat Completions providers.
      return null;
    case "content_filter":
      return `${label} 因内容过滤未返回完整结果`;
    case "insufficient_system_resource":
      return `${label} 暂时没有足够推理资源，请稍后重试`;
    case "tool_calls":
      return `${label} 返回了工具调用而不是文本内容`;
    default:
      return null;
  }
}
