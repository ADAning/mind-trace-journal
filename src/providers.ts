import { GenerationProgress } from "./task-progress";
import { fileProblem, problemDetails, problemSummary, readingProblem, readingStatus, waitingBoat } from "./page-feedback";
import { journalMetadata, rememberDays } from "./journal-days";
import { SeeingPosition } from "./seeing-position";
import { installReaderBar, watchPaneToolbar } from "./reader-bar";
// src/providers.ts
import { renderSeeingRecord } from "./seeing-record";
import { loadSeeingContext } from "./seeing-context";
import * as obsidian from "obsidian";
import { errorMessage } from "./journal-view";
import { ANTHROPIC_JSON_TOOL_NAME, anthropicStopReasonMessage, anthropicStructuredOutputParams, chatCompletionFinishReasonMessage, chatCompletionStructuredOutputParams, geminiFinishReasonMessage, geminiStructuredOutputParams, isRecoverableOutputTruncation, openAiIncompleteMessage, openAiStructuredOutputParams, operationRequiresJson } from "./llm-contract";
import { renderPrivacyGate } from "./privacy";
import { mindTraceDocument, mindTraceWindow, mindTraceWorkspaceDocument, showMindTraceNotice } from "./runtime-preamble";
import { renderSession } from "./saved-journal";
import { regeneratedSessionValue } from "./storage";
import { activeSeeingFollowup, groupSeeingHistory, skipSeeingFollowup } from "./seeing-history";
import { parseObservationMarkdown } from "./weekly-report";

export { HttpLlmProvider, JournalRegenerationPreviewModal, MindTraceConfirmModal, OBSERVATION_VIEW_TYPE, ObservationFeedbackModal, SavedObservationView, attachLlmActivityStatus, captureMindTraceContext, confirmMindTraceFileDeletion, findMindTraceScroller, isBaseUrlProvider, isChatCompletionsProvider, openMindTraceOperation, restoreMindTraceContext };
function requireRecord(value, label) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${label} 返回了无法识别的数据格式`);
  }
  return value;
}
function requireArray(value, label) {
  if (!Array.isArray(value)) {
    throw new Error(`${label} 返回了无法识别的数据格式`);
  }
  return value;
}
function requireString(value, label) {
  if (typeof value !== "string") {
    throw new Error(`${label} 返回了无法识别的数据格式`);
  }
  return value;
}
function emptyProviderContentError(label) {
  const error = new Error(`${label} 返回了空内容，请重试`);
  error.name = "EmptyLlmContentError";
  return error;
}
function isEmptyProviderContentError(error) {
  return error instanceof Error && error.name === "EmptyLlmContentError";
}
function joinUrl(baseUrl, path) {
  return `${baseUrl.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}
