// src/defaults.ts
import { localDateString, localTimeString } from "./date-utils";
import { DEFAULT_PATH_SETTINGS, normalizePathSettings } from "./paths";
import { autoLockMinutes, DEFAULT_AUTO_LOCK_MINUTES, PASSWORD_KDF_ITERATIONS } from "./privacy";

export { configuredCoreQuestionSkippable, CORE_QUESTIONS, DEFAULT_SETTINGS, configuredAdaptiveQuestionLimit, configuredCoreQuestions, createDraft, draftAdaptiveQuestionLimit, draftCoreQuestions, emptySelfObservation, normalizePluginSettings };
var CORE_QUESTIONS = [
  "把今天从早到晚扫一遍，你记得哪些片段？",
  "这些片段里，什么让你有感觉？为什么？",
  "今天还有什么没收尾、没说完，或想带到明天？"
];
var DEFAULT_ADAPTIVE_QUESTION_LIMIT = 2;
var DEFAULT_SETTINGS = {
  activeProvider: "openai",
  credentialInitialized: false,
  providers: {
    openai: {
      model: "gpt-5-mini",
      credentialSource: "secret-storage",
      secretId: "",
      baseUrl: "https://api.openai.com/v1",
      thinkingMode: "auto"
    },
    anthropic: {
      model: "claude-sonnet-4-5",
      credentialSource: "secret-storage",
      secretId: "",
      baseUrl: "https://api.anthropic.com/v1",
      thinkingMode: "auto"
    },
    gemini: {
      model: "gemini-3.1-flash",
      credentialSource: "secret-storage",
      secretId: "",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      thinkingMode: "auto"
    },
    kimi: {
      model: "kimi-k2.6",
      credentialSource: "secret-storage",
      secretId: "",
      baseUrl: "https://api.moonshot.cn/v1",
      thinkingMode: "auto"
    },
    deepseek: {
      model: "deepseek-v4-flash",
      credentialSource: "secret-storage",
      secretId: "",
      baseUrl: "https://api.deepseek.com",
      thinkingMode: "auto"
    },
    qwen: {
      model: "qwen3.7-plus",
      credentialSource: "secret-storage",
      secretId: "",
      baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      thinkingMode: "auto"
    },
    "openai-compatible": {
      model: "",
      credentialSource: "none",
      secretId: "",
      baseUrl: "http://localhost:11434/v1",
      thinkingMode: "auto"
    }
  },
  coreQuestions: [...CORE_QUESTIONS],
  coreQuestionSkippable: [false, true, true],
  adaptiveQuestionLimit: DEFAULT_ADAPTIVE_QUESTION_LIMIT,
  ...DEFAULT_PATH_SETTINGS,
  journalRuledLines: true,
  journalFirstLineIndent: true,
  aiTasksInBackground: false,
  autoLockMinutes: DEFAULT_AUTO_LOCK_MINUTES,
  historyDays: 7,
  reflectionTone: "gentle",
  customInstructions: "",
  dashboardRange: 30,
  weeklyReportAutoGenerate: true,
  weeklyReportMinimumDays: 5,
  weeklyReportExperience: {
    maxThemeChapters: 4,
    readingDensity: "balanced",
    topicAnalysisDepth: "concise",
    callbackRange: "adaptive",
    guidanceMode: "none",
    showAppendix: true
  },
  weeklyEventLimit: 50,
  weeklyGraphEventLimit: 20,
  monthlyReportAutoGenerate: true,
  monthlyReportMinimumWeeks: 4,
  monthlyGraphEventLimit: 100,
  continuityDormantDays: 21,
  callbackHistoryCap: 500,
  security: {
    version: 1,
    salt: "",
    verifier: "",
    iterations: PASSWORD_KDF_ITERATIONS,
    enabled: true
  }
};
function normalizePluginSettings(value) {
  const source = typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
  const providerKinds = Object.keys(DEFAULT_SETTINGS.providers);
  const providers = {};
  for (const kind of providerKinds) {
    const defaults = DEFAULT_SETTINGS.providers[kind];
    const candidate = typeof source.providers?.[kind] === "object" && source.providers[kind] !== null && !Array.isArray(source.providers[kind]) ? source.providers[kind] : {};
    const credentialSources = kind === "openai-compatible" ? ["secret-storage", "none"] : ["secret-storage"];
    providers[kind] = {
      model: typeof candidate.model === "string" ? candidate.model.trim() : defaults.model,
      credentialSource: credentialSources.includes(candidate.credentialSource) ? candidate.credentialSource : defaults.credentialSource,
      secretId: typeof candidate.secretId === "string" ? candidate.secretId.trim() : "",
      ...Object.prototype.hasOwnProperty.call(defaults, "baseUrl") ? {
        baseUrl: typeof candidate.baseUrl === "string" ? candidate.baseUrl.trim() : defaults.baseUrl
      } : {},
      thinkingMode: ["auto", "on", "off"].includes(candidate.thinkingMode) ? candidate.thinkingMode : defaults.thinkingMode
    };
  }
  const questionEntries = Array.isArray(source.coreQuestions) ? source.coreQuestions.map((question, index) => ({ question, index })).filter(({ question }) => typeof question === "string" && question.trim().length > 0).slice(0, 8) : [];
  const questions = questionEntries.map(({ question }) => question.trim());
  const skipFlags = configuredCoreQuestionSkippable(source);
  const activeProvider = providerKinds.includes(source.activeProvider) ? source.activeProvider : DEFAULT_SETTINGS.activeProvider;
  const rawHistoryDays = Number(source.historyDays);
  const historyDays = Number.isFinite(rawHistoryDays) ? Math.min(30, Math.max(0, Math.round(rawHistoryDays))) : DEFAULT_SETTINGS.historyDays;
  const dashboardRange = [7, 30, 90].includes(Number(source.dashboardRange)) ? Number(source.dashboardRange) : DEFAULT_SETTINGS.dashboardRange;
  const weeklyExperienceSource = typeof source.weeklyReportExperience === "object" && source.weeklyReportExperience !== null && !Array.isArray(source.weeklyReportExperience) ? source.weeklyReportExperience : {};
  const securitySource = typeof source.security === "object" && source.security !== null && !Array.isArray(source.security) ? source.security : {};
  const iterations = Number.isInteger(securitySource.iterations) && securitySource.iterations >= 1e5 && securitySource.iterations <= 2e6 ? securitySource.iterations : PASSWORD_KDF_ITERATIONS;
  const pathSettings = normalizePathSettings(source);
  return {
    activeProvider,
    credentialInitialized: source.credentialInitialized === true,
    providers,
    coreQuestions: questions.length > 0 ? questions : [...CORE_QUESTIONS],
    coreQuestionSkippable: questions.length > 0 ? questionEntries.map(({ index }) => skipFlags[index]) : [false, true, true],
    adaptiveQuestionLimit: configuredAdaptiveQuestionLimit(source),
    ...pathSettings,
    journalRuledLines: source.journalRuledLines !== false,
    journalFirstLineIndent: source.journalFirstLineIndent !== false,
    aiTasksInBackground: source.aiTasksInBackground === true,
    autoLockMinutes: autoLockMinutes(source.autoLockMinutes),
    historyDays,
    reflectionTone: ["gentle", "direct", "companion"].includes(source.reflectionTone) ? source.reflectionTone : DEFAULT_SETTINGS.reflectionTone,
    customInstructions: typeof source.customInstructions === "string" ? source.customInstructions.trim() : "",
    dashboardRange,
    weeklyReportAutoGenerate: source.weeklyReportAutoGenerate !== false,
    weeklyReportMinimumDays: Math.min(7, Math.max(4, Math.round(Number(source.weeklyReportMinimumDays) || DEFAULT_SETTINGS.weeklyReportMinimumDays))),
    weeklyReportExperience: {
      maxThemeChapters: [2, 3, 4].includes(Number(weeklyExperienceSource.maxThemeChapters)) ? Number(weeklyExperienceSource.maxThemeChapters) : DEFAULT_SETTINGS.weeklyReportExperience.maxThemeChapters,
      readingDensity: ["compact", "balanced", "rich"].includes(weeklyExperienceSource.readingDensity) ? weeklyExperienceSource.readingDensity : DEFAULT_SETTINGS.weeklyReportExperience.readingDensity,
      topicAnalysisDepth: ["off", "concise", "deep"].includes(weeklyExperienceSource.topicAnalysisDepth) ? weeklyExperienceSource.topicAnalysisDepth : DEFAULT_SETTINGS.weeklyReportExperience.topicAnalysisDepth,
      callbackRange: ["previous-week", "four-weeks", "adaptive"].includes(weeklyExperienceSource.callbackRange) ? weeklyExperienceSource.callbackRange : DEFAULT_SETTINGS.weeklyReportExperience.callbackRange,
      guidanceMode: ["none", "experiment", "suggestions", "question"].includes(weeklyExperienceSource.guidanceMode) ? weeklyExperienceSource.guidanceMode : DEFAULT_SETTINGS.weeklyReportExperience.guidanceMode,
      showAppendix: weeklyExperienceSource.showAppendix !== false
    },
    weeklyEventLimit: Math.min(100, Math.max(10, Math.round((Number(source.weeklyEventLimit) || 50) / 5) * 5)),
    weeklyGraphEventLimit: Math.min(50, Math.max(5, Math.min(Number(source.weeklyEventLimit) || 50, Math.round(Number(source.weeklyGraphEventLimit) || 20)))),
    monthlyReportAutoGenerate: source.monthlyReportAutoGenerate !== false,
    monthlyReportMinimumWeeks: Math.min(5, Math.max(1, Math.round(Number(source.monthlyReportMinimumWeeks) || DEFAULT_SETTINGS.monthlyReportMinimumWeeks))),
    monthlyGraphEventLimit: Math.min(200, Math.max(50, Math.round((Number(source.monthlyGraphEventLimit) || 100) / 10) * 10)),
    continuityDormantDays: Math.min(90, Math.max(7, Math.round(Number(source.continuityDormantDays) || DEFAULT_SETTINGS.continuityDormantDays))),
    callbackHistoryCap: Math.min(2000, Math.max(50, Math.round(Number(source.callbackHistoryCap) || DEFAULT_SETTINGS.callbackHistoryCap))),
    security: {
      version: 1,
      salt: typeof securitySource.salt === "string" ? securitySource.salt : "",
      verifier: typeof securitySource.verifier === "string" ? securitySource.verifier : "",
      iterations,
      enabled: typeof securitySource.enabled === "boolean" ? securitySource.enabled : typeof securitySource.salt === "string" && securitySource.salt.length > 0 && typeof securitySource.verifier === "string" && securitySource.verifier.length > 0
    }
  };
}
function emptySelfObservation() {
  return {
    version: 3,
    generatedAt: "",
    sources: [],
    maturity: null,
    analysis: null,
    feedback: {}
  };
}

