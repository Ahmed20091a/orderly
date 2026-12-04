#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ENTRY_POINTS = {
  "help-widget": "src/components/site/help-widget.tsx",
  "demo-store": "src/lib/demo/store.ts",
};

// Ownership is path-based, never inherited from whichever entry point reached a file.
// api/demo.ts is part of the demo-store implementation: it is the demo adapter
// that consumes demoStore, not part of HelpWidget merely because HelpWidget imports
// the shared API provider barrel.
const MODULE_PREFIXES = {
  "help-widget": [
    "src/components/site/help-widget.tsx",
    "src/components/site/help-widget/",
  ],
  "demo-store": [
    "src/lib/api/demo.ts",
    "src/lib/demo/store.ts",
    "src/lib/demo/store/",
  ],
};

function areaFor(file, root) {
  const relative = path.relative(root, file).split(path.sep).join("/");
  for (const [owner, prefixes] of Object.entries(MODULE_PREFIXES)) {
    if (prefixes.some((prefix) => (
      prefix.endsWith("/")
        ? relative.startsWith(prefix)
        : relative === prefix
    ))) return owner;
  }
  return null;
}

function moduleSpecifiers(sourceFile) {
  const found = [];
  const add = (node, kind) => {
    if (node && ts.isStringLiteralLike(node)) found.push({ specifier: node.text, kind });
  };
  const visit = (node) => {
    if (ts.isImportDeclaration(node)) add(node.moduleSpecifier, "static import");
    else if (ts.isExportDeclaration(node)) add(node.moduleSpecifier, "re-export");
    else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) add(node.arguments[0], "dynamic import");
    else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "require") add(node.arguments[0], "require");
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

export function checkBoundaries(projectRoot = process.cwd()) {
  const root = path.resolve(projectRoot);
  const configPath = path.join(root, "tsconfig.json");
  if (!fs.existsSync(configPath)) throw new Error("Missing tsconfig.json: " + configPath);
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, "\n"));
  const options = ts.parseJsonConfigFileContent(config.config, ts.sys, root).options;
  const issues = [];
  const visited = new Set();
  const ownedFiles = Object.fromEntries(Object.keys(MODULE_PREFIXES).map((owner) => [owner, new Set()]));
  const queue = Object.values(ENTRY_POINTS).map((entry) => path.resolve(root, entry));

  for (const [owner, entryPath] of Object.entries(ENTRY_POINTS)) {
    if (!fs.existsSync(path.resolve(root, entryPath))) {
      throw new Error("Missing " + owner + " entry point: " + path.resolve(root, entryPath));
    }
  }

  while (queue.length) {
    const file = path.resolve(queue.shift());
    if (visited.has(file)) continue;
    visited.add(file);

    const relative = path.relative(root, file);
    if (relative.startsWith("..") || relative.split(path.sep).includes("node_modules")) continue;
    const source = ts.sys.readFile(file);
    if (source === undefined) continue;

    const importerOwner = areaFor(file, root);
    if (importerOwner) ownedFiles[importerOwner].add(relative.split(path.sep).join("/"));

    const scriptKind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, scriptKind);
    for (const item of moduleSpecifiers(ast)) {
      const resolved = ts.resolveModuleName(item.specifier, file, options, ts.sys).resolvedModule;
      if (!resolved) continue;
      const target = path.resolve(resolved.resolvedFileName);
      const targetOwner = areaFor(target, root);

      if (importerOwner && targetOwner && importerOwner !== targetOwner) {
        issues.push({
          owner: importerOwner,
          importer: relative.split(path.sep).join("/"),
          target: path.relative(root, target).split(path.sep).join("/"),
          kind: item.kind,
        });
      }

      const targetRelative = path.relative(root, target);
      if (!targetRelative.startsWith("..") && !targetRelative.split(path.sep).includes("node_modules") && !visited.has(target)) {
        queue.push(target);
      }
    }
  }

  return {
    issues,
    counts: Object.fromEntries(Object.entries(ownedFiles).map(([owner, files]) => [owner, files.size])),
  };
}

function main() {
  const index = process.argv.indexOf("--project-root");
  const root = index >= 0 ? path.resolve(process.argv[index + 1] || ".") : process.cwd();
  const result = checkBoundaries(root);
  if (result.issues.length) {
    console.error("FAIL module boundaries: cross-boundary dependency detected");
    for (const issue of result.issues) console.error("  " + issue.owner + ": " + issue.importer + " --" + issue.kind + "--> " + issue.target);
    process.exitCode = 1;
    return;
  }
  console.log("PASS module boundaries: help-widget " + result.counts["help-widget"] + " files; demo-store " + result.counts["demo-store"] + " files; no cross-boundary dependency");
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  try {
    main();
  } catch (error) {
    console.error("FAIL module boundaries: " + (error instanceof Error ? error.message : String(error)));
    process.exitCode = 1;
  }
}
