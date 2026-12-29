import fs from "node:fs";
import path from "node:path";
import postcss from "postcss";
import selectorParser from "postcss-selector-parser";

const pluginClassPrefix = "mind-trace-";
export const pluginClassPattern = /^(?:mind-trace|mt)-/;

const metrics = ["mood", "energy", "stress"];
const metricFamilies = [
  "band",
  "checkin",
  "home-score",
  "print-rating",
  "rating-comparison",
  "series",
  "trend-legend-band",
  "trend-mini",
];

const dynamicPluginClasses = new Set([
  ...metrics.flatMap((metric) => metricFamilies.map((family) => `${pluginClassPrefix}${family}-${metric}`)),
  ...[1, 2, 3, 4, 5].map((level) => `${pluginClassPrefix}cal-day-${level}`),
  ...[0, 1, 2, 3, 4].map((level) => `${pluginClassPrefix}heat-${level}`),
]);

export function walkFiles(directory, extension) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return walkFiles(entryPath, extension);
    return entry.isFile() && entry.name.endsWith(extension) ? [entryPath] : [];
  });
}

export function collectSourcePluginTokens(sourceDirectory) {
  const tokens = new Set(dynamicPluginClasses);
  for (const file of walkFiles(sourceDirectory, ".ts")) {
    const source = fs.readFileSync(file, "utf8");
    // A query for a class or a CSS variable alone does not create a styled element.
    for (const match of source.matchAll(/(?<![.\w-])(?:mind-trace|mt)-[\w-]+/g)) tokens.add(match[0]);
  }
  return tokens;
}

export function normalizeSelector(selector) {
  return selectorParser().processSync(selector, { lossless: false });
}

export function selectorClasses(selector) {
  const classes = new Set();
  selectorParser((selectors) => {
    selectors.walkClasses((classNode) => classes.add(classNode.value));
  }).processSync(selector);
  return classes;
}

export function selectorBranches(selector) {
  const branches = [];
  selectorParser((selectors) => {
    for (const branch of selectors.nodes) branches.push(branch.toString().trim());
  }).processSync(selector);
  return branches;
}

export function atRuleContext(node) {
  const context = [];
  for (let parent = node.parent; parent?.type === "atrule"; parent = parent.parent) {
    context.unshift(`@${parent.name} ${parent.params}`.trim());
  }
  return context.join(" > ");
}

export function declarationSignature(rule) {
  return rule.nodes
    .filter((node) => node.type === "decl")
    .map((declaration) => `${declaration.prop}:${declaration.value}${declaration.important ? "!important" : ""}`)
    .join(";");
}

export function parseCss(css, from) {
  return postcss.parse(css, { from });
}