function configuredCoreQuestions(settings) {
  if (!Array.isArray(settings.coreQuestions) || settings.coreQuestions.length === 0) {
    return [...CORE_QUESTIONS];
  }
  return [...settings.coreQuestions];
}
function configuredCoreQuestionSkippable(settings) {
  return configuredCoreQuestions(settings).map((question, index) => {
    const flag = settings.coreQuestionSkippable?.[index];
    return typeof flag === "boolean" ? flag : CORE_QUESTIONS.slice(1).includes(question);
  });
}
function configuredAdaptiveQuestionLimit(settings) {
  const limit = settings.adaptiveQuestionLimit;
  if (!Number.isInteger(limit) || limit < 0 || limit > 5) {
    return DEFAULT_ADAPTIVE_QUESTION_LIMIT;
  }
  return limit;
}
function draftCoreQuestions(draft) {
  if (!Array.isArray(draft.coreQuestions) || draft.coreQuestions.length === 0) {
    return [...CORE_QUESTIONS];
  }
  return draft.coreQuestions;
}
function draftAdaptiveQuestionLimit(draft) {
  const limit = draft.adaptiveQuestionLimit;
  if (!Number.isInteger(limit) || limit < 0 || limit > 5) {
    return DEFAULT_ADAPTIVE_QUESTION_LIMIT;
  }
  return limit;
}
function createDraft(settings) {
  const coreQuestions = settings === void 0 ? [...CORE_QUESTIONS] : configuredCoreQuestions(settings);
  const adaptiveQuestionLimit = settings === void 0 ? DEFAULT_ADAPTIVE_QUESTION_LIMIT : configuredAdaptiveQuestionLimit(settings);
  const createdAt = /* @__PURE__ */ new Date();
  return {
    createdAt: createdAt.toISOString(),
    entryDate: localDateString(createdAt),
    entryTime: localTimeString(createdAt),
    step: 0,
    coreQuestions,
    coreQuestionSkippable: configuredCoreQuestionSkippable(settings ?? {}),
    adaptiveQuestionLimit,
    ratings: {
      mood: null,
      energy: null,
      stress: null
    },
    answers: [],
    pendingQuestion: null,
    adaptiveCount: 0,
    generated: null
  };
}
