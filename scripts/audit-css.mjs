import fs from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  atRuleContext,
  collectSourcePluginTokens,
  declarationSignature,
  normalizeSelector,
  parseCss,
  pluginClassPrefix,
  selectorBranches,
  selectorClasses,
  walkFiles,
} from "./css-contract.mjs";
import { buildStyles, generatedBanner, styleOutput } from "./style-build.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceDirectory = path.join(root, "src");
const styleDirectory = path.join(sourceDirectory, "styles");
const errors = [];
const selectorOwners = new Map();
const declaredPluginClasses = new Map();
const declaredPluginVariables = new Map();
const usedPluginVariables = new Set();
const variableDependencies = new Map();
const usedPluginTokens = collectSourcePluginTokens(sourceDirectory);
const sourcePluginVariables = new Set();

for (const file of walkFiles(sourceDirectory, ".ts")) {
  const source = fs.readFileSync(file, "utf8");
  for (const match of source.matchAll(/--mind-trace-[\w-]+/g)) sourcePluginVariables.add(match[0]);
}

// These component roots intentionally rely on .mind-trace-view as both a
// namespace and a specificity boundary against Obsidian/community-theme rules.
// A style cleanup may compact selectors with :is(), but must not silently drop
// the root scope for these surfaces.
const cascadeBoundaries = [
  ".mind-trace-journal-surface",
  ".mind-trace-journal-shell.is-question",
  ".mind-trace-home-secondary",
  ".mind-trace-reports-page",
];

function report(message, file, node) {
  const relative = path.relative(root, file);
  const line = node?.source?.start?.line;
  errors.push(`${relative}${line ? `:${line}` : ""} ${message}`);
}

function mergeableRuleSignature(node) {
  if (node.type !== "rule" || node.nodes.length === 0 || node.nodes.some((child) => child.type !== "decl")) return "";
  return declarationSignature(node);
}

function auditAdjacentStructure(container, file) {
  let previous;
  for (const node of container.nodes ?? []) {
    if (previous?.type === "rule" && node.type === "rule") {
      const previousSignature = mergeableRuleSignature(previous);
      const currentSignature = mergeableRuleSignature(node);
      if (previousSignature && previousSignature === currentSignature) {
        report(`duplicates the adjacent declaration body owned by ${previous.selector}`, file, node);
      }
    }

    if (
      previous?.type === "atrule" &&
      node.type === "atrule" &&
      previous.name === node.name &&
      previous.params === node.params &&
      previous.nodes &&
      node.nodes
    ) {
      report(`repeats the adjacent @${node.name} ${node.params} block`, file, node);
    }

    if (node.type === "atrule") auditAdjacentStructure(node, file);
    previous = node;
  }
}

