// src/settings.ts
import * as obsidian from "obsidian";
import { problemDetails, problemSummary } from "./page-feedback";
import { configuredCoreQuestionSkippable, CORE_QUESTIONS, DEFAULT_SETTINGS, configuredAdaptiveQuestionLimit, configuredCoreQuestions } from "./defaults";
import { errorMessage, showMindTraceFieldError } from "./journal-view";
import { AUTO_LOCK_MINUTES, autoLockLabel, autoLockMinutes } from "./privacy";
import { moveFolderContents } from "./path-migration";
import { pendingDrafts } from "./dated-drafts";
import { openDeviceSync } from "./device-sync-ui";
import { DEFAULT_PATH_SETTINGS, normalizeChildFolderValue, normalizeVaultFolderValue, resolveJournalFolder, resolveMindTraceRoot, resolveObservationFolder, resolveReportRootFolder, validatePathSettings } from "./paths";
import { attachLlmActivityStatus, captureMindTraceContext, isBaseUrlProvider, openMindTraceOperation, restoreMindTraceContext } from "./providers";
import { mindTraceWindow, showMindTraceNotice } from "./runtime-preamble";

export { MindTraceSettingTab, PROVIDER_LABELS };
var PROVIDER_LABELS = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  gemini: "Gemini",
  kimi: "Kimi",
  deepseek: "DeepSeek",
  qwen: "Qwen",
  "openai-compatible": "OpenAI-compatible"
};
var PROVIDER_MODEL_PRESETS = {
  kimi: [
    { value: "kimi-k3", label: "Kimi K3" },
    { value: "kimi-k2.6", label: "Kimi K2.6" }
  ],
  deepseek: [
    { value: "deepseek-v4-flash", label: "DeepSeek V4 Flash" },
    { value: "deepseek-v4-pro", label: "DeepSeek V4 Pro" }
  ],
  qwen: [
    { value: "qwen3.8-max", label: "Qwen 3.8 Max" },
    { value: "qwen3.7-plus", label: "Qwen 3.7 Plus" },
    { value: "qwen3.7-flash", label: "Qwen 3.7 Flash" }
  ]
};
var CUSTOM_MODEL_OPTION = "__mind_trace_custom_model__";
var THINKING_LABELS = {
  auto: "自动（服务商默认）",
  off: "关闭深度思考",
  on: "开启深度思考"
};
var TONE_LABELS = {
  gentle: "温和但具体",
  direct: "直接教练式",
  companion: "纯陪伴式"
};
var PrivacyPasswordModal = class extends obsidian.Modal {
  declare plugin: any;
  declare onDone: () => void;
  constructor(app, plugin, onDone) {
    super(app);
    this.plugin = plugin;
    this.onDone = onDone;
  }
  onOpen() {
    const { contentEl } = this;
    this.modalEl.addClass("mt-native-dialog", "mind-trace-surface", "mind-trace-password-modal-shell", "mind-trace-dialog-shell");
    contentEl.empty();
    contentEl.addClass("mind-trace-password-modal");
    const configured = this.plugin.isPasswordConfigured();
    const eyebrow = contentEl.createDiv({ cls: "mind-trace-dialog-eyebrow", text: "心迹 · 隐私" });
    eyebrow.setAttribute("aria-hidden", "true");
    contentEl.createDiv({ cls: "mind-trace-dialog-title", text: configured ? "管理心迹密码" : "设置心迹密码" });
    contentEl.createEl("p", {
      cls: "mind-trace-dialog-body",
      text: "密码只保护心迹插件界面，不会加密 vault 中的 Markdown 原文。"
    });
    const form = contentEl.createEl("form", { cls: "mind-trace-password-form" });
    let current = null;
    if (configured && !this.plugin.isPrivacyUnlocked()) {
      current = form.createEl("input", {
        attr: {
          type: "password",
          placeholder: "当前密码",
          autocomplete: "current-password",
          "aria-label": "当前心迹密码"
        }
      });
    }
    const next = form.createEl("input", {
      attr: {
        type: "password",
        placeholder: configured ? "新密码（至少 8 个字符）" : "密码（至少 8 个字符）",
        autocomplete: "new-password",
        "aria-label": configured ? "新心迹密码" : "心迹密码"
      }
    });
    const confirmation = form.createEl("input", {
      attr: {
        type: "password",
        placeholder: "再次输入新密码",
        autocomplete: "new-password",
        "aria-label": "确认新心迹密码"
      }
    });
    const error = form.createEl("p", {
      cls: "mind-trace-lock-error",
      attr: { role: "alert", "aria-live": "polite" }
    });
    const actions = form.createDiv({ cls: "mind-trace-actions mind-trace-dialog-actions" });
    const cancel = actions.createEl("button", { text: "取消", attr: { type: "button" } });
    cancel.addEventListener("click", () => this.close());
    let save = null;
    if (configured) {
      const remove = actions.createEl("button", {
        cls: "mod-warning",
        text: "移除密码",
        attr: { type: "button" }
      });
      remove.addEventListener("click", () => {
        if (current !== null && current.value.length === 0) {
          error.textContent = "请输入当前密码";
          current.focus();
          return;
        }
        const currentPassword = current?.value ?? "";
        openMindTraceOperation(this.app, this.plugin, {
          eyebrow: "心迹设置 · 隐私",
          title: "移除心迹密码？",
          description: "移除后，心迹页面会要求重新设置密码才能进入；Vault 中的 Markdown 原文不会改变。",
          confirmLabel: "移除密码",
          warning: true,
          stages: ["验证并移除密码"],
          run: async (update) => {
            update({ stage: 1, total: 1, title: "验证并移除密码", detail: "正在更新本地隐私设置。" });
            await this.plugin.removePrivacyPassword(currentPassword);
          },
          onSuccess: () => {
            showMindTraceNotice("心迹密码已移除");
            this.close();
            this.onDone();
          },
          successTitle: "心迹密码已移除",
          successDetail: "下次进入心迹页面时需要重新设置密码。",
          successLabel: "返回设置"
        });
      });
    }
    save = actions.createEl("button", {
      cls: "mod-cta",
      text: configured ? "更新密码" : "设置密码",
      attr: { type: "submit" }
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      error.textContent = "";
      if (next.value.length < 8) {
        error.textContent = "密码至少需要 8 个字符";
        next.focus();
        return;
      }
      if (next.value !== confirmation.value) {
        error.textContent = "两次输入的新密码不一致";
        confirmation.focus();
        return;
      }
      save.disabled = true;
      void (configured ? this.plugin.changePrivacyPassword(current?.value ?? "", next.value) : this.plugin.configurePrivacyPassword(next.value)).then(() => {
        showMindTraceNotice(configured ? "心迹密码已更新" : "心迹密码已设置");
        this.close();
        this.onDone();
      }).catch((reason) => {
        error.textContent = reason instanceof Error ? reason.message : "无法保存密码";
        save.disabled = false;
      });
    });
    mindTraceWindow(this.contentEl).requestAnimationFrame(() => (current ?? next).focus());
  }
  onClose() {
    this.contentEl.empty();
  }
};
var MindTraceSettingTab = class extends obsidian.PluginSettingTab {
  declare plugin: any;
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  connectionTestBusy = false;
  private activeSection = "";
  private settingsQuery = "";
  display(preserveContext = false) {
    const { containerEl } = this;
    const context = preserveContext ? captureMindTraceContext(containerEl) : null;
    containerEl.empty();
    containerEl.addClass("mind-trace-surface", "mind-trace-settings");
    const providerSection = this.createSection(
      "模型与连接",
      "用于追问、整理日记、生成周记和月记，以及按需分析照见中的问题。"
    );
    const providerCard = providerSection.createDiv({ cls: "mind-trace-provider-card" });
    this.renderProviderCard(providerCard);
    this.preferenceToggle(providerSection, "aiTasksInBackground", "AI 任务默认后台运行",
      "整理日记、生成回顾和照见时，进度收在窗口右下角。发送前的确认照常保留。");
    this.renderDialogueSettings();
    const pathSection = this.createSection(
      "文件与目录",
      "日记、报告和照见使用心迹根目录下的独立子目录。"
    );
    this.renderPathSettings(pathSection);
    const journalSection = this.createSection(
      "日记与回顾",
      "调整日记的排版和心迹回应你的方式。"
    );
    this.preferenceToggle(journalSection, "journalRuledLines", "日记正文横线", "在待保存和已保存的日记正文下显示淡横线。");
    this.preferenceToggle(journalSection, "journalFirstLineIndent", "日记首行缩进", "正文每段首行缩进两个字。校样和阅读页同步生效，原文不变。");
    const historySetting = new obsidian.Setting(journalSection).setName("参考近期日记").setDesc(
      `用于追问和整理日记。近期窗口为 ${this.plugin.settings.historyDays} 天，另外按主题检索过去一年。0 关闭日记历史，保留已确认偏好`
    );
    let historyText;
    let historySlider;
    const applyHistoryDays = async (raw, source) => {
      if (!Number.isFinite(raw)) {
        return;
      }
      const value = Math.max(0, Math.min(30, Math.round(raw)));
      this.plugin.settings.historyDays = value;
      historySetting.setDesc(
        `用于追问和整理日记。当前参考最近 ${value} 天，0 表示关闭`
      );
      if (source !== "text") {
        historyText?.setValue(String(value));
      } else if (historyText?.getValue() !== String(value)) {
        historyText?.setValue(String(value));
      }
      if (source !== "slider") {
        historySlider?.setValue(value);
      }
      await this.plugin.saveSettings();
    };
    historySetting.addText((text) => {
      historyText = text;
      text.inputEl.type = "number";
      text.inputEl.min = "0";
      text.inputEl.max = "30";
      text.inputEl.step = "1";
      text.inputEl.addClass("mind-trace-number-input");
      text.setValue(String(this.plugin.settings.historyDays)).onChange(async (value) => {
        if (value.trim().length > 0) {
          await applyHistoryDays(Number(value), "text");
        }
      });
      text.inputEl.addEventListener("blur", () => {
        text.setValue(String(this.plugin.settings.historyDays));
      });
    });
    historySetting.addSlider(
      (slider) => {
        historySlider = slider;
        slider.setLimits(0, 30, 1).setValue(this.plugin.settings.historyDays).setDynamicTooltip().onChange(async (value) => {
          await applyHistoryDays(value, "slider");
        });
      }
    );
    new obsidian.Setting(journalSection).setName("回顾语气").setDesc("控制周记和月记的表达方式").addDropdown((dropdown) => {
      for (const [value, label] of Object.entries(TONE_LABELS)) {
        dropdown.addOption(value, label);
      }
      dropdown.setValue(this.plugin.settings.reflectionTone).onChange(async (value) => {
        this.plugin.settings.reflectionTone = value;
        await this.plugin.saveSettings();
      });
    });
    new obsidian.Setting(journalSection).setName("个人化说明").setDesc("例如：少用鼓励套话、关注工作边界、不要替我下结论").addTextArea(
      (text) => text.setPlaceholder("可选").setValue(this.plugin.settings.customInstructions).onChange(async (value) => {
        this.plugin.settings.customInstructions = value.trim();
        await this.plugin.saveSettings();
      })
    );
    const analysisSection = this.createSection(
      "回顾与分析",
      "进入已解锁的主页、回顾或日记阅读页时检查。生成会把日记正文、自评、事件、切片和相关历史线索发送给当前模型，缺失的事件会补写回原日记。"
    );
    new obsidian.Setting(analysisSection).setName("自动补齐上周周记").setDesc(
      "每次启动最多自动尝试一次。达到条件后，生成缺失的上周周记或补全未改动的新预览，并保留历史版本。旧版预览、手动编辑过的文件和正式周记需手动更新。"
    ).addToggle((toggle) => toggle.setValue(this.plugin.settings.weeklyReportAutoGenerate !== false).onChange(async (value) => {
      this.plugin.settings.weeklyReportAutoGenerate = value;
      await this.plugin.saveSettings();
      this.plugin.refreshJournalViews();
    }));
    const minimumDays = Math.min(7, Math.max(4, Number(this.plugin.settings.weeklyReportMinimumDays) || 5));
    this.plugin.settings.weeklyReportMinimumDays = minimumDays;
    const minimumSetting = new obsidian.Setting(analysisSection).setName("周记最低记录日").setDesc(
      `当前为 ${minimumDays} 天；低于门槛时不调用模型`
    );
    minimumSetting.addSlider((slider) => {
      slider.sliderEl.setAttribute("data-mind-trace-focus-key", "weekly-minimum-days");
      return slider.setLimits(4, 7, 1).setValue(minimumDays).setDynamicTooltip().onChange(async (value) => {
      this.plugin.settings.weeklyReportMinimumDays = value;
      minimumSetting.setDesc(`当前为 ${value} 天；低于门槛时不调用模型`);
      await this.plugin.saveSettings();
      this.plugin.refreshJournalViews();
      });
    });
    const weeklyExperience = this.plugin.settings.weeklyReportExperience;
    new obsidian.Setting(analysisSection).setName("主题章节上限").setDesc("只决定最多展开几条生活主线；记录不足时会自动减少。")
      .addDropdown((dropdown) => dropdown.addOption("2", "最多 2 章").addOption("3", "最多 3 章").addOption("4", "最多 4 章").setValue(String(weeklyExperience.maxThemeChapters)).onChange(async (value) => {
        weeklyExperience.maxThemeChapters = Number(value);
        await this.plugin.saveSettings();
      }));
    new obsidian.Setting(analysisSection).setName("周记阅读密度").setDesc("控制章节展开程度，不改变事实与证据要求。")
      .addDropdown((dropdown) => dropdown.addOption("compact", "简洁").addOption("balanced", "均衡").addOption("rich", "丰富").setValue(weeklyExperience.readingDensity).onChange(async (value) => {
        weeklyExperience.readingDensity = value;
        await this.plugin.saveSettings();
      }));
    new obsidian.Setting(analysisSection).setName("轻量观察篇幅").setDesc("只在跨日证据能形成有效观察时显示，不强迫每个主题输出，也不增加每章建议。")
      .addDropdown((dropdown) => dropdown.addOption("off", "关闭").addOption("concise", "简洁").addOption("deep", "稍详细").setValue(weeklyExperience.topicAnalysisDepth).onChange(async (value) => {
        weeklyExperience.topicAnalysisDepth = value;
        await this.plugin.saveSettings();
      }));
    new obsidian.Setting(analysisSection).setName("历史 callback 范围").setDesc("自适应会先看上周，再看最近四周，最后只沿已持续追踪的线索回望更早记录。")
      .addDropdown((dropdown) => dropdown.addOption("previous-week", "仅上周").addOption("four-weeks", "最近四周").addOption("adaptive", "自适应历史").setValue(weeklyExperience.callbackRange).onChange(async (value) => {
        weeklyExperience.callbackRange = value;
        await this.plugin.saveSettings();
      }));
    new obsidian.Setting(analysisSection).setName("周记收束方式").setDesc("默认自然收束，不额外添加建议；明确的计划和已有尝试的后续仍会保留。")
      .addDropdown((dropdown) => dropdown.addOption("none", "自然收束（不额外建议）").addOption("experiment", "一个小尝试").addOption("suggestions", "建议清单").addOption("question", "只留问题").setValue(weeklyExperience.guidanceMode).onChange(async (value) => {
        weeklyExperience.guidanceMode = value;
        await this.plugin.saveSettings();
      }));
    new obsidian.Setting(analysisSection).setName("显示扩展附录").setDesc("附录默认折叠，包含完整事件图谱与数据覆盖说明；生活片段始终保留在正文。")
      .addToggle((toggle) => toggle.setValue(weeklyExperience.showAppendix !== false).onChange(async (value) => {
        weeklyExperience.showAppendix = value;
        await this.plugin.saveSettings();
      }));
    const weeklyEventLimit = Math.min(100, Math.max(10, Math.round((Number(this.plugin.settings.weeklyEventLimit) || 50) / 5) * 5));
    this.plugin.settings.weeklyEventLimit = weeklyEventLimit;
    const eventLimitSetting = new obsidian.Setting(analysisSection).setName("每周事件上限").setDesc(
      `当前最多保留 ${weeklyEventLimit} 件事件；人工确认内容不会因降低上限而删除`
    );
    eventLimitSetting.addSlider((slider) => {
      slider.sliderEl.setAttribute("data-mind-trace-focus-key", "weekly-event-limit");
      return slider.setLimits(10, 100, 5).setValue(weeklyEventLimit).setDynamicTooltip().onChange(async (value) => {
      this.plugin.settings.weeklyEventLimit = value;
      if (this.plugin.settings.weeklyGraphEventLimit > value) {
        this.plugin.settings.weeklyGraphEventLimit = Math.max(5, Math.min(50, value));
      }
      eventLimitSetting.setDesc(`当前最多保留 ${value} 件事件；人工确认内容不会因降低上限而删除`);
      await this.plugin.saveSettings();
      this.display(true);
      this.plugin.refreshJournalViews();
      this.plugin.refreshWeeklyEventViews();
      });
    });
    const weeklyGraphEventLimit = Math.min(50, Math.max(5, Math.min(weeklyEventLimit, Math.round(Number(this.plugin.settings.weeklyGraphEventLimit) || 20))));
    this.plugin.settings.weeklyGraphEventLimit = weeklyGraphEventLimit;
    const graphLimitSetting = new obsidian.Setting(analysisSection).setName("星图显示事件数").setDesc(
      `当前同时显示 ${weeklyGraphEventLimit} 件；完整内容始终保留在事件账中`
    );
    graphLimitSetting.addSlider((slider) => {
      slider.sliderEl.setAttribute("data-mind-trace-focus-key", "weekly-graph-event-limit");
      return slider.setLimits(5, Math.min(50, weeklyEventLimit), 1).setValue(weeklyGraphEventLimit).setDynamicTooltip().onChange(async (value) => {
      this.plugin.settings.weeklyGraphEventLimit = value;
      graphLimitSetting.setDesc(`当前同时显示 ${value} 件；完整内容始终保留在事件账中`);
      await this.plugin.saveSettings();
      this.plugin.refreshJournalViews();
      this.plugin.refreshWeeklyEventViews();
      });
    });
    new obsidian.Setting(analysisSection).setName("自动补齐上月月记").setDesc(
      "每次启动最多自动尝试一次。达到条件后，生成缺失的上月月记或补全未改动的新预览，并保留历史版本。旧版预览、手动编辑过的文件和正式月记需手动更新。"
    ).addToggle((toggle) => toggle.setValue(this.plugin.settings.monthlyReportAutoGenerate !== false).onChange(async (value) => {
      this.plugin.settings.monthlyReportAutoGenerate = value;
      await this.plugin.saveSettings();
      this.plugin.refreshJournalViews();
    }));
    const minimumWeeks = Math.min(5, Math.max(1, Number(this.plugin.settings.monthlyReportMinimumWeeks) || 4));
    this.plugin.settings.monthlyReportMinimumWeeks = minimumWeeks;
    const minimumMonthSetting = new obsidian.Setting(analysisSection).setName("月记自动整理最低记录周数").setDesc(
      `当前为 ${minimumWeeks} 周；仅限制自动整理。手动月记有 1 个记录日即可，无需先生成周记`
    );
    minimumMonthSetting.addSlider((slider) => {
      slider.sliderEl.setAttribute("data-mind-trace-focus-key", "monthly-minimum-weeks");
      return slider.setLimits(1, 5, 1).setValue(minimumWeeks).setDynamicTooltip().onChange(async (value) => {
        this.plugin.settings.monthlyReportMinimumWeeks = value;
        minimumMonthSetting.setDesc(`当前为 ${value} 周；仅限制自动整理。手动月记有 1 个记录日即可，无需先生成周记`);
        await this.plugin.saveSettings();
        this.plugin.refreshJournalViews();
      });
    });
    const monthlyGraphEventLimit = Math.min(200, Math.max(50, Math.round((Number(this.plugin.settings.monthlyGraphEventLimit) || 100) / 10) * 10));
    this.plugin.settings.monthlyGraphEventLimit = monthlyGraphEventLimit;
    const monthlyGraphSetting = new obsidian.Setting(analysisSection).setName("月图谱显示事件数").setDesc(
      `当前月记星图显示 ${monthlyGraphEventLimit} 件；折叠事件账保留全部事件`
    );
    monthlyGraphSetting.addSlider((slider) => {
      slider.sliderEl.setAttribute("data-mind-trace-focus-key", "monthly-graph-event-limit");
      return slider.setLimits(50, 200, 10).setValue(monthlyGraphEventLimit).setDynamicTooltip().onChange(async (value) => {
        this.plugin.settings.monthlyGraphEventLimit = value;
        monthlyGraphSetting.setDesc(`当前月记星图显示 ${value} 件；折叠事件账保留全部事件`);
        await this.plugin.saveSettings();
        this.plugin.refreshJournalViews();
        this.plugin.refreshWeeklyEventViews();
      });
    });
    const continuitySection = this.createSection(
      "连续记忆",
      "控制哪些经历可以再次出现。回望偏好只保存标识和日期，不复制日记正文。"
    );
    if (this.plugin.isPrivacyUnlocked() && this.plugin.readingFeedback?.length) {
      const controls = continuitySection.createEl("details", { cls: "mt-reading-restores" });
      controls.createEl("summary", { text: "暂停提起与已解除的关联 · " + this.plugin.readingFeedback.length });
      for (const rule of [...this.plugin.readingFeedback].reverse()) {
        const dates = rule.refs.map(r => r.date.replaceAll("-", ".")).join(" 与 ");
        const apart = rule.action === "apart";
        new obsidian.Setting(controls).setName(dates).setDesc(apart ? "这两件事不再自动关联" : "这件事暂不主动提起")
          .addButton(button => button.setButtonText(apart ? "允许关联" : "恢复提起").onClick(async () => {
            button.setDisabled(true);
            try { await this.plugin.setReadingRule(rule, false); this.display(); }
            catch { button.setDisabled(false); showMindTraceNotice("暂时无法恢复，请稍后再试。"); }
          }));
      }
    }
    const dormantDays = Math.min(90, Math.max(7, Math.round(Number(this.plugin.settings.continuityDormantDays) || 21)));
    this.plugin.settings.continuityDormantDays = dormantDays;
    new obsidian.Setting(continuitySection).setName("未决事项静默期").setDesc(
      `当前为 ${dormantDays} 天；超过静默期没有新进展的未决事项，会在记录时被温和地提起一次`
    ).addSlider((slider) => slider.setLimits(7, 90, 1).setValue(dormantDays).setDynamicTooltip().onChange(async (value) => {
      this.plugin.settings.continuityDormantDays = Math.round(value);
      await this.plugin.saveSettings();
    }));
    const historyCap = Math.min(2000, Math.max(50, Math.round(Number(this.plugin.settings.callbackHistoryCap) || 500)));
    this.plugin.settings.callbackHistoryCap = historyCap;
    new obsidian.Setting(continuitySection).setName("Callback 记录上限").setDesc(
      `当前为 ${historyCap} 条；超过上限后清理最早的记录`
    ).addSlider((slider) => slider.setLimits(50, 2000, 50).setValue(historyCap).setDynamicTooltip().onChange(async (value) => {
      this.plugin.settings.callbackHistoryCap = Math.round(value);
      await this.plugin.saveSettings();
    }));
    const preferences = Array.isArray(this.plugin.preferences) ? this.plugin.preferences : [];
    if (preferences.length === 0) {
      new obsidian.Setting(continuitySection).setName("已记住的偏好").setDesc(
        "还没有记住的偏好。当你确认后，会自动出现在这里，并影响追问与日记整理的方式。"
      );
    } else {
      for (const preference of preferences) {
        new obsidian.Setting(continuitySection).setName("已记住的偏好").setDesc(preference.text).addButton((button) => button.setButtonText("删除").onClick(async () => {
          this.plugin.removePreference(preference.id);
          this.display();
        }));
      }
    }
    const calibrated = Array.isArray(this.plugin.userCalibratedMemory) ? this.plugin.userCalibratedMemory : [];
    if (calibrated.length === 0) {
      new obsidian.Setting(continuitySection).setName("已校准的变化记忆").setDesc(
        "还没有校准过的变化。在照见中确认或修正变化线索后，可以回到这里查看。"
      );
    } else {
      const kindLabels = { judgment: "判断", thought: "想法", intention: "意向", goal: "目标" };
      for (const item of calibrated) {
        const feedbackLabels = { confirmed: "已确认", partial: "部分符合", rejected: "不太像", uncertain: "还说不清" };
        new obsidian.Setting(continuitySection).setName("已校准的变化记忆").setDesc(
          `${kindLabels[item.kind] ?? item.kind} · ${item.beforeDate} → ${item.nowDate} · ${feedbackLabels[item.feedback] ?? item.feedback}${item.experiment.length > 0 ? ` · 小实验：${item.experiment}` : ""}`
        ).addButton((button) => button.setButtonText("删除").onClick(async () => {
          this.plugin.removeCalibration(item.id);
          this.display();
        }));
      }
    }
    const privacySection = this.createSection(
      "隐私与草稿",
      "心迹密码只保护插件界面。日记原文和同步目录里的草稿仍以明文保存。"
    );
    new obsidian.Setting(privacySection).setName("心迹密码").setDesc(
      this.plugin.isPasswordConfigured() ? this.plugin.isPrivacyUnlocked() ? "已设置 · 当前已解锁" : "已设置 · 当前已锁定" : "可选：未设置时可直接进入，首次进入时也可以选择暂不设置"
    ).addButton(
      (button) => button.setButtonText(this.plugin.isPasswordConfigured() ? "管理密码" : "设置密码").onClick(() => {
        new PrivacyPasswordModal(this.app, this.plugin, () => this.display(true)).open();
      })
    ).addButton(
      (button) => button.setButtonText("立即锁定").setDisabled(!this.plugin.isPasswordConfigured() || !this.plugin.isPrivacyGateEnabled() || !this.plugin.isPrivacyUnlocked()).onClick(() => {
        this.plugin.lockPrivacy(true);
      })
    );
    const protectedView = this.plugin.isPasswordConfigured() && this.plugin.isPrivacyGateEnabled();
    const locked = protectedView && !this.plugin.isPrivacyUnlocked();
    const lockDescription = locked ? "请先解锁心迹，再调整时长。" : protectedView
      ? "从本次解锁开始计时。若已超过新时长，心迹会立即锁定。"
      : "设置密码后生效，每次解锁时开始计时。";
    new obsidian.Setting(privacySection).setName("自动锁定时长").setDesc(lockDescription).addDropdown(dropdown => {
      for (const minutes of AUTO_LOCK_MINUTES) dropdown.addOption(String(minutes), autoLockLabel(minutes));
      const saved = () => String(autoLockMinutes(this.plugin.settings.autoLockMinutes));
      dropdown.setDisabled(locked).setValue(saved()).onChange(async value => {
        dropdown.setDisabled(true);
        try {
          await this.plugin.setAutoLockMinutes(autoLockMinutes(value));
        } catch (error) {
          dropdown.setValue(saved());
          showMindTraceNotice("自动锁定时长保存失败，" + errorMessage(error));
        } finally {
          if (dropdown.selectEl.isConnected) dropdown.setDisabled(protectedView && !this.plugin.isPrivacyUnlocked());
        }
      });
    });
    new obsidian.Setting(privacySection).setName("多设备同步").setDesc(this.plugin.isPrivacyUnlocked() ?
      "换设备时可检查更新，比较同一天的不同草稿。" : "解锁心迹后可检查更新和比较草稿。")
      .addButton(button => button.setButtonText("查看同步").setDisabled(!this.plugin.isPrivacyUnlocked())
        .onClick(() => openDeviceSync(this.plugin)));
    const drafts = pendingDrafts(this.plugin);
    if (!drafts.length || !this.plugin.isPrivacyUnlocked()) {
      new obsidian.Setting(privacySection).setName("未完成草稿").setDesc(this.plugin.isPrivacyUnlocked() ? "当前没有未完成草稿" : "解锁心迹后可按日期管理草稿");
    } else {
      for (const draft of drafts) {
        new obsidian.Setting(privacySection)
          .setName(`${draft.entryDate} 的草稿`)
          .setDesc("只清除当天的随手记、评分、问答和校样")
          .addButton(button => button.setButtonText("清除").setWarning().onClick(() => {
            if (!this.plugin.isPrivacyUnlocked()) return;
            openMindTraceOperation(this.app, this.plugin, {
              eyebrow: "心迹设置 · 草稿",
              title: `清除 ${draft.entryDate} 的草稿？`,
              description: "当天的随手记、评分、问答和校样都会被清除，此操作无法撤销。",
              confirmLabel: "清除草稿",
              warning: true,
              stages: ["清除未完成内容"],
              run: async (update) => {
                update({ stage: 1, total: 1, title: "清除未完成内容", detail: "正在更新本地草稿状态。" });
                await this.plugin.discardDraft(draft);
              },
              onSuccess: () => this.display(true),
              successTitle: "草稿已清除",
              successDetail: `${draft.entryDate} 的草稿已清除，其他日期的草稿仍保留。`,
              successLabel: "返回设置",
              backgroundSuccess: "心迹草稿已清除"
            });
          }));
      }
    }
    this.mountSectionIndex(preserveContext);
    if (context !== null) {
      restoreMindTraceContext(containerEl, context);
    }
  }
  private preferenceToggle(section: HTMLElement, key: "journalRuledLines" | "journalFirstLineIndent" | "aiTasksInBackground", name: string, description: string) {
    const saved = () => this.plugin.settings[key] ?? DEFAULT_SETTINGS[key];
    new obsidian.Setting(section).setName(name).setDesc(description).addToggle(toggle => {
      toggle.setValue(saved()).onChange(async value => {
        toggle.setDisabled(true);
        try {
          await this.plugin.setDisplayPreference(key, value);
        } catch (error) {
          toggle.setValue(saved());
          showMindTraceNotice(name + "保存失败，" + errorMessage(error));
        } finally {
          toggle.setDisabled(false);
        }
      });
    });
  }
  renderDialogueSettings() {
    const section = this.createSection(
      "对话结构",
      "安排心迹先问什么、最多再追问多少。核心问题和数量上限用于下一篇新日记；按需追问帮助说清经历，也给想展开的感受留下空间。"
    );
    const coreQuestions = configuredCoreQuestions(this.plugin.settings);
    const adaptiveQuestionLimit = configuredAdaptiveQuestionLimit(
      this.plugin.settings
    );
    new obsidian.Setting(section).setName("个性化问题最大数量").setDesc("这是追问上限，不要求问满；有值得澄清或想展开的话题就继续，没有就提前结束。0 表示不追问，最多可设 5 个").addText(
      (text) => {
        text.inputEl.type = "number";
        text.inputEl.min = "0";
        text.inputEl.max = "5";
        text.inputEl.step = "1";
        text.inputEl.addClass("mind-trace-number-input");
        text.setValue(String(adaptiveQuestionLimit)).onChange(async (raw) => {
          if (raw.trim().length === 0 || !Number.isFinite(Number(raw))) {
            return;
          }
          const value = Math.max(0, Math.min(5, Math.round(Number(raw))));
          if (raw !== String(value)) {
            text.setValue(String(value));
          }
          this.plugin.settings.adaptiveQuestionLimit = value;
          await this.plugin.saveSettings();
        });
        text.inputEl.addEventListener("blur", () => {
          text.setValue(String(configuredAdaptiveQuestionLimit(this.plugin.settings)));
        });
      }
    );
    const editor = section.createDiv({
      cls: "mind-trace-question-config"
    });
    const toolbar = editor.createDiv({
      cls: "mind-trace-question-config-toolbar"
    });
    const toolbarCopy = toolbar.createDiv();
    toolbarCopy.createDiv({
      cls: "mind-trace-question-config-title",
      text: "核心问题"
    });
    toolbarCopy.createEl("p", {
      text: `${coreQuestions.length} 个问题 \xB7 按顺序出现，可设置 1–8 个`
    });
    const addButton = toolbar.createEl("button", {
      cls: "mind-trace-question-config-add",
      attr: {
        type: "button",
        "aria-label": "添加核心问题"
      }
    });
    (0, obsidian.setIcon)(addButton, "plus");
    addButton.createSpan({ text: "添加" });
    addButton.disabled = coreQuestions.length >= 8;
    addButton.addEventListener("click", () => {
      const questions = configuredCoreQuestions(this.plugin.settings);
      if (questions.length >= 8) {
        return;
      }
      this.plugin.settings.coreQuestionSkippable = [...configuredCoreQuestionSkippable(this.plugin.settings), false];
      this.plugin.settings.coreQuestions = [
        ...questions,
        "今天还有什么值得记下？"
      ];
      void this.plugin.saveSettings().then(() => {
        this.display(true);
      });
    });
    const list = editor.createDiv({
      cls: "mind-trace-question-config-list"
    });
    for (const [index, question] of coreQuestions.entries()) {
      const row = list.createDiv({
        cls: "mind-trace-question-config-row"
      });
      row.createDiv({
        cls: "mind-trace-question-config-index",
        text: String(index + 1).padStart(2, "0"),
        attr: { "aria-hidden": "true" }
      });
      const input = row.createEl("textarea", {
        cls: "mind-trace-question-config-input",
        text: question,
        attr: {
          rows: "2",
          "aria-label": `核心问题 ${index + 1}`
        }
      });
      input.addEventListener("change", () => {
        const questions = configuredCoreQuestions(this.plugin.settings);
        const value = input.value.trim();
        if (value.length === 0) {
          input.value = questions[index] ?? question;
          showMindTraceFieldError(input, "核心问题不能为空");
          return;
        }
        if (index >= questions.length) {
          input.value = questions[index] ?? question;
          return;
        }
        questions[index] = value;
        this.plugin.settings.coreQuestions = questions;
        void this.plugin.saveSettings();
      });
      const skipSetting = new obsidian.Setting(row).setName("允许跳过").addToggle((toggle) => {
        toggle.setValue(configuredCoreQuestionSkippable(this.plugin.settings)[index]).onChange(async (value) => {
          const flags = configuredCoreQuestionSkippable(this.plugin.settings);
          flags[index] = value;
          this.plugin.settings.coreQuestionSkippable = flags;
          await this.plugin.saveSettings();
        });
      });
      skipSetting.settingEl.addClass("mind-trace-question-skip-setting");
      const actions = row.createDiv({
        cls: "mind-trace-question-config-actions"
      });
      this.createQuestionAction(
        actions,
        "arrow-up",
        `上移问题 ${index + 1}`,
        index === 0,
        () => {
          const questions = configuredCoreQuestions(this.plugin.settings);
          if (index <= 0 || index >= questions.length) {
            return;
          }
          const flags = configuredCoreQuestionSkippable(this.plugin.settings);
          const [flag] = flags.splice(index, 1);
          flags.splice(index - 1, 0, flag);
          this.plugin.settings.coreQuestionSkippable = flags;
          const [currentQuestion] = questions.splice(index, 1);
          questions.splice(index - 1, 0, currentQuestion);
          this.plugin.settings.coreQuestions = questions;
          void this.plugin.saveSettings().then(() => {
            this.display(true);
          });
        }
      );
      this.createQuestionAction(
        actions,
        "arrow-down",
        `下移问题 ${index + 1}`,
        index === coreQuestions.length - 1,
        () => {
          const questions = configuredCoreQuestions(this.plugin.settings);
          if (index < 0 || index >= questions.length - 1) {
            return;
          }
          const flags = configuredCoreQuestionSkippable(this.plugin.settings);
          const [flag] = flags.splice(index, 1);
          flags.splice(index + 1, 0, flag);
          this.plugin.settings.coreQuestionSkippable = flags;
          const [currentQuestion] = questions.splice(index, 1);
          questions.splice(index + 1, 0, currentQuestion);
          this.plugin.settings.coreQuestions = questions;
          void this.plugin.saveSettings().then(() => {
            this.display(true);
          });
        }
      );
      this.createQuestionAction(
        actions,
        "trash-2",
        `删除问题 ${index + 1}`,
        coreQuestions.length === 1,
        () => {
          const latestQuestions = configuredCoreQuestions(this.plugin.settings);
          const latestQuestion = latestQuestions[index] ?? question;
          return openMindTraceOperation(this.app, this.plugin, {
            eyebrow: "心迹设置 · 核心问题",
            title: `删除第 ${index + 1} 个核心问题？`,
            description: `“${latestQuestion}”将从下一篇新日记的问题列表中移除。`,
            confirmLabel: "删除问题",
            warning: true,
            stages: ["更新问题列表"],
            run: async (update) => {
              update({ stage: 1, total: 1, title: "更新问题列表", detail: "正在保存新的问题顺序。" });
              const questions = configuredCoreQuestions(this.plugin.settings);
              if (questions.length <= 1 || index < 0 || index >= questions.length) {
                return;
              }
              this.plugin.settings.coreQuestionSkippable = configuredCoreQuestionSkippable(this.plugin.settings).filter((_, questionIndex) => questionIndex !== index);
              this.plugin.settings.coreQuestions = questions.filter((_, questionIndex) => questionIndex !== index);
              await this.plugin.saveSettings();
            },
            onSuccess: () => this.display(true),
            successTitle: "核心问题已删除",
            successDetail: "新的问题列表会从下一篇日记开始使用。",
            successLabel: "返回设置"
          });
        }
      );
    }
    new obsidian.Setting(section).setName("恢复推荐问题").setDesc("恢复心迹默认的三道问题，不影响进行中的草稿").addButton(
      (button) => button.setButtonText("恢复默认").onClick(() => {
        openMindTraceOperation(this.app, this.plugin, {
          eyebrow: "心迹设置 · 核心问题",
          title: "恢复推荐问题？",
          description: "当前自定义问题和排序会被推荐的三道问题替换，不影响进行中的草稿。",
          confirmLabel: "恢复推荐问题",
          warning: true,
          stages: ["恢复问题列表"],
          run: async (update) => {
            update({ stage: 1, total: 1, title: "恢复问题列表", detail: "正在保存推荐问题。" });
            this.plugin.settings.coreQuestions = [...CORE_QUESTIONS];
            this.plugin.settings.coreQuestionSkippable = [false, true, true];
            await this.plugin.saveSettings();
          },
          onSuccess: () => this.display(true),
          successTitle: "推荐问题已恢复",
          successDetail: "新的问题列表会从下一篇日记开始使用。",
          successLabel: "返回设置"
        });
      })
    );
  }
  renderPathSettings(section) {
    let committed = validatePathSettings(this.plugin.settings);
    const rows = [
      { key: "rootFolder", name: "心迹根目录", label: "心迹根目录", placeholder: DEFAULT_PATH_SETTINGS.rootFolder },
      { key: "journalFolder", name: "日记子目录", label: "日记目录", placeholder: DEFAULT_PATH_SETTINGS.journalFolder },
      { key: "reportFolder", name: "报告子目录", label: "报告目录", placeholder: DEFAULT_PATH_SETTINGS.reportFolder },
      { key: "observationFolder", name: "照见子目录", label: "照见目录", placeholder: DEFAULT_PATH_SETTINGS.observationFolder }
    ];
    const controls = new Map();
    const descriptions = new Map();
    let migrationQueue = Promise.resolve();
    const resolvedPath = (configuration, key) => {
      if (key === "rootFolder") return resolveMindTraceRoot(configuration);
      if (key === "journalFolder") return resolveJournalFolder(configuration);
      if (key === "reportFolder") return resolveReportRootFolder(configuration);
      return resolveObservationFolder(configuration);
    };
    const updateDescriptions = () => {
      for (const row of rows) {
        const setting = descriptions.get(row.key);
        if (setting === void 0) continue;
        const actual = resolvedPath(committed, row.key);
        const detail = row.key === "rootFolder"
          ? `Vault 内的相对目录；当前实际路径：${actual}`
          : row.key === "reportFolder"
            ? `相对心迹根目录；周记和月记分别保存在其下的“周报”“月报”目录。当前实际路径：${actual}`
            : `相对心迹根目录；当前实际路径：${actual}`;
        setting.setDesc(row.key === "observationFolder"
          ? `照见沿用原有子目录，默认文件夹名为「镜子」。功能更名不会移动已有记录。当前路径为 ${actual}`
          : detail);
      }
    };
    const commit = (row, rawValue) => {
      migrationQueue = migrationQueue.then(async () => {
        const control = controls.get(row.key);
        const normalized = row.key === "rootFolder"
          ? normalizeVaultFolderValue(rawValue)
          : normalizeChildFolderValue(rawValue, committed.rootFolder);
        if (normalized.length === 0) {
          control?.setValue(committed[row.key]);
          showMindTraceNotice(`${row.label}不能为空`);
          return;
        }
        let next;
        try {
          next = validatePathSettings({ ...committed, [row.key]: normalized });
        } catch (error) {
          control?.setValue(committed[row.key]);
          showMindTraceNotice(errorMessage(error), 8e3);
          return;
        }
        const previousPath = resolvedPath(committed, row.key);
        const nextPath = resolvedPath(next, row.key);
        if (previousPath === nextPath) {
          control?.setValue(next[row.key]);
          return;
        }
        let folderMoved = false;
        try {
          const movedFileCount = await moveFolderContents(this.app, previousPath, nextPath, row.label);
          folderMoved = true;
          Object.assign(this.plugin.settings, next);
          delete this.plugin.settings.weeklyReportFolder;
          delete this.plugin.settings.monthlyReportFolder;
          await this.plugin.saveSettings();
          committed = next;
          control?.setValue(next[row.key]);
          updateDescriptions();
          this.plugin.historyIndex?.clear?.();
          this.plugin.refreshJournalViews();
          this.plugin.refreshWeeklyEventViews();
          showMindTraceNotice(movedFileCount > 0 ? `${row.label}已更新，已迁移 ${movedFileCount} 个文件` : `${row.label}已更新`);
        } catch (error) {
          if (folderMoved) {
            committed = next;
            Object.assign(this.plugin.settings, next);
            control?.setValue(next[row.key]);
            updateDescriptions();
            showMindTraceNotice(`文件已移动，但${row.label}设置保存失败：${errorMessage(error)}`, 8e3);
            return;
          }
          control?.setValue(committed[row.key]);
          showMindTraceNotice(`${row.label}未修改：${errorMessage(error)}`, 8e3);
        }
      });
      void migrationQueue;
    };
    for (const row of rows) {
      const setting = new obsidian.Setting(section).setName(row.name);
      descriptions.set(row.key, setting);
      setting.addText((control) => {
        controls.set(row.key, control);
        control.setPlaceholder(row.placeholder).setValue(committed[row.key]);
        control.inputEl.addEventListener("blur", () => commit(row, control.getValue()));
        control.inputEl.addEventListener("keydown", (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            control.inputEl.blur();
          }
        });
      });
    }
    updateDescriptions();
  }
  createQuestionAction(container, icon, label, disabled, action) {
    const button = container.createEl("button", {
      cls: "clickable-icon",
      attr: {
        type: "button",
        "aria-label": label,
        title: label
      }
    });
    (0, obsidian.setIcon)(button, icon);
    button.disabled = disabled;
    button.addEventListener("click", action);
  }
  private mountSectionIndex(preserveContext: boolean) {
    if (!preserveContext) this.activeSection = this.settingsQuery = "";
    const root = this.containerEl;
    const sections = Array.from(root.querySelectorAll<HTMLElement>(".mind-trace-settings-section"));
    const index = root.createDiv({ cls: "mt-settings-index" });
    root.prepend(index);
    const navigation = index.createEl("nav", { attr: { "aria-label": "心迹设置分组" } });
    const search = index.createEl("input", {
      attr: { type: "search", placeholder: "查找设置", "aria-label": "按分组或设置名称查找", "data-mind-trace-focus-key": "settings-filter" }
    });
    search.value = this.settingsQuery;
    const empty = root.createEl("p", { cls: "mt-settings-empty", attr: { role: "status" } });
    const buttons = new Map<string, HTMLButtonElement>();
    const apply = () => {
      const query = this.settingsQuery.trim().toLocaleLowerCase();
      for (const [key, button] of buttons) button.setAttribute("aria-pressed", String(key === this.activeSection));
      let visible = 0;
      for (const section of sections) {
        // Search labels only. Never read credential fields or user-entered values.
        const title = section.dataset.mtSection;
        let matches = !query || title.toLocaleLowerCase().includes(query);
        for (const label of Array.from(section.querySelectorAll(".setting-item-name"))) {
          const hit = !!query && label.textContent.toLocaleLowerCase().includes(query);
          label.classList.toggle("mt-settings-hit", hit);
          if (hit) matches = true;
        }
        section.hidden = !matches || !!this.activeSection && title !== this.activeSection;
        if (!section.hidden) visible++;
      }
      empty.setText(visible ? "" : "没有匹配的设置。试试分组名称，或换个关键词。");
    };
    const labels: Record<string, string> = {
      "模型与连接": "连接", "对话结构": "对话", "文件与目录": "文件", "日记与回顾": "日记",
      "回顾与分析": "回顾", "连续记忆": "记忆", "隐私与草稿": "隐私"
    };
    for (const key of ["", ...sections.map(section => section.dataset.mtSection)]) {
      const button = navigation.createEl("button", {
        text: labels[key] ?? (key || "全部"), attr: { type: "button", title: key || "全部设置" }
      });
      buttons.set(key, button);
      button.addEventListener("click", () => {
        this.activeSection = key;
        this.settingsQuery = search.value = "";
        apply();
      });
    }
    search.addEventListener("input", () => {
      this.activeSection = "";
      this.settingsQuery = search.value;
      apply();
    });
    apply();
  }
  createSection(title, description) {
    const section = this.containerEl.createEl("section", {
      cls: "mind-trace-settings-section", attr: { "data-mt-section": title }
    });
    new obsidian.Setting(section).setName(title).setDesc(description).setClass("mind-trace-settings-section-heading").setHeading();
    return section;
  }
  renderProviderCard(container) {
    container.empty();
    container.addClass("mind-trace-provider-card");
    const kind = this.plugin.settings.activeProvider;
    const configuration = this.plugin.settings.providers[kind];
    new obsidian.Setting(container).setName("模型服务").setDesc("选择追问、整理日记、生成周月记和照见分析时使用的服务").addDropdown((dropdown) => {
      dropdown.selectEl.setAttribute("data-mind-trace-focus-key", "active-provider");
      for (const [value, label] of Object.entries(PROVIDER_LABELS)) {
        dropdown.addOption(value, label);
      }
      dropdown.setValue(kind).onChange(async (value) => {
        this.plugin.settings.activeProvider = value;
        await this.plugin.saveProviderSettings();
        this.renderProviderCard(container);
      });
    });
    const modelPresets = PROVIDER_MODEL_PRESETS[kind];
    const modelSetting = modelPresets !== void 0 || kind !== "openai-compatible" ? new obsidian.Setting(container).setName("模型与思考").setClass("mind-trace-model-setting") : null;
    if (modelPresets !== void 0) {
      const presetValues = new Set(modelPresets.map((preset) => preset.value));
      const customModel = !presetValues.has(configuration.model);
      modelSetting?.addDropdown((dropdown) => {
        dropdown.selectEl.setAttribute("data-mind-trace-focus-key", "provider-model");
        for (const preset of modelPresets) {
          dropdown.addOption(preset.value, preset.label);
        }
        dropdown.addOption(CUSTOM_MODEL_OPTION, "自定义…");
        dropdown.setValue(customModel ? CUSTOM_MODEL_OPTION : configuration.model).onChange(async (value) => {
          configuration.model = value === CUSTOM_MODEL_OPTION ? "" : value;
          await this.plugin.saveProviderSettings();
          this.renderProviderCard(container);
        });
      });
    }
    if (modelSetting !== null && kind !== "openai-compatible") {
      modelSetting.addDropdown((dropdown) => {
        dropdown.selectEl.setAttribute("data-mind-trace-focus-key", "provider-thinking");
        for (const [value, label] of Object.entries(THINKING_LABELS)) {
          dropdown.addOption(value, label);
        }
        dropdown.setValue(configuration.thinkingMode ?? "auto").onChange(async (value) => {
          configuration.thinkingMode = value;
          await this.plugin.saveProviderSettings();
        });
      });
    }
    const modelNameSetting = new obsidian.Setting(container).setName("具体模型名称").setClass("mind-trace-model-name-setting");
    if (kind === "openai-compatible") {
      modelNameSetting.setDesc("填写服务商支持的模型 ID。");
    }
    modelNameSetting.addText((text) => text.setPlaceholder("输入模型 ID").setValue(configuration.model).onChange(async (value) => {
      configuration.model = value.trim();
      await this.plugin.saveProviderSettings();
    }));
    const credentialSetting = new obsidian.Setting(container).setName("API key").setDesc(this.plugin.activeCredentialStatus());
    const refreshCredentialStatus = () => {
      credentialSetting.setDesc(this.plugin.activeCredentialStatus());
    };
    if (kind === "openai-compatible") {
      credentialSetting.addDropdown((dropdown) => {
        dropdown.selectEl.setAttribute("data-mind-trace-focus-key", "credential-source");
        dropdown.addOption("secret-storage", "Obsidian secret storage").addOption("none", "无需鉴权");
        dropdown.setValue(configuration.credentialSource).onChange(async (value) => {
          configuration.credentialSource = value;
          await this.plugin.saveProviderSettings();
          this.renderProviderCard(container);
        });
      });
    }
    if (kind !== "openai-compatible" || configuration.credentialSource === "secret-storage") {
      credentialSetting.addComponent((componentContainer) => new obsidian.SecretComponent(this.app, componentContainer).setValue(configuration.secretId).onChange(async (value) => {
        configuration.secretId = value;
        await this.plugin.saveProviderSettings();
        refreshCredentialStatus();
      }));
    }
    if (isBaseUrlProvider(kind)) {
      new obsidian.Setting(container).setName("Base URL").setDesc("插件会在该地址后追加当前服务对应的请求路径").addText(
        (text) => text.setPlaceholder(DEFAULT_SETTINGS.providers[kind].baseUrl).setValue(configuration.baseUrl).onChange(async (value) => {
          configuration.baseUrl = value.trim();
          await this.plugin.saveProviderSettings();
        })
      );
    }
    const testSetting = new obsidian.Setting(container).setName("测试连接").setDesc("发送一个最小请求，验证当前模型、地址和密钥");
    testSetting.addButton((button) => button.setButtonText("测试").setDisabled(this.connectionTestBusy).onClick(() => {
      void this.runConnectionTest(container, button);
    }));
  }
  async runConnectionTest(container, button) {
    if (this.connectionTestBusy) {
      return;
    }
    this.connectionTestBusy = true;
    button.setDisabled(true);
    container.querySelectorAll(".mind-trace-connection-task-status").forEach((element) => element.remove());
    const connectionStatus = container.createDiv({
      cls: "mind-trace-llm-inline-status mind-trace-connection-task-status",
      attr: { role: "status", "aria-live": "polite", "aria-atomic": "true" }
    });
    let stopConnectionStatus: () => void;
    openMindTraceOperation(this.app, this.plugin, {
      eyebrow: "心迹设置 · 模型连接",
      title: "测试当前模型连接",
      errorTitle: "模型连接失败",
      description: "发送一个最小请求，验证模型名称、服务地址和鉴权信息。",
      confirm: false,
      stages: ["准备连接信息", "等待模型响应"],
      run: async (update, { signal }) => {
        // Retrying from the result dialog uses the same settings row.
        this.connectionTestBusy = true;
        button.setDisabled(true);
        connectionStatus.empty();
        connectionStatus.removeClass("is-error", "is-success");
        stopConnectionStatus = attachLlmActivityStatus(connectionStatus, this.plugin, "正在准备连接测试…");
        update({ stage: 1, total: 2, title: "准备连接信息", detail: "正在检查当前模型与鉴权配置。" });
        const provider = this.plugin.createProvider(signal);
        update({ stage: 2, total: 2, title: "等待模型响应", detail: "已发送最小测试请求。" });
        return await provider.generate([
          { role: "user", content: "只回复：连接成功" }
        ], "test");
      },
      onSuccess: (response) => {
        stopConnectionStatus?.();
        connectionStatus.empty();
        connectionStatus.addClass("is-success");
        connectionStatus.createSpan({ cls: "mind-trace-llm-status-primary", text: "模型连接正常" });
        connectionStatus.createSpan({ cls: "mind-trace-llm-status-detail", text: response.trim().length > 0 ? response.trim().slice(0, 120) : "最小测试请求已成功完成。" });
        this.connectionTestBusy = false;
        button.setDisabled(false);
      },
      onError: (error) => {
        stopConnectionStatus?.();
        connectionStatus.empty();
        connectionStatus.addClass("is-error");
        connectionStatus.createSpan({ cls: "mind-trace-llm-status-primary", text: "模型连接失败" });
        const fallback = "请检查服务地址、模型名称和鉴权信息。";
        const message = problemSummary(error, fallback);
        connectionStatus.createSpan({ cls: "mind-trace-llm-status-detail", text: message });
        if (message === fallback) problemDetails(connectionStatus, error);
        this.connectionTestBusy = false;
        button.setDisabled(false);
      },
      onCancel: () => {
        stopConnectionStatus?.();
        connectionStatus.empty();
        connectionStatus.createSpan({ cls: "mind-trace-llm-status-primary", text: "连接测试已取消" });
        connectionStatus.createSpan({ cls: "mind-trace-llm-status-detail", text: "已停止等待模型响应。" });
        this.connectionTestBusy = false;
        button.setDisabled(false);
      },
      successTitle: "模型连接正常",
      successDetail: (response) => response.trim().length > 0 ? `模型响应：${response.trim().slice(0, 120)}` : "请求成功完成。",
      successLabel: "返回设置",
      backgroundSuccess: "模型连接测试成功"
    });
  }
};