function authorizationHeaders(secret) {
  return secret.length > 0 ? {
    "Content-Type": "application/json",
    Authorization: `Bearer ${secret}`
  } : {
    "Content-Type": "application/json"
  };
}
function isChatCompletionsProvider(kind) {
  return kind === "kimi" || kind === "deepseek" || kind === "qwen" || kind === "openai-compatible";
}
function isBaseUrlProvider(kind) {
  return kind === "openai" || kind === "anthropic" || kind === "gemini" || isChatCompletionsProvider(kind);
}
function chatCompletionsProviderLabel(kind) {
  switch (kind) {
    case "kimi":
      return "Kimi";
    case "deepseek":
      return "DeepSeek";
    case "qwen":
      return "Qwen";
    default:
      return "OpenAI-compatible";
  }
}
function providerThinkingParams(kind, configuration) {
  const mode = configuration.thinkingMode ?? "auto";
  switch (kind) {
    case "openai":
      if (mode === "on") {
        return { reasoning: { effort: "high" } };
      }
      if (mode === "off") {
        return { reasoning: { effort: "low" } };
      }
      return {};
    case "anthropic":
      return mode === "on" ? { thinking: { type: "enabled", budget_tokens: 1600 } } : {};
    case "gemini":
      if (mode === "on") {
        return { thinkingConfig: { thinkingBudget: 2048 } };
      }
      if (mode === "off") {
        return { thinkingConfig: { thinkingBudget: 0 } };
      }
      return {};
    case "deepseek":
      if (mode === "on") {
        return { thinking: { type: "enabled" }, reasoning_effort: "high" };
      }
      if (mode === "off") {
        return { thinking: { type: "disabled" } };
      }
      return {};
    case "kimi":
    case "qwen":
      if (mode === "on") {
        return { enable_thinking: true };
      }
      if (mode === "off") {
        return { enable_thinking: false };
      }
      return {};
    default:
      return {};
  }
}
const LLM_TIMEOUT_MS = 10 * 60 * 1e3;
var LLM_OPERATION_PROFILES = {
  request: { timeoutMs: LLM_TIMEOUT_MS },
  test: { timeoutMs: LLM_TIMEOUT_MS },
  "follow-up": { timeoutMs: LLM_TIMEOUT_MS },
  "callback-chat": { timeoutMs: LLM_TIMEOUT_MS },
  journal: { timeoutMs: LLM_TIMEOUT_MS },
  repair: { timeoutMs: LLM_TIMEOUT_MS },
  "weekly-report": { timeoutMs: LLM_TIMEOUT_MS },
  "monthly-report": { timeoutMs: LLM_TIMEOUT_MS },
  observation: { timeoutMs: LLM_TIMEOUT_MS },
  "event-backfill": { timeoutMs: LLM_TIMEOUT_MS },
  "history-answer": { timeoutMs: LLM_TIMEOUT_MS }
};
function llmOperationProfile(operation) {
  return LLM_OPERATION_PROFILES[operation] ?? LLM_OPERATION_PROFILES.request;
}
function buildProviderRequest(kind, settings, secret, messages, operation = "request") {
  const configuration = settings[kind];
  if (configuration.model.trim().length === 0) {
    throw new Error("请先在心迹设置中填写模型名称");
  }
  if (kind !== "openai-compatible" && secret.length === 0) {
    throw new Error("请先在心迹设置中选择 API Key");
  }
  if (isBaseUrlProvider(kind) && configuration.baseUrl.trim().length === 0) {
    throw new Error("请先在心迹设置中填写 Base URL");
  }
  switch (kind) {
    case "openai":
      return {
        url: joinUrl(configuration.baseUrl, "responses"),
        headers: authorizationHeaders(secret),
        body: {
          model: configuration.model,
          input: messages,
          ...openAiStructuredOutputParams(operation),
          ...providerThinkingParams(kind, configuration)
        }
      };
    case "anthropic": {
      const system = messages.filter((message) => message.role === "system").map((message) => message.content).join("\n\n");
      const conversation = messages.filter((message) => message.role !== "system").map((message) => ({
        role: message.role,
        content: message.content
      }));
      return {
        url: joinUrl(configuration.baseUrl, "messages"),
        headers: {
          "Content-Type": "application/json",
          "x-api-key": secret,
          "anthropic-version": "2023-06-01"
        },
        body: {
          model: configuration.model,
          messages: conversation,
          ...operationRequiresJson(operation) ? {} : providerThinkingParams(kind, configuration),
          ...anthropicStructuredOutputParams(operation),
          ...system.length > 0 ? { system } : {}
        }
      };
    }
    case "gemini": {
      const systemText = messages.filter((message) => message.role === "system").map((message) => message.content).join("\n\n");
      const contents = messages.filter((message) => message.role !== "system").map((message) => ({
        role: message.role === "assistant" ? "model" : "user",
        parts: [{ text: message.content }]
      }));
      return {
        url: joinUrl(configuration.baseUrl, `models/${encodeURIComponent(configuration.model)}:generateContent`),
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": secret
        },
        body: {
          contents,
          generationConfig: {
            ...geminiStructuredOutputParams(operation)
          },
          ...providerThinkingParams(kind, configuration),
          ...systemText.length > 0 ? {
            systemInstruction: {
              parts: [{ text: systemText }]
            }
          } : {}
        }
      };
    }
    case "kimi":
    case "deepseek":
    case "qwen":
    case "openai-compatible": {
      const compatible = configuration;
      if (compatible.baseUrl.trim().length === 0) {
        throw new Error("请先在心迹设置中填写 Base URL");
      }
      return {
        url: joinUrl(compatible.baseUrl, "chat/completions"),
        headers: authorizationHeaders(secret),
        body: {
          model: compatible.model,
          messages,
          ...chatCompletionStructuredOutputParams(kind, operation),
          ...providerThinkingParams(kind, compatible)
        }
      };
    }
  }
}
function parseProviderResponse(kind, payload) {
  const responseLabel = isChatCompletionsProvider(kind) ? chatCompletionsProviderLabel(kind) : kind;
  const root = requireRecord(payload, responseLabel);
  switch (kind) {
    case "openai": {
      const incompleteDetails = typeof root.incomplete_details === "object" && root.incomplete_details !== null && !Array.isArray(root.incomplete_details) ? root.incomplete_details : null;
      const incompleteReason = incompleteDetails?.reason;
      const incompleteMessage = openAiIncompleteMessage(root.status, incompleteReason);
      const recoverableTruncation = isRecoverableOutputTruncation("openai", incompleteReason);
      if (incompleteMessage !== null && !recoverableTruncation) {
        throw new Error(incompleteMessage);
      }
      if (typeof root.output_text === "string" && root.output_text.trim().length > 0) {
        return root.output_text;
      }
      const output = requireArray(root.output, "OpenAI");
      const texts = [];
      for (const itemValue of output) {
        const item = requireRecord(itemValue, "OpenAI");
        if (!Array.isArray(item.content)) {
          continue;
        }
        for (const contentValue of item.content) {
          const content = requireRecord(contentValue, "OpenAI");
          if ((content.type === "output_text" || content.type === "text") && typeof content.text === "string") {
            texts.push(content.text);
          }
        }
      }
      if (texts.length === 0) {
        if (recoverableTruncation && incompleteMessage !== null) {
          throw new Error(incompleteMessage);
        }
        throw new Error("OpenAI 未返回文本内容");
      }
      return texts.join("");
    }
    case "anthropic": {
      const stopReason = root.stop_reason;
      const stopReasonMessage = anthropicStopReasonMessage(stopReason);
      const recoverableTruncation = isRecoverableOutputTruncation("anthropic", stopReason);
      if (stopReasonMessage !== null && !recoverableTruncation) {
        throw new Error(stopReasonMessage);
      }
      const content = requireArray(root.content, "Anthropic");
      const structured = content.find((value) => {
        const block = requireRecord(value, "Anthropic");
        return block.type === "tool_use" && block.name === ANTHROPIC_JSON_TOOL_NAME;
      });
      if (structured !== void 0) {
        const block = requireRecord(structured, "Anthropic");
        return JSON.stringify(requireRecord(block.input, "Anthropic"));
      }
      const texts = content.flatMap((value) => {
        const block = requireRecord(value, "Anthropic");
        return block.type === "text" && typeof block.text === "string" ? [block.text] : [];
      });
      if (texts.length === 0) {
        if (recoverableTruncation && stopReasonMessage !== null) {
          throw new Error(stopReasonMessage);
        }
        throw new Error("Anthropic 未返回文本内容");
      }
      return texts.join("");
    }
    case "gemini": {
      const candidates = requireArray(root.candidates, "Gemini");
      const candidate = requireRecord(candidates[0], "Gemini");
      const finishReasonMessage = geminiFinishReasonMessage(candidate.finishReason);
      const recoverableTruncation = isRecoverableOutputTruncation("gemini", candidate.finishReason);
      if (finishReasonMessage !== null && !recoverableTruncation) {
        throw new Error(finishReasonMessage);
      }
      const content = requireRecord(candidate.content, "Gemini");
      const parts = requireArray(content.parts, "Gemini");
      const texts = parts.flatMap((value) => {
        const part = requireRecord(value, "Gemini");
        return typeof part.text === "string" ? [part.text] : [];
      });
      if (texts.length === 0) {
        if (recoverableTruncation && finishReasonMessage !== null) {
          throw new Error(finishReasonMessage);
        }
        throw new Error("Gemini 未返回文本内容");
      }
      return texts.join("");
    }
    case "kimi":
    case "deepseek":
    case "qwen":
    case "openai-compatible": {
      const label = chatCompletionsProviderLabel(kind);
      const choices = requireArray(root.choices, label);
      const choice = requireRecord(choices[0], label);
      const finishReasonMessage = chatCompletionFinishReasonMessage(label, choice.finish_reason);
      if (finishReasonMessage !== null) {
        throw new Error(finishReasonMessage);
      }
      const message = requireRecord(choice.message, label);
      if (message.content === null || message.content === void 0 || typeof message.content === "string" && message.content.trim().length === 0) {
        throw emptyProviderContentError(label);
      }
      const content = requireString(message.content, label);
      return content;
    }
  }
}
function statusError(status, body = "") {
  if ([400, 413, 422].includes(status) && /context[_ ]length|context window|maximum context|too many tokens|input.{0,30}too long|prompt.{0,30}too long|exceeds.{0,30}token|上下文.{0,20}(超|限制)/i.test(body)) {
    return new Error("完整材料超过了当前模型的上下文容量。请切换支持更长上下文的模型后重试；本次未自动裁剪材料。");
  }
  if (status === 401 || status === 403) {
    return new Error("模型服务拒绝了鉴权，请检查 API Key");
  }
  if (status === 429) {
    return new Error("模型服务请求过于频繁或额度不足，请稍后重试");
  }
  if (status >= 500) {
    return new Error("模型服务暂时不可用，请稍后重试");
  }
  if (status === 400 || status === 422) {
    return new Error("模型服务无法处理当前请求，请检查模型名称和服务配置");
  }
  if (status === 404) {
    return new Error("模型服务地址或模型不存在，请检查 Base URL 和模型名称");
  }
  return new Error(`模型请求失败（${status}）`);
}
var LLM_MAX_RETRIES = 1;
var LLM_RETRY_DELAY_MS = 1200;
function isRetryableStatus(status) {
  return status === 429 || status >= 500 && status <= 599;
}
function waitBeforeRetry(delayMs, signal) {
  const requestWindow = activeWindow;
  return new Promise<void>((resolve, reject) => {
    let timer = null;
    let onAbort = null;
    const cleanup = () => {
      if (timer !== null) requestWindow.clearTimeout(timer);
      if (signal !== null && onAbort !== null) signal.removeEventListener("abort", onAbort);
    };
    const finish = () => {
      cleanup();
      resolve();
    };
    timer = requestWindow.setTimeout(finish, delayMs);
    if (signal !== null) {
      onAbort = () => {
        cleanup();
        reject(new Error("模型请求已取消"));
      };
      if (signal.aborted) {
        onAbort();
      } else {
        signal.addEventListener("abort", onAbort, { once: true });
      }
    }
  });
}
async function requestUrlWithTimeout(request, timeoutMs, signal) {
  let timeout = null;
  let onAbort = null;
  const requestWindow = activeWindow;
  const pending: Promise<any>[] = [(0, obsidian.requestUrl)(request)];
  pending.push(new Promise((_, reject) => {
    timeout = requestWindow.setTimeout(() => reject(new Error("模型请求超时，请稍后重试")), timeoutMs);
  }));
  if (signal !== null) {
    pending.push(new Promise((_, reject) => {
      onAbort = () => reject(new Error("模型请求已取消"));
      if (signal.aborted) {
        onAbort();
      } else {
        signal.addEventListener("abort", onAbort, { once: true });
      }
    }));
  }
  try {
    return await Promise.race(pending);
  } finally {
    if (timeout !== null) requestWindow.clearTimeout(timeout);
    if (signal !== null && onAbort !== null) signal.removeEventListener("abort", onAbort);
  }
}
var HttpLlmProvider = class {
  declare kind: any;
  declare settings: any;
  declare secret: string;
  declare onActivityStart: any;
  declare signal: AbortSignal | null;
  declare timeoutMs: number | null;
  declare model: string;
  constructor(kind, settings, secret, onActivityStart = null, signal = null, timeoutMs = null) {
    this.kind = kind;
    this.settings = structuredClone(settings);
    this.secret = secret;
    this.onActivityStart = onActivityStart;
    this.signal = signal;
    this.timeoutMs = timeoutMs;
    this.model = typeof this.settings?.[kind]?.model === "string" ? this.settings[kind].model.trim() : "";
  }
  generationMetadata() {
    return { provider: String(this.kind), model: this.model };
  }
  async generate(messages, operation = "request") {
    const timeoutMs = this.timeoutMs ?? llmOperationProfile(operation).timeoutMs;
    const finishActivity = this.onActivityStart?.(operation) ?? null;
    try {
      for (let attempt = 0; attempt <= LLM_MAX_RETRIES; attempt += 1) {
        const providerRequest = buildProviderRequest(
          this.kind,
          this.settings,
          this.secret,
          messages,
          operation
        );
        const request = {
          url: providerRequest.url,
          method: "POST",
          headers: providerRequest.headers,
          body: JSON.stringify(providerRequest.body),
          throw: false
        };
        let result;
        try {
          result = await requestUrlWithTimeout(request, timeoutMs, this.signal);
        } catch (error) {
          if (error instanceof Error && (error.message === "模型请求已取消" || error.message === "模型请求超时，请稍后重试")) {
            throw error;
          }
          throw new Error("无法连接模型服务，请检查网络和服务地址");
        }
        if (result.status < 200 || result.status >= 300) {
          if (isRetryableStatus(result.status) && attempt < LLM_MAX_RETRIES) {
            await waitBeforeRetry(LLM_RETRY_DELAY_MS * (attempt + 1), this.signal);
            continue;
          }
          throw statusError(result.status, result.text ?? "");
        }
        try {
          return parseProviderResponse(this.kind, result.json);
        } catch (error) {
          if (isChatCompletionsProvider(this.kind) && isEmptyProviderContentError(error) && attempt < LLM_MAX_RETRIES) {
            await waitBeforeRetry(LLM_RETRY_DELAY_MS * (attempt + 1), this.signal);
            continue;
          }
          throw error;
        }
      }
    } finally {
      finishActivity?.();
    }
  }
};
function llmProviderLabel(kind) {
  switch (kind) {
    case "openai":
      return "OpenAI";
    case "anthropic":
      return "Anthropic";
    case "gemini":
      return "Gemini";
    case "kimi":
      return "Kimi";
    case "deepseek":
      return "DeepSeek";
    case "qwen":
      return "Qwen";
    default:
      return "OpenAI-compatible";
  }
}
function llmOperationLabel(operation) {
  switch (operation) {
    case "follow-up":
      return "准备追问";
    case "callback-chat":
      return "回应今日回想";
    case "journal":
      return "整理日记";
    case "repair":
      return "修正返回格式";
    case "weekly-report":
      return "生成周记";
    case "monthly-report":
      return "生成月记";
    case "observation":
      return "生成照见分析";
    case "event-backfill":
      return "校准本周事件";
    case "test":
      return "测试连接";
    default:
      return "处理请求";
  }
}
function llmIdleDetail(fallback) {
  if (fallback.includes("保存")) {
    return "正在写入本地 Vault。";
  }
  if (fallback.includes("检查")) {
    return "正在读取并整理本地记录。";
  }
  return "正在准备发送给模型的内容。";
}
function attachLlmActivityStatus(container, activitySource, fallback, activeOnly = false) {
  const ownerWindow = mindTraceWindow(container);
  const primary = container.createSpan({ cls: "mind-trace-llm-status-primary" });
  const primaryText = primary.createSpan();
  const elapsed = primary.createSpan({ cls: "mind-trace-llm-status-elapsed", attr: { "aria-hidden": "true" } });
  const detail = container.createSpan({ cls: "mind-trace-llm-status-detail" });
  let timer = null;
  const setText = (element, value) => {
    if (element.textContent !== value) {
      element.textContent = value;
    }
  };
  const update = () => {
    if (!container.isConnected) {
      if (timer !== null) {
        ownerWindow.clearInterval(timer);
        timer = null;
      }
      return;
    }
    const activities = activitySource?.llmActivitySnapshot() ?? [];
    if (activeOnly) container.hidden = activities.length === 0;
    if (activities.length === 0) {
      if (activeOnly) return;
      setText(primaryText, fallback);
      setText(elapsed, "");
      setText(detail, llmIdleDetail(fallback));
      return;
    }
    const providers = [...new Set(activities.map((activity) => llmProviderLabel(activity.providerKind)))];
    const operations = [...new Set(activities.map((activity) => llmOperationLabel(activity.operation)))];
    const elapsedSeconds = Math.max(0, Math.floor((Date.now() - Math.min(...activities.map((activity) => activity.startedAt))) / 1e3));
    const providerText = providers.join("、");
    setText(primaryText, activities.length === 1 ? `${providerText} · 正在${operations[0]}` : `${providerText} · 正在处理 ${activities.length} 个任务`);
    setText(elapsed, ` · 已等待 ${elapsedSeconds} 秒`);
    setText(detail, elapsedSeconds >= 15 ? `模型响应时间较长，仍在继续等待。当前任务：${operations.join("、")}。` : `请求已发送，正在等待模型返回${operations.length > 1 ? `：${operations.join("、")}` : ""}。`);
  };
  update();
  timer = ownerWindow.setInterval(update, 1e3);
  return () => {
    if (timer !== null) {
      ownerWindow.clearInterval(timer);
      timer = null;
    }
  };
}
function findMindTraceScroller(root) {
  const ownerWindow = mindTraceWindow(root);
  let current = root;
  while (current !== null) {
    const style = ownerWindow.getComputedStyle(current);
    if ((style.overflowY === "auto" || style.overflowY === "scroll") && current.scrollHeight > current.clientHeight) {
      return current;
    }
    current = current.parentElement;
  }
  return root;
}
function captureMindTraceContext(root) {
  const ownerDocument = mindTraceDocument(root);
  const ownerWindow = mindTraceWindow(root);
  const scroller = findMindTraceScroller(root);
  const activeElement = ownerDocument.activeElement;
  const active = activeElement !== null && activeElement.instanceOf(ownerWindow.HTMLElement) && root.contains(activeElement) ? activeElement : null;
  const focusKey = active?.getAttribute("data-mind-trace-focus-key") ?? active?.getAttribute("aria-label") ?? (active?.id || null);
  return {
    scroller,
    scrollTop: scroller.scrollTop,
    focusKey,
    selectionStart: active?.instanceOf(ownerWindow.HTMLInputElement) || active?.instanceOf(ownerWindow.HTMLTextAreaElement) ? active.selectionStart : null,
    selectionEnd: active?.instanceOf(ownerWindow.HTMLInputElement) || active?.instanceOf(ownerWindow.HTMLTextAreaElement) ? active.selectionEnd : null
  };
}
function restoreMindTraceContext(root, context) {
  const ownerWindow = mindTraceWindow(root);
  ownerWindow.requestAnimationFrame(() => {
    const scroller = findMindTraceScroller(root);
    if (scroller !== null) {
      scroller.scrollTop = context.scrollTop;
    } else if (context.scroller.isConnected) {
      context.scroller.scrollTop = context.scrollTop;
    }
    if (context.focusKey === null) {
      return;
    }
    const candidates = root.querySelectorAll("[data-mind-trace-focus-key], [aria-label], [id]");
    const target = [...candidates].find((element) => element.getAttribute("data-mind-trace-focus-key") === context.focusKey || element.getAttribute("aria-label") === context.focusKey || element.id === context.focusKey);
    if (!(target instanceof ownerWindow.HTMLElement)) {
      return;
    }
    target.focus({ preventScroll: true });
    if ((target.instanceOf(ownerWindow.HTMLInputElement) || target.instanceOf(ownerWindow.HTMLTextAreaElement)) && context.selectionStart !== null && context.selectionEnd !== null) {
      target.setSelectionRange(context.selectionStart, context.selectionEnd);
    }
    if (scroller !== null) {
      scroller.scrollTop = context.scrollTop;
    }
  });
}
var MindTraceConfirmModal = class extends obsidian.Modal {
  declare plugin: any;
  declare configuration: any;
  declare onStart: (() => void) | null;
  constructor(app, plugin, configuration, onStart) {
    super(app);
    this.plugin = plugin;
    this.configuration = configuration;
    this.onStart = onStart;
  }
  onOpen() {
    if (this.plugin.trackOperation?.(this) === false) {
      this.close();
      return;
    }
    this.modalEl.addClass("mt-native-dialog", "mind-trace-surface", "mind-trace-confirm-modal-shell", "mind-trace-dialog-shell");
    this.contentEl.addClass("mind-trace-confirm-modal");
    this.render();
  }
  onClose() {
    this.contentEl.empty();
    this.plugin.untrackOperation?.(this);
  }
  cancelFromPlugin() {
    this.close();
  }
  render() {
    this.contentEl.empty();
    const eyebrow = this.contentEl.createDiv({ cls: "mind-trace-dialog-eyebrow", text: this.configuration.eyebrow ?? "心迹 · 操作确认" });
    eyebrow.setAttribute("aria-hidden", "true");
    this.contentEl.createDiv({ cls: "mind-trace-dialog-title", text: this.configuration.title });
    this.contentEl.createEl("p", { cls: "mind-trace-dialog-body", text: this.configuration.description ?? "确认后开始处理。" });
    if (!this.configuration.generationTarget && this.configuration.stages?.length > 0) {
      const stages = this.contentEl.createEl("ol", { cls: "mind-trace-operation-stage-list" });
      for (const stage of this.configuration.stages) {
        stages.createEl("li", { text: stage });
      }
    }
    const actions = this.contentEl.createDiv({ cls: "mind-trace-actions mind-trace-dialog-actions" });
    const cancel = actions.createEl("button", { text: "取消", attr: { type: "button" } });
    cancel.addEventListener("click", () => this.close());
    const confirm = actions.createEl("button", { cls: this.configuration.warning ? "mod-warning" : "mod-cta", text: this.configuration.confirmLabel ?? "开始", attr: { type: "button" } });
    confirm.addEventListener("click", () => {
      confirm.disabled = true;
      this.close();
      this.onStart?.();
    });
    mindTraceWindow(this.contentEl).requestAnimationFrame(() => confirm.focus({ preventScroll: true }));
  }
};
var ObservationFeedbackModal = class extends obsidian.Modal {
  declare plugin: any;
  declare item: any;
  declare feedback: any;
  declare onSave: any;
  constructor(app, plugin, item, feedback, onSave) {
    super(app);
    this.plugin = plugin;
    this.item = item;
    this.feedback = { status: "pending", correction: "", ...feedback };
    this.onSave = onSave;
  }
  onOpen() {
    if (this.plugin.trackOperation?.(this) === false || !this.plugin.isPrivacyUnlocked()) { this.close(); return; }
    this.modalEl.addClass("mt-native-dialog", "mt-visit-modal", "mind-trace-surface", "mind-trace-observation-feedback-modal", "mind-trace-dialog-shell");
    this.contentEl.addClass("mind-trace-observation-feedback-content");
    this.render();
  }
  cancelFromPlugin() { this.close(); }
  onClose() {
    this.plugin.untrackOperation?.(this);
    this.contentEl.empty();
  }
  render() {
    this.contentEl.empty();
    this.contentEl.createDiv({ cls: "mind-trace-dialog-eyebrow", text: "照见 · 我的反馈" });
    this.contentEl.createDiv({ cls: "mind-trace-dialog-title", text: "这条观察符合你的感受吗？" });
    this.contentEl.createEl("p", { cls: "mind-trace-dialog-body", text: this.item?.text ?? "你可以保留、确认或否认这条观察。" });
    const choices = this.contentEl.createDiv({ cls: "mind-trace-observation-feedback-choices", attr: { role: "radiogroup", "aria-label": "这条观察符合你的感受吗" } });
    const choiceLabels = [["confirmed", "符合"], ["partial", "部分符合"], ["rejected", "不符合"], ["uncertain", "暂时不确定"]];
    const controls = choiceLabels.map(([value, label]) => {
      const selected = this.feedback.status === value;
      const button = choices.createEl("button", { cls: "mind-trace-observation-feedback-choice" + (selected ? " is-selected" : ""),
        text: label, attr: { type: "button", role: "radio", "aria-checked": String(selected) } });
      button.tabIndex = selected || (this.feedback.status === "pending" && value === "confirmed") ? 0 : -1;
      button.addEventListener("click", () => {
        if (button.disabled) return;
        this.feedback.status = value;
        for (const candidate of controls) {
          candidate.classList.toggle("is-selected", candidate === button);
          candidate.setAttribute("aria-checked", String(candidate === button));
          candidate.tabIndex = candidate === button ? 0 : -1;
        }
        save.disabled = false;
      });
      button.addEventListener("keydown", event => {
        const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
        if (!keys[event.key]) return;
        event.preventDefault();
        const next = controls[(controls.indexOf(button) + keys[event.key] + controls.length) % controls.length];
        next.focus();
        next.click();
      });
      return button;
    });
    const field = this.contentEl.createEl("label", { cls: "mt-visit-note" });
    field.createSpan({ text: "我的补充（选填）" });
    const correction = field.createEl("textarea", { attr: { rows: "3", placeholder: "哪里贴近，哪里还有出入？" } });
    correction.value = this.feedback.correction ?? "";
    const actions = this.contentEl.createDiv({ cls: "mind-trace-actions mind-trace-dialog-actions" });
    const cancel = actions.createEl("button", { text: "取消", attr: { type: "button" } });
    cancel.addEventListener("click", () => this.close());
    const save = actions.createEl("button", { cls: "mod-cta", text: "保存反馈", attr: { type: "button" } });
    save.disabled = this.feedback.status === "pending";
    const setSaving = (busy: boolean) => {
      controls.forEach(button => button.disabled = busy);
      save.disabled = cancel.disabled = correction.disabled = busy;
    };
    save.addEventListener("click", () => {
      if (save.disabled || !this.plugin.isPrivacyUnlocked()) return;
      void (async () => {
        setSaving(true);
        try {
          await this.onSave?.({ status: this.feedback.status, correction: correction.value.trim() });
          this.close();
        } catch (error) {
          if (!this.plugin.isPrivacyUnlocked() || !save.isConnected) return;
          setSaving(false);
          showMindTraceNotice(errorMessage(error), 8e3);
        }
      })();
    });
    mindTraceWindow(this.contentEl).requestAnimationFrame(() => controls.find(item => item.tabIndex === 0)?.focus({ preventScroll: true }));
  }
};
var JournalRegenerationPreviewModal = class extends obsidian.Modal {
  declare plugin: any;
  declare payload: any;
  declare onConfirm: any;
  constructor(app, plugin, payload, onConfirm) {
    super(app);
    this.plugin = plugin;
    this.payload = payload;
    this.onConfirm = onConfirm;
  }
  cancelFromPlugin() { this.close(); }
  onOpen() {
    if (!this.plugin.isPrivacyUnlocked() || !this.plugin.trackOperation(this)) { this.close(); return; }
    this.modalEl.addClass("mt-native-dialog", "mind-trace-surface", "mind-trace-journal-regeneration-modal", "mind-trace-dialog-shell");
    this.contentEl.addClass("mind-trace-journal-regeneration-preview");
    this.contentEl.createDiv({ cls: "mind-trace-dialog-eyebrow", text: "心迹日记 · 最新版校样" });
    this.contentEl.createDiv({ cls: "mind-trace-dialog-title", text: this.payload.replacements.length > 1 ? `核对当天 ${this.payload.replacements.length} 次记录` : "核对这次记录" });
    this.contentEl.createEl("p", { cls: "mind-trace-dialog-body", text: `原始问答、自评、日期和时间保持不变。确认后将替换正文、事件、切片、回声、行动和问题${this.payload.reviewedEventCount > 0 ? `，包括 ${this.payload.reviewedEventCount} 件人工确认事件` : ""}。` });
    const preview = this.contentEl.createDiv({ cls: "mind-trace-journal-regeneration-preview-body" });
    for (const replacement of this.payload.replacements) {
      const session = regeneratedSessionValue(replacement.source, replacement.entry, replacement.assessment, replacement.generation);
      renderSession(preview, session, {});
    }
    const actions = this.contentEl.createDiv({ cls: "mind-trace-actions mind-trace-dialog-actions" });
    const cancel = actions.createEl("button", { text: "取消", attr: { type: "button" } });
    cancel.addEventListener("click", () => this.close());
    const confirm = actions.createEl("button", { cls: "mod-warning", text: "确认替换", attr: { type: "button" } });
    confirm.addEventListener("click", () => {
      if (!this.plugin.isPrivacyUnlocked()) { this.close(); return; }
      confirm.disabled = true;
      cancel.disabled = true;
      Promise.resolve(this.onConfirm?.(this.payload)).then(() => this.close()).catch((error) => {
        confirm.disabled = false;
        cancel.disabled = false;
        showMindTraceNotice(errorMessage(error), 8e3);
      });
    });
  }
  onClose() {
    this.contentEl.empty();
    this.plugin.untrackOperation(this);
  }
};
var MindTraceOperationResultModal = class extends obsidian.Modal {
  declare plugin: any;
  declare configuration: any;
  declare succeeded: boolean;
  declare result: any;
  declare error: any;
  constructor(app, plugin, configuration, succeeded, result, error) {
    super(app);
    this.plugin = plugin;
    this.configuration = configuration;
    this.succeeded = succeeded;
    this.result = result;
    this.error = error;
  }
  open() {
    if (this.plugin.trackOperation?.(this) === false) {
      return;
    }
    super.open();
  }
  cancelFromPlugin() {
    this.close();
  }
  onOpen() {
    this.modalEl.addClass("mt-native-dialog", "mind-trace-surface", "mind-trace-operation-result-modal", "mind-trace-dialog-shell");
    this.contentEl.addClass("mind-trace-operation-result");
    const eyebrow = this.contentEl.createDiv({ cls: "mind-trace-dialog-eyebrow", text: this.configuration.eyebrow ?? "心迹 · 任务" });
    eyebrow.setAttribute("aria-hidden", "true");
    this.contentEl.createDiv({
      cls: "mind-trace-dialog-title",
      text: this.succeeded ? this.configuration.successTitle ?? "处理完成" : this.configuration.errorTitle ?? "处理没有完成"
    });
    if (this.succeeded) {
      const detail = this.configuration.successDetail;
      const text = typeof detail === "function" ? detail(this.result) : detail;
      this.contentEl.createEl("p", { cls: "mind-trace-dialog-body", text: text ?? "相关内容已经更新。" });
    } else {
      const fallback = "可以稍后重试，或展开详情查看原因。";
      const message = problemSummary(this.error, fallback);
      this.contentEl.createEl("p", { cls: "mind-trace-dialog-body", text: message, attr: { role: "alert" } });
      if (message === fallback) problemDetails(this.contentEl, this.error);
    }
    const actions = this.contentEl.createDiv({ cls: "mind-trace-actions mind-trace-dialog-actions" });
    let primary;
    if (!this.succeeded) {
      const closeButton = actions.createEl("button", { text: "关闭", attr: { type: "button" } });
      closeButton.addEventListener("click", () => this.close());
      const retry = actions.createEl("button", { cls: "mod-cta", text: "重试", attr: { type: "button" } });
      retry.addEventListener("click", () => {
        this.close();
        new MindTraceTaskToast(this.app, this.plugin, this.configuration).open();
      });
      primary = retry;
    } else if (this.configuration.onViewResult !== void 0 || this.configuration.successLabel) {
      const view = actions.createEl("button", { cls: "mod-cta", text: this.configuration.successLabel ?? "查看结果", attr: { type: "button" } });
      view.addEventListener("click", () => {
        const result = this.result;
        this.close();
        this.configuration.onViewResult?.(result);
      });
      primary = view;
    } else {
      const done = actions.createEl("button", { cls: "mod-cta", text: "完成", attr: { type: "button" } });
      done.addEventListener("click", () => this.close());
      primary = done;
    }
    mindTraceWindow(this.contentEl).requestAnimationFrame(() => primary.focus({ preventScroll: true }));
  }
  onClose() {
    this.contentEl.empty();
    this.plugin.untrackOperation?.(this);
  }
};
var MindTraceTaskToast = class {
  declare app: any;
  declare plugin: any;
  declare configuration: any;
  declare ownerDocument: Document;
  declare ownerWindow: ReturnType<typeof mindTraceWindow>;
  constructor(app, plugin, configuration) {
    this.app = app;
    this.plugin = plugin;
    this.configuration = configuration;
    this.ownerDocument = configuration.generationTarget?.()?.ownerDocument ?? mindTraceWorkspaceDocument(app);
    this.ownerWindow = mindTraceWindow(this.ownerDocument.body);
    // An explicit generation target opts in. Never minimize a confirmation,
    // connection test, local maintenance or privacy operation by default.
    this.minimized = !!configuration.generationTarget && plugin.settings.aiTasksInBackground === true;
  }
  phase = "running";
  minimized = false;
  progress = null;
  settled = false;
  result = null;
  error = null;
  startedAt = 0;
  elapsedTimer = null;
  stopLlmStatus = null;
  host = null;
  card = null;
  autoCloseTimer = null;
  dockListener = null;
  resizeListener = null;
  eyebrowEl = null;
  titleEl = null;
  bodyEl = null;
  actionsEl = null;
  shellBuilt = false;
  generation?: GenerationProgress;
  cancelled = false;
  abortController = null;
  open() {
    if (this.plugin.trackOperation?.(this) === false) {
      this.cancelled = true;
      return this;
    }
    void this.start();
    return this;
  }
  buildDom() {
    if (this.configuration.generationTarget) {
      this.generation ??= new GenerationProgress(this.ownerDocument, this.configuration.generationTarget, this.configuration.stages);
      return;
    }
    if (this.host !== null) {
      return;
    }
    this.host = this.ownerDocument.body.createDiv({ cls: "mind-trace-toast-host" });
    this.card = this.host.createDiv({
      cls: "mind-trace-surface mind-trace-task-toast",
      attr: { role: "status", "aria-live": "polite", "aria-atomic": "true" }
    });
    this.dockHost();
  }
  get heading() {
    return this.configuration.runningHeading ?? this.configuration.title.replace(/[？?]$/, "");
  }
  dockHost() {
    if (this.host === null) {
      return;
    }
    this.host.toggleClass("is-minimized", this.minimized);
    if (!this.minimized && this.phase === "running") {
      const nav = this.ownerDocument.querySelector(".mind-trace-nav");
      if (nav !== null && nav.instanceOf(this.ownerWindow.HTMLElement)) {
        this.host.addClass("is-docked");
        this.host.setCssProps({ top: `${nav.getBoundingClientRect().bottom}px` });
        if (this.dockListener === null) {
          this.dockListener = () => this.dockHost();
          this.ownerWindow.addEventListener("scroll", this.dockListener, { capture: true, passive: true });
        }
        if (this.resizeListener === null) {
          this.resizeListener = () => this.dockHost();
          this.ownerWindow.addEventListener("resize", this.resizeListener);
        }
        return;
      }
    }
    this.host.removeClass("is-docked");
    this.host.setCssProps({ top: "" });
  }
  buildShell() {
    if (this.card === null) {
      return;
    }
    this.card.empty();
    this.eyebrowEl = this.card.createDiv({ cls: "mind-trace-dialog-eyebrow", text: this.configuration.eyebrow ?? "心迹 · 任务" });
    this.eyebrowEl.setAttribute("aria-hidden", "true");
    this.titleEl = this.card.createDiv({ cls: "mind-trace-dialog-title" });
    this.bodyEl = this.card.createDiv();
    this.actionsEl = this.card.createDiv({ cls: "mind-trace-actions mind-trace-dialog-actions" });
    this.shellBuilt = true;
  }
  close() {
    if (this.autoCloseTimer !== null) {
      this.ownerWindow.clearTimeout(this.autoCloseTimer);
      this.autoCloseTimer = null;
    }
    if (this.dockListener !== null) {
      this.ownerWindow.removeEventListener("scroll", this.dockListener, { capture: true });
      this.dockListener = null;
    }
    if (this.resizeListener !== null) {
      this.ownerWindow.removeEventListener("resize", this.resizeListener);
      this.resizeListener = null;
    }
    this.stopTimers();
    this.generation?.close();
    this.generation = undefined;
    this.host?.remove();
    this.host = null;
    this.card = null;
    this.plugin.untrackOperation?.(this);
  }
  cancel(showNotice = true) {
    if (this.cancelled || this.phase !== "running") return;
    this.cancelled = true;
    this.abortController?.abort();
    if (showNotice) void this.configuration.onCancel?.();
    this.close();
    if (showNotice) showMindTraceNotice("任务已取消，已停止等待模型响应。", 6e3);
  }
  cancelFromPlugin() {
    if (this.phase === "running") this.cancel(false);
    else {
      this.cancelled = true;
      this.close();
    }
  }
  minimize() {
    this.minimized = true;
    this.render();
  }
  expand() {
    this.minimized = false;
    this.render();
  }
  stopTimers() {
    this.stopLlmStatus?.();
    this.stopLlmStatus = null;
    if (this.elapsedTimer !== null) {
      this.ownerWindow.clearInterval(this.elapsedTimer);
      this.elapsedTimer = null;
    }
  }
  async start() {
    if (this.phase === "running" && this.startedAt !== 0) {
      return;
    }
    if (this.autoCloseTimer !== null) {
      this.ownerWindow.clearTimeout(this.autoCloseTimer);
      this.autoCloseTimer = null;
    }
    this.phase = "running";
    this.settled = false;
    this.error = null;
    this.abortController = new AbortController();
    this.startedAt = Date.now();
    this.progress = {
      stage: 1,
      total: this.configuration.stages?.length ?? 1,
      title: this.configuration.stages?.[0] ?? this.configuration.runningTitle ?? "正在处理",
      detail: this.configuration.runningDetail ?? "正在准备所需内容。"
    };
    const slow = Symbol("slow");
    const task = Promise.resolve().then(() => this.configuration.run((progress) => this.updateProgress(progress), { signal: this.abortController.signal }));
    const minimumDelay = new Promise((resolve) => this.ownerWindow.setTimeout(() => resolve(slow), 120));
    try {
      const winner = await Promise.race([task.then((value) => ({ value })), minimumDelay]);
      if (this.cancelled) return;
      if (winner === slow) {
        this.buildDom();
        this.render();
        const result = await task;
        if (!this.cancelled) await this.settleSuccess(result);
      } else {
        this.buildDom();
        await this.settleSuccess((winner as any).value);
      }
    } catch (error) {
      if (!this.cancelled) {
        this.buildDom();
        await this.settleError(error);
      }
    } finally {
      this.stopTimers();
    }
  }
  async settleSuccess(result) {
    if (this.cancelled) return;
    this.result = result;
    await this.configuration.onSuccess?.(result);
    if (this.cancelled) return;
    this.settled = true;
    this.phase = "success";
    if (this.generation) {
      const config = this.configuration;
      const view = () => {
        this.close();
        void config.onViewResult(result);
      };
      // Unsaved previews need an explicit entry point until read or dismissed.
      if (config.previewOnCompletion && !this.minimized) {
        view();
        return;
      }
      this.generation.result("success", config.backgroundSuccess ?? config.successTitle ?? "已完成",
        config.onViewResult ? { label: config.successLabel ?? "查看结果", run: view } : undefined, () => this.close());
      if (!config.previewOnCompletion) this.autoCloseTimer = this.ownerWindow.setTimeout(() => this.close(), config.onViewResult ? 15000 : 6000);
      return;
    }
    if (this.minimized) {
      showMindTraceNotice(this.configuration.backgroundSuccess ?? this.configuration.successTitle ?? "处理完成");
      this.close();
      return;
    }
    this.showResultModal(true);
  }
  async settleError(error) {
    if (this.cancelled) return;
    this.error = errorMessage(error);
    this.settled = true;
    this.phase = "error";
    await this.configuration.onError?.(error);
    if (this.cancelled) return;
    if (this.generation) {
      const title = this.configuration.errorTitle ?? this.heading.replace(/^正在/, "") + "未完成";
      this.generation.result("error", title, { label: "查看原因", run: () => this.showResultModal(false) }, () => this.close());
      return;
    }
    if (this.minimized) {
      // Leave a way back to the error without interrupting the current page.
      this.render();
      this.autoCloseTimer = this.ownerWindow.setTimeout(() => this.close(), 15000);
      return;
    }
    this.showResultModal(false);
  }
  showResultModal(succeeded) {
    const result = this.result;
    const error = this.error;
    this.close();
    new MindTraceOperationResultModal(this.app, this.plugin, this.configuration, succeeded, result, error).open();
  }
  updateProgress(progress) {
    if (this.cancelled || this.phase !== "running") return;
    this.progress = { ...this.progress, current: undefined, count: undefined, ...progress };
    if (this.generation || !this.minimized) {
      this.paintProgress();
    }
  }
  paintProgress() {
    if (this.generation) {
      if (this.generation.lostPage()) { this.minimize(); return; }
      this.generation.update(this.progress, Math.max(0, Math.floor((Date.now() - this.startedAt) / 1e3)));
      return;
    }
    if (this.card === null) {
      return;
    }
    const progress = this.progress;
    if (progress === null) {
      return;
    }
    const marker = this.card.querySelector(".mind-trace-operation-stage-marker");
    const title = this.card.querySelector(".mind-trace-operation-stage-title");
    const detail = this.card.querySelector(".mind-trace-operation-stage-detail");
    const elapsed = this.card.querySelector(".mind-trace-operation-elapsed");
    if (marker && marker.textContent !== `${progress.stage} / ${progress.total}`) marker.textContent = `${progress.stage} / ${progress.total}`;
    if (title) {
      title.hidden = progress.title === "正在处理";
      if (title.textContent !== progress.title) title.textContent = progress.title;
    }
    const description = progress.current !== void 0 && progress.count !== void 0 ? `${progress.detail}（${progress.current}/${progress.count}）` : progress.detail;
    if (detail && detail.textContent !== description) detail.textContent = description;
    if (elapsed !== null) elapsed.textContent = `已进行 ${Math.max(0, Math.floor((Date.now() - this.startedAt) / 1e3))} 秒`;
    for (const [index, item] of [...this.card.querySelectorAll(".mind-trace-operation-stage")].entries()) {
      item.toggleClass("is-complete", index + 1 < progress.stage);
      item.toggleClass("is-active", index + 1 === progress.stage);
    }
    const pillElapsed = this.card.querySelector(".mind-trace-toast-pill-elapsed");
    if (pillElapsed !== null) {
      pillElapsed.textContent = `${Math.max(0, Math.floor((Date.now() - this.startedAt) / 1e3))}s`;
    }
  }
  render() {
    if (this.generation) {
      this.stopTimers();
      const activity = this.generation.running(this.heading, this.minimized,
        () => this.minimized ? this.expand() : this.minimize(), () => this.cancel());
      if (activity) this.stopLlmStatus = attachLlmActivityStatus(activity, this.plugin, "", true);
      this.paintProgress();
      this.elapsedTimer = this.ownerWindow.setInterval(() => this.paintProgress(), 1e3);
      return;
    }
    if (this.card === null || this.host === null) {
      return;
    }
    this.stopTimers();
    this.dockHost();
    if (this.minimized) {
      this.card.empty();
      this.shellBuilt = false;
      const pill = this.card.createDiv({ cls: "mind-trace-toast-pill" });
      const failed = this.phase === "error";
      this.card.setAttribute("role", failed ? "alert" : "status");
      pill.createSpan({ cls: "mind-trace-toast-pill-dot", attr: { "aria-hidden": "true" } });
      const copy = pill.createDiv();
      copy.createDiv({ cls: "mind-trace-toast-pill-title", text: failed ? this.configuration.errorTitle ?? this.heading + " · 未完成" : this.heading });
      if (failed) {
        const inspect = pill.createEl("button", { text: "查看", attr: { type: "button", "aria-label": "查看出错原因" } });
        inspect.addEventListener("click", () => this.showResultModal(false));
        const close = pill.createEl("button", { text: "关闭", attr: { type: "button" } });
        close.addEventListener("click", () => this.close());
        return;
      }
      copy.createSpan({ cls: "mind-trace-toast-pill-elapsed", attr: { "aria-hidden": "true" } });
      const expand = pill.createEl("button", { text: "展开", attr: { type: "button", "aria-label": "展开任务进度" } });
      expand.addEventListener("click", () => this.expand());
      const cancel = pill.createEl("button", { cls: "mind-trace-toast-pill-cancel", text: "取消", attr: { type: "button", "aria-label": "取消任务" } });
      cancel.addEventListener("click", () => this.cancel());
      this.paintProgress();
      this.elapsedTimer = this.ownerWindow.setInterval(() => this.paintProgress(), 1e3);
      return;
    }
    if (!this.shellBuilt) {
      this.buildShell();
    }
    this.titleEl.empty();
    this.bodyEl.empty();
    this.actionsEl.empty();
    if (this.phase === "running") {
      this.card.setAttribute("role", "status");
      this.titleEl.textContent = this.heading;
      const progress = this.bodyEl.createDiv({ cls: "mind-trace-operation-progress", attr: { role: "status", "aria-live": "polite", "aria-atomic": "true" } });
      if (this.progress.total > 1) progress.createDiv({ cls: "mind-trace-operation-stage-marker" });
      else waitingBoat(progress);
      const copy = progress.createDiv({ cls: "mind-trace-operation-progress-copy" });
      copy.createDiv({ cls: "mind-trace-operation-stage-title" });
      copy.createEl("p", { cls: "mind-trace-operation-stage-detail" });
      copy.createEl("small", { cls: "mind-trace-operation-elapsed", attr: { "aria-hidden": "true" } });
      if (this.configuration.stages?.length > 1) {
        const rail = this.bodyEl.createDiv({ cls: "mind-trace-operation-stage-rail", attr: { "aria-label": "处理阶段" } });
        for (const stage of this.configuration.stages) rail.createDiv({ cls: "mind-trace-operation-stage", text: stage });
      }
      const llm = this.bodyEl.createDiv({ cls: "mind-trace-operation-llm mind-trace-llm-inline-status" });
      this.stopLlmStatus = attachLlmActivityStatus(llm, this.plugin, "", true);
      const background = this.actionsEl.createEl("button", { text: "后台继续", attr: { type: "button" } });
      background.addEventListener("click", () => this.minimize());
      const cancel = this.actionsEl.createEl("button", { text: "取消任务", attr: { type: "button" } });
      cancel.addEventListener("click", () => this.cancel());
      this.paintProgress();
      this.elapsedTimer = this.ownerWindow.setInterval(() => this.paintProgress(), 1e3);
      return;
    }
  }
};
function openMindTraceOperation(app, plugin, configuration) {
  if (configuration.confirm === false) {
    return new MindTraceTaskToast(app, plugin, configuration).open();
  }
  new MindTraceConfirmModal(app, plugin, configuration, () => {
    new MindTraceTaskToast(app, plugin, configuration).open();
  }).open();
  return null;
}
async function trashMindTraceFile(view, file, label) {
  if (view.file?.path !== file.path) {
    showMindTraceNotice("页面已经切换，未执行删除");
    return;
  }
  const current = view.app.vault.getAbstractFileByPath(file.path);
  if (!(current instanceof obsidian.TFile)) {
    showMindTraceNotice(`这篇${label}已经移动或删除`);
    return;
  }
  try {
    view.plugin.assertOperational?.();
    const meta = label === "日记" ? view.app.metadataCache?.getFileCache(current)?.frontmatter : null;
    const day = journalMetadata(meta) ? meta.date : null;
    await view.app.fileManager.trashFile(current);
    if (day && !view.app.vault.getMarkdownFiles().some(other => other !== current && journalMetadata(view.app.metadataCache.getFileCache(other)?.frontmatter, day))) {
      rememberDays(view.app, [day], true);
    }
    view.plugin.historyIndex?.invalidate(file.path);
    view.plugin.emitMetricsChanged([file.path]);
    showMindTraceNotice(`${label}已删除`);
    view.leaf.detach();
  } catch (error) {
    showMindTraceNotice(`无法删除${label}：${errorMessage(error)}`, 8e3);
  }
}
function confirmMindTraceFileDeletion(view, label) {
  const file = view.file;
  if (!(file instanceof obsidian.TFile)) {
    showMindTraceNotice(`这篇${label}已经移动或删除`);
    return;
  }
  const description = label === "日记" ? "仅删除当前日记文件；已有周记和月记文件不会同时删除。文件将按照 Obsidian 当前的文件删除设置处理。" : `仅删除当前${label}文件；用于生成它的日记不会被删除。文件将按照 Obsidian 当前的文件删除设置处理。`;
  new MindTraceConfirmModal(view.app, view.plugin, {
    eyebrow: `心迹${label} · 删除确认`,
    title: `删除这篇${label}？`,
    description,
    confirmLabel: `删除${label}`,
    warning: true
  }, () => {
    void trashMindTraceFile(view, file, label);
  }).open();
}