for (const file of walkFiles(styleDirectory, ".css").filter((candidate) => !candidate.endsWith("index.css"))) {
  const css = fs.readFileSync(file, "utf8");
  const ast = parseCss(css, file);
  auditAdjacentStructure(ast, file);

  ast.walkDecls((declaration) => {
    if (declaration.prop.startsWith("--mind-trace-")) {
      const owners = declaredPluginVariables.get(declaration.prop) ?? [];
      owners.push({ file, declaration });
      declaredPluginVariables.set(declaration.prop, owners);
      const dependencies = variableDependencies.get(declaration.prop) ?? new Set();
      for (const match of declaration.value.matchAll(/var\(\s*(--mind-trace-[\w-]+)/g)) dependencies.add(match[1]);
      variableDependencies.set(declaration.prop, dependencies);
    }

    for (const match of declaration.value.matchAll(/var\(\s*(--mind-trace-[\w-]+)/g)) {
      usedPluginVariables.add(match[1]);
    }
  });

  ast.walkRules((rule) => {
    const declarations = new Set();
    const journalHighlight = /\.mt-event-(?:lit|traced|located)\b/.test(rule.selector);
    for (const declaration of rule.nodes.filter(node => node.type === "decl")) {
      // Even box-decoration-break can reflow Chinese text with text-wrap: pretty.
      if (journalHighlight && !/^(?:background(?:-color)?|box-shadow|color|text-decoration(?:-color)?)$/.test(declaration.prop)) {
        report(`journal hover must only change paint, found ${declaration.prop}`, file, declaration);
      }
      const signature = JSON.stringify([declaration.prop, declaration.value, Boolean(declaration.important)]);
      if (declarations.has(signature)) report(`repeats identical declaration ${declaration.prop}`, file, declaration);
      declarations.add(signature);
    }
    let normalized;
    try {
      normalized = normalizeSelector(rule.selector);
    } catch (error) {
      report(`has an invalid selector: ${error instanceof Error ? error.message : String(error)}`, file, rule);
      return;
    }

    for (const boundary of cascadeBoundaries) {
      if (normalized.includes(boundary) && !normalized.includes(".mind-trace-view")) {
        report(`drops the .mind-trace-view cascade boundary for ${boundary}`, file, rule);
      }
    }

    for (const branch of selectorBranches(rule.selector)) {
      const normalizedBranch = normalizeSelector(branch);
      if (/\.mind-trace-view\s+\.mind-trace-saved-file-view(?:$|[\s>+~.:#[])/.test(normalizedBranch)) {
        report("nests .mind-trace-saved-file-view below its own .mind-trace-view root", file, rule);
        break;
      }
    }

    const ownerKey = `${atRuleContext(rule)}\n${normalized}`;
    const previous = selectorOwners.get(ownerKey);
    if (previous) {
      report(`repeats selector from ${path.relative(root, previous.file)}:${previous.line}: ${normalized}`, file, rule);
    } else {
      selectorOwners.set(ownerKey, { file, line: rule.source?.start?.line ?? 1 });
    }

    for (const className of selectorClasses(rule.selector)) {
      if (!className.startsWith(pluginClassPrefix)) continue;
      const owners = declaredPluginClasses.get(className) ?? [];
      owners.push({ file, rule });
      declaredPluginClasses.set(className, owners);
    }

    if (normalized === "body" && rule.nodes.some((node) => node.type === "decl" && node.prop.startsWith("--mind-trace-"))) {
      report("defines plugin variables globally on body", file, rule);
    }

    if (!file.endsWith("compatibility.css")) {
      for (const declaration of rule.nodes.filter((node) => node.type === "decl" && node.important)) {
        report(`uses !important outside compatibility.css (${declaration.prop})`, file, declaration);
      }
    }
  });
}

for (const [className, owners] of declaredPluginClasses) {
  if (usedPluginTokens.has(className)) continue;
  for (const { file, rule } of owners) report(`uses unreferenced plugin class .${className}`, file, rule);
}

for (const [variableName, owners] of declaredPluginVariables) {
  if (usedPluginVariables.has(variableName) || sourcePluginVariables.has(variableName)) continue;
  for (const { file, declaration } of owners) {
    report(`defines unused plugin variable ${variableName}`, file, declaration);
  }
}

// Include all scopes conservatively: a dependency cycle deserves review even
// when selectors currently keep its declarations apart.
let longestVariableChain = [];
function inspectVariable(name, chain = []) {
  if (chain.includes(name)) {
    errors.push(`Cyclic plugin variable dependency: ${[...chain, name].join(" -> ")}`);
    return;
  }
  const next = [...chain, name];
  if (next.length > longestVariableChain.length) longestVariableChain = next;
  for (const dependency of variableDependencies.get(name) ?? []) inspectVariable(dependency, next);
}
for (const name of variableDependencies.keys()) inspectVariable(name);

if (!fs.existsSync(styleOutput)) {
  errors.push("styles.css is missing; run npm run build:styles");
} else {
  const result = await buildStyles({ write: false });
  const generated = result.outputFiles?.[0]?.text ?? "";
  const checkedIn = fs.readFileSync(styleOutput, "utf8");
  if (generated !== checkedIn) errors.push(`styles.css is stale; regenerate it from src/styles/index.css (${generatedBanner})`);
}

if (errors.length > 0) {
  console.error(`CSS audit failed with ${errors.length} error(s):`);
  for (const error of errors) console.error(`- ${error}`);
  process.exitCode = 1;
} else {
  process.stdout.write(`CSS audit passed: ${selectorOwners.size} selectors, ${declaredPluginClasses.size} plugin classes; maximum variable chain ${longestVariableChain.length}.\n`);
}
