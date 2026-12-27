import { normalizePath } from "obsidian";

export {
  DEFAULT_PATH_SETTINGS,
  MIND_TRACE_PATH_SCHEMA_VERSION,
  isCurrentPathSettings,
  normalizeChildFolderValue,
  normalizePathSettings,
  normalizeVaultFolderValue,
  resolveJournalFolder,
  resolveMindTraceRoot,
  resolveObservationFolder,
  resolveReportRootFolder,
  resolveReportFolder,
  validatePathSettings
};

var MIND_TRACE_PATH_SCHEMA_VERSION = 2;
var DEFAULT_PATH_SETTINGS = {
  pathSchemaVersion: MIND_TRACE_PATH_SCHEMA_VERSION,
  rootFolder: "Mind Trace",
  journalFolder: "日记",
  reportFolder: "报告",
  observationFolder: "镜子"
};

function normalizeVaultFolderValue(value) {
  const raw = typeof value === "string" ? value.trim().replace(/\\/g, "/") : "";
  if (raw.length === 0 || raw === "/" || raw === ".") {
    return "";
  }
  if (raw.split("/").some((part) => part === "..")) {
    return "";
  }
  const normalized = normalizePath(raw).replace(/^\/+/, "").replace(/\/+$/, "");
  if (normalized.length === 0 || normalized === "." || normalized.split("/").some((part) => part === ".." || part.length === 0)) {
    return "";
  }
  return normalized;
}

function normalizeChildFolderValue(value, rootFolder = "") {
  const normalized = normalizeVaultFolderValue(value);
  const root = normalizeVaultFolderValue(rootFolder);
  if (normalized.length === 0) {
    return "";
  }
  if (root.length > 0 && normalized.startsWith(`${root}/`)) {
    return normalizeVaultFolderValue(normalized.slice(root.length + 1));
  }
  return normalized;
}

function isCurrentPathSettings(value) {
  return Number(value?.pathSchemaVersion) === MIND_TRACE_PATH_SCHEMA_VERSION;
}

function normalizePathSettings(value) {
  const rootFolder = normalizeVaultFolderValue(value?.rootFolder) || DEFAULT_PATH_SETTINGS.rootFolder;
  return {
    pathSchemaVersion: MIND_TRACE_PATH_SCHEMA_VERSION,
    rootFolder,
    journalFolder: normalizeChildFolderValue(value?.journalFolder, rootFolder) || DEFAULT_PATH_SETTINGS.journalFolder,
    reportFolder: normalizeChildFolderValue(value?.reportFolder, rootFolder) || DEFAULT_PATH_SETTINGS.reportFolder,
    observationFolder: normalizeChildFolderValue(value?.observationFolder, rootFolder) || DEFAULT_PATH_SETTINGS.observationFolder
  };
}

function resolveMindTraceRoot(settings) {

  const root = normalizeVaultFolderValue(settings?.rootFolder);
  if (root.length === 0) throw new Error("心迹根目录不能为空");
  return root;
}

function resolveChildFolder(settings, key, label) {
  const root = resolveMindTraceRoot(settings);
  const child = normalizeChildFolderValue(settings?.[key], root);
  if (child.length === 0) throw new Error(`${label}子目录不能为空`);
  return normalizePath(`${root}/${child}`);
}

function resolveJournalFolder(settings) {

  return resolveChildFolder(settings, "journalFolder", "日记");
}

function resolveReportRootFolder(settings) {

  return resolveChildFolder(settings, "reportFolder", "报告");
}

function resolveObservationFolder(settings) {

  return resolveChildFolder(settings, "observationFolder", "照见");
}

function resolveReportFolder(settings, type = "weekly") {
  const reportType = type === "monthly" ? "monthly" : "weekly";

  return normalizePath(`${resolveReportRootFolder(settings)}/${reportType === "monthly" ? "月报" : "周报"}`);
}

function validatePathSettings(value) {
  const normalized = normalizePathSettings(value);
  const entries = [
    ["日记", normalized.journalFolder],
    ["报告", normalized.reportFolder],
    ["照见", normalized.observationFolder]
  ];
  for (const [label, folder] of entries) {
    if (folder.length === 0) throw new Error(`${label}子目录不能为空`);
  }
  for (let leftIndex = 0; leftIndex < entries.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < entries.length; rightIndex += 1) {
      const [leftLabel, leftFolder] = entries[leftIndex];
      const [rightLabel, rightFolder] = entries[rightIndex];
      if (leftFolder === rightFolder || leftFolder.startsWith(`${rightFolder}/`) || rightFolder.startsWith(`${leftFolder}/`)) {
        throw new Error(`${leftLabel}与${rightLabel}子目录不能相同或互相包含`);
      }
    }
  }
  return normalized;
}