var OBSERVATION_VIEW_TYPE = "mind-trace-observation-file-view";
var SavedObservationView = class extends obsidian.TextFileView {
  declare plugin: any;
  private generation = 0;
  private position = new SeeingPosition();
  constructor(leaf, plugin) {
    super(leaf);
    watchPaneToolbar(this);
    this.plugin = plugin;
    if (this.plugin.onMetricsChanged) this.register(this.plugin.onMetricsChanged(() => {
      if (this.file && this.contentEl.isConnected && plugin.isPrivacyUnlocked()) void this.reload();
    }));
  }
  getViewType() { return OBSERVATION_VIEW_TYPE; }
  getDisplayText() { return this.file?.basename ?? "心迹照见"; }
  getIcon() { return "scan-eye"; }
  getViewData() { return this.data; }
  setViewData(data) { this.data = data; this.render(); }
  clear() { ++this.generation; this.position.clear(); this.contentEl.empty(); }
  private async reload() {
    const file = this.file, generation = ++this.generation;
    if (!file || !this.plugin.isPrivacyUnlocked()) return;
    try {
      const data = await this.app.vault.cachedRead(file);
      if (this.file !== file || this.generation !== generation || !this.plugin.isPrivacyUnlocked()) return;
      this.setViewData(data);
    } catch {
      if (generation === this.generation && this.plugin.isPrivacyUnlocked()) this.render();
    }
  }
  render() {
    const generation = ++this.generation;
    this.position.before(this.contentEl, this.plugin.isPrivacyUnlocked?.() === true);
    this.contentEl.empty();
    this.contentEl.addClass("mind-trace-surface", "mind-trace-view", "mind-trace-saved-file-view", "mind-trace-observation-file-view");
    if (renderPrivacyGate(this.contentEl, this.plugin)) return;
    const shell = this.contentEl.createDiv({ cls: "mind-trace-page-shell mind-trace-observation-page mt-visit-file" });
    try {
      const snapshot = parseObservationMarkdown(this.data, this.file?.path ?? "");
      const { file, plugin } = this;
      const path = snapshot.filePath;
      const current = () => generation === this.generation && path === this.file?.path && this.leaf.view === this &&
        this.contentEl.isConnected && plugin.isPrivacyUnlocked();
      const modifiedAt = file?.stat?.mtime;
      const actions = shell.createDiv({ cls: "mind-trace-actions" });
      const edit = actions.createEl("button", { text: "编辑 Markdown", attr: { type: "button" } });
      edit.addEventListener("click", () => { if (current()) void plugin.openProtectedMarkdownSource(this.leaf, file); });
      const open = actions.createEl("button", { cls: "mod-cta", text: "在照见中打开", attr: { type: "button" } });
      open.addEventListener("click", () => void this.plugin.openSeeing(snapshot.filePath));
      const remove = actions.createEl("button", { text: "删除", attr: { type: "button" } });
      remove.addEventListener("click", () => {
        if (!current()) return;
        openMindTraceOperation(this.app, this.plugin, { eyebrow: "照见 · 删除确认", title: "删除这份照见记录？", description: "只删除当前 Markdown 文件，不影响来源报告、日记或其他历史版本。", confirmLabel: "删除", warning: true, run: async () => plugin.deleteSelfObservation(path), onSuccess: () => { if (this.file === file) this.leaf.detach(); }, successTitle: "照见记录已移到废纸篓", successDetail: "其他内容仍然保留。", backgroundSuccess: "照见记录已删除" });
      });
      const mountBar = () => {
        installReaderBar(shell, this.plugin, actions, { kind: "照见", seeing: open });
        this.position.restore(this.contentEl);
      };
      remove.addClass("mind-trace-delete-file");
      const fallback = () => {
        const group = groupSeeingHistory([{ file, snapshot, modifiedAt }])[0];
        renderSeeingRecord(shell, { plugin, group, path, verified: false, version: target => void plugin.openSeeing(target), update: () => {} });
        mountBar();
      };
      if (!plugin.observationRepository || !file) { fallback(); return; }
      const loading = shell.createDiv();
      readingStatus(loading, "正在核对历次回看…", true);
      const unavailable = (error?: unknown) => {
        if (!current()) return;
        loading.empty();
        readingProblem(loading, { title: "暂时无法核对历次回看，这份记录仍可阅读。", inline: true, error,
          retry: () => { if (current()) return this.reload(); }
        });
        fallback();
      };
      void loadSeeingContext(plugin, current).then(data => {
        if (!data || !current()) return;
        const group = groupSeeingHistory(data.observations).find(g => g.versions.some(item => item.file.path === path));
        const source = group?.versions.find(item => item.file.path === path);
        if (!source?.snapshot || source.snapshot.id !== snapshot.id || source.modifiedAt !== modifiedAt ||
            file.stat.mtime !== modifiedAt || JSON.stringify(source.snapshot) !== JSON.stringify(snapshot)) {
          unavailable(data.warning);
          return;
        }
        loading.remove();
        if (data.warning) {
          readingProblem(shell, { title: "部分来源暂时无法读取", error: data.warning, inline: true,
            retry: () => { if (current()) return this.reload(); }
          });
        }
        const followup = activeSeeingFollowup(plugin, group, data.reading?.followups);
        renderSeeingRecord(shell, {
          plugin, group, path, verified: true, reports: data.reportsAvailable ? data.reports : undefined, followup,
          skip: followup ? () => { skipSeeingFollowup(plugin, followup); this.render(); } : undefined,
          write: () => { if (current()) void plugin.openSeeing(path, "write"); },
          review: plugin.isProviderConfigured() && (data.reports.length || data.hasRecent)
            ? () => { if (plugin.isPrivacyUnlocked() && file === this.file) void plugin.openSeeing(path, "review"); } : undefined,
          version: target => {
            if (current()) void this.leaf.setViewState({ type: OBSERVATION_VIEW_TYPE, state: { file: target }, active: true });
          },
          update: () => { if (current()) void this.reload(); }
        });
        mountBar();
      }, unavailable);
    } catch (error) {
      shell.empty();
      const source = this.file;
      fileProblem(shell, "这份照见记录", error, () => {
        if (source && this.file === source && this.plugin.isPrivacyUnlocked()) return this.plugin.openProtectedMarkdownSource(this.leaf, source);
      });
    }
  }
};
