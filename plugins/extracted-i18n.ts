import path from "node:path";
import { promises as fs } from "node:fs";
import type { Plugin, ResolvedConfig, ViteDevServer } from "vite";
import * as ts from "typescript";
import { extractPlaceholders, messageToKey } from "../src/i18n/message-key";
import { buildIcuMessage, type IcuForms, type IcuKind } from "../src/i18n/icu";
import {
  type AutoTranslateBatchInput,
  type AutoTranslateSkip,
  type AutoTranslateSkipReason,
  translateLocaleBatch,
} from "./auto-translate";

const PREFIX = "[hablas]";
const META_FILENAME = ".extracted-meta.json";
const DEFAULT_INCLUDE = ["src/**/*.{js,jsx,ts,tsx}"];
const AUTO_TRANSLATE_CHUNK_SIZE = 120;
const AUTO_TRANSLATE_CONCURRENCY = 2;

const VIRTUAL_PUBLIC_ID = "virtual:i18n";
const VIRTUAL_INTERNAL_ID = "\0virtual:i18n";
const LOCALE_UPDATE_EVENT = "vite-i18n:locale-update";

const ADAPTERS = [
  "react",
  "react-signals",
  "preact",
  "vue",
  "svelte",
  "solid",
] as const;

type AdapterName = (typeof ADAPTERS)[number];

export interface AutoTranslateConfig {
  /** Vercel AI Gateway API key used by AI SDK requests. */
  aiGatewayApiKey: string;
  /**
   * AI Gateway model identifier.
   *
   * Example: `openai/gpt-4.1-mini`.
   */
  aiModel: string;
}

type AutoTranslateOption = false | AutoTranslateConfig;

export interface ExtractedI18nOptions {
  /**
   * Directory that stores locale files and metadata sidecar.
   *
   * @default 'locales'
   */
  localesDir?: string;
  /**
   * Source locale code used as extraction source of truth.
   *
   * @default 'en'
   */
  sourceLocale?: string;
  /**
   * Initial runtime locale used by `virtual:i18n`.
   *
   * Falls back to `sourceLocale` when missing or unavailable.
   *
   * @default sourceLocale
   */
  defaultLocale?: string;
  /**
   * Glob patterns used to scan source files for translation calls.
   *
   * @default DEFAULT_INCLUDE
   */
  include?: string[];
  /**
   * Removes keys from locale files when no longer present in extracted source.
   *
   * @default true
   */
  removeUnused?: boolean;
  /**
   * Enables AI auto-translation.
   *
   * - `false`: disabled.
   * - `{ aiGatewayApiKey, aiModel }`: enabled with explicit credentials/model.
   *
   * @default false
   */
  autoTranslate?: AutoTranslateOption;
  /**
   * Comment tag used to extract descriptions from leading comments.
   *
   * Example: `/* i18n: Save button label *\/`
   *
   * @default 'i18n'
   */
  descriptionTag?: string;
  /**
   * Debounce delay for watch-triggered sync runs.
   *
   * @default 120
   */
  debounceMs?: number;
  /**
   * Enables human-friendly sync and AI workflow logs.
   *
   * @default false
   */
  verbose?: boolean;
}

interface RequiredOptions {
  localesDir: string;
  sourceLocale: string;
  defaultLocale: string;
  include: string[];
  removeUnused: boolean;
  autoTranslate: AutoTranslateOption;
  descriptionTag: string;
  debounceMs: number;
  verbose: boolean;
}

interface Reference {
  file: string;
  line: number;
  column: number;
}

interface ExtractedCall {
  callsite: string;
  file: string;
  line: number;
  column: number;
  message: string;
  key: string;
  description?: string;
  placeholders: string[];
}

interface CatalogEntry {
  key: string;
  sourceMessage: string;
  description?: string;
  placeholders: string[];
  references: Reference[];
}

interface UpdatedEvent {
  file: string;
  line: number;
  column: number;
  oldKey: string;
  newKey: string;
}

interface BackfilledLocale {
  locale: string;
  keys: number;
}

interface SyncReport {
  added: CatalogEntry[];
  removed: CatalogEntry[];
  updated: UpdatedEvent[];
  backfilled: BackfilledLocale[];
  localesTouched: number;
  autoTranslateRequested: number;
  autoTranslateApplied: number;
  autoTranslateSkipped: number;
  autoTranslateFailed: number;
  autoTranslateStaleDiscarded: number;
}

interface DynamicWarning {
  callsite: string;
  callee: string;
}

interface IncludeMatcher {
  matcher: RegExp;
}

interface LocaleEntry {
  locale: string;
  filePath: string;
  importPath: string;
}

interface LocaleSyncResult {
  localesTouched: number;
  backfilled: BackfilledLocale[];
  changedLocales: Map<string, Record<string, string>>;
  localeEntries: LocaleEntry[];
  localeRecords: Map<string, Record<string, string>>;
}

interface AutoTranslateSummary {
  requested: number;
  applied: number;
  skipped: number;
  failed: number;
  staleDiscarded: number;
}

function adapterPublicId(adapter: AdapterName): string {
  return `${VIRTUAL_PUBLIC_ID}/${adapter}`;
}

function adapterInternalId(adapter: AdapterName): string {
  return `\0${VIRTUAL_PUBLIC_ID}/${adapter}`;
}

function toPosixPath(value: string): string {
  return value.split(path.sep).join("/");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function colorize(
  text: string,
  color: "green" | "yellow" | "red" | "cyan",
): string {
  if (!process.stdout.isTTY) {
    return text;
  }

  const colors: Record<"green" | "yellow" | "red" | "cyan" | "reset", string> =
    {
      green: "\u001b[32m",
      yellow: "\u001b[33m",
      red: "\u001b[31m",
      cyan: "\u001b[36m",
      reset: "\u001b[0m",
    };

  return `${colors[color]}${text}${colors.reset}`;
}

function truncate(value: string, maxLength = 52): string {
  if (value.length <= maxLength) {
    return value;
  }

  return `${value.slice(0, maxLength - 3)}...`;
}

function ensureArray(
  value: string | string[] | undefined,
  fallback: string[],
): string[] {
  if (!value) {
    return [...fallback];
  }

  if (Array.isArray(value)) {
    return value.length > 0 ? value : [...fallback];
  }

  return [value];
}

function normalizeOptions(
  options: ExtractedI18nOptions | undefined,
): RequiredOptions {
  const sourceLocale = options?.sourceLocale ?? "en";

  return {
    localesDir: options?.localesDir ?? "locales",
    sourceLocale,
    defaultLocale: options?.defaultLocale ?? sourceLocale,
    include: ensureArray(options?.include, DEFAULT_INCLUDE),
    removeUnused: options?.removeUnused ?? true,
    autoTranslate: options?.autoTranslate ?? false,
    descriptionTag: options?.descriptionTag ?? "i18n",
    debounceMs: options?.debounceMs ?? 120,
    verbose: options?.verbose ?? false,
  };
}

function expandBraces(pattern: string): string[] {
  const start = pattern.indexOf("{");
  if (start === -1) {
    return [pattern];
  }

  let depth = 0;
  let end = -1;

  for (let index = start; index < pattern.length; index += 1) {
    if (pattern[index] === "{") {
      depth += 1;
    } else if (pattern[index] === "}") {
      depth -= 1;
      if (depth === 0) {
        end = index;
        break;
      }
    }
  }

  if (end === -1) {
    return [pattern];
  }

  const before = pattern.slice(0, start);
  const after = pattern.slice(end + 1);
  const inner = pattern.slice(start + 1, end);
  const parts: string[] = [];

  let segment = "";
  let segmentDepth = 0;

  for (const char of inner) {
    if (char === "," && segmentDepth === 0) {
      parts.push(segment);
      segment = "";
      continue;
    }

    if (char === "{") {
      segmentDepth += 1;
    } else if (char === "}") {
      segmentDepth -= 1;
    }

    segment += char;
  }

  parts.push(segment);

  const expanded: string[] = [];
  for (const part of parts) {
    for (const nested of expandBraces(`${before}${part}${after}`)) {
      expanded.push(nested);
    }
  }

  return expanded;
}

function globToRegex(pattern: string): RegExp {
  let regex = "^";

  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index];

    if (char === "*") {
      const nextChar = pattern[index + 1];
      const charAfterNext = pattern[index + 2];

      if (nextChar === "*") {
        if (charAfterNext === "/") {
          regex += "(?:.*/)?";
          index += 2;
          continue;
        }

        regex += ".*";
        index += 1;
        continue;
      }

      regex += "[^/]*";
      continue;
    }

    if (char === "?") {
      regex += "[^/]";
      continue;
    }

    regex += escapeRegExp(char);
  }

  regex += "$";
  return new RegExp(regex);
}

function getPatternRoot(pattern: string): string {
  const wildcardIndex = pattern.search(/[?*[]/);
  if (wildcardIndex === -1) {
    return pattern;
  }

  const prefix = pattern.slice(0, wildcardIndex);
  if (!prefix) {
    return ".";
  }

  if (prefix.endsWith("/")) {
    return prefix.slice(0, -1);
  }

  const dirname = path.posix.dirname(prefix);
  return dirname === "." ? "." : dirname;
}

function sortObjectByKeys(
  record: Record<string, string>,
): Record<string, string> {
  const sortedEntries = Object.entries(record).sort(([left], [right]) =>
    left.localeCompare(right),
  );

  return Object.fromEntries(sortedEntries);
}

function isInsideDirectory(filePath: string, directoryPath: string): boolean {
  const relative = path.relative(directoryPath, filePath);
  if (!relative) {
    return true;
  }

  return !relative.startsWith("..") && !path.isAbsolute(relative);
}

function getCalleeName(expression: ts.LeftHandSideExpression): string | null {
  if (ts.isIdentifier(expression)) {
    return expression.text;
  }

  if (ts.isPropertyAccessExpression(expression)) {
    const parent = getCalleeName(expression.expression);
    if (!parent) {
      return null;
    }

    return `${parent}.${expression.name.text}`;
  }

  return null;
}

function getScriptKind(filePath: string): ts.ScriptKind {
  if (filePath.endsWith(".tsx")) {
    return ts.ScriptKind.TSX;
  }

  if (filePath.endsWith(".ts")) {
    return ts.ScriptKind.TS;
  }

  if (filePath.endsWith(".jsx")) {
    return ts.ScriptKind.JSX;
  }

  return ts.ScriptKind.JS;
}

function readStaticMessage(expression: ts.Expression): string | null {
  if (ts.isStringLiteralLike(expression)) {
    return expression.text;
  }

  return null;
}

function readIcuFormsObject(expression: ts.Expression): IcuForms | null {
  if (!ts.isObjectLiteralExpression(expression)) {
    return null;
  }

  const forms: IcuForms = {};

  for (const property of expression.properties) {
    if (!ts.isPropertyAssignment(property)) {
      return null;
    }

    let selector: string | null = null;
    if (ts.isIdentifier(property.name)) {
      selector = property.name.text;
    } else if (ts.isStringLiteralLike(property.name)) {
      selector = property.name.text;
    }

    if (!selector) {
      return null;
    }

    const message = readStaticMessage(property.initializer);
    if (message === null) {
      return null;
    }

    forms[selector] = message;
  }

  return forms;
}

function readMessageFromHelperCall(
  kind: IcuKind,
  node: ts.CallExpression,
): string | null {
  const [variableArgument, formsArgument] = node.arguments;
  if (!variableArgument || !formsArgument) {
    return null;
  }

  const variable = readStaticMessage(variableArgument);
  if (!variable) {
    return null;
  }

  const forms = readIcuFormsObject(formsArgument);
  if (!forms) {
    return null;
  }

  try {
    return buildIcuMessage(kind, variable, forms);
  } catch {
    return null;
  }
}

function normalizeCommentText(rawComment: string): string {
  if (rawComment.startsWith("//")) {
    return rawComment.slice(2).trim();
  }

  const withoutStart = rawComment.replace(/^\/\*+/, "");
  const withoutEnd = withoutStart.replace(/\*+\/$/, "");

  return withoutEnd
    .split("\n")
    .map((line) => line.replace(/^\s*\*?\s?/, ""))
    .join("\n")
    .trim();
}

function findDescription(
  sourceText: string,
  sourceFile: ts.SourceFile,
  node: ts.Node,
  descriptionTag: string,
): string | undefined {
  const ranges =
    ts.getLeadingCommentRanges(sourceText, node.getFullStart()) ?? [];
  if (ranges.length === 0) {
    return undefined;
  }

  const nodeLine = sourceFile.getLineAndCharacterOfPosition(
    node.getStart(sourceFile),
  ).line;
  const matcher = new RegExp(
    `^${escapeRegExp(descriptionTag)}\\s*:\\s*([\\s\\S]+)$`,
    "i",
  );

  for (let index = ranges.length - 1; index >= 0; index -= 1) {
    const range = ranges[index];
    const commentEndLine = sourceFile.getLineAndCharacterOfPosition(
      range.end,
    ).line;

    if (commentEndLine < nodeLine - 1) {
      break;
    }

    const commentText = normalizeCommentText(
      sourceText.slice(range.pos, range.end),
    );
    const match = commentText.match(matcher);

    if (match && match[1]) {
      return match[1].trim();
    }
  }

  return undefined;
}

function findDescriptionInParents(
  sourceText: string,
  sourceFile: ts.SourceFile,
  node: ts.Node,
  descriptionTag: string,
): string | undefined {
  let current: ts.Node | undefined = node;

  while (current) {
    const description = findDescription(
      sourceText,
      sourceFile,
      current,
      descriptionTag,
    );

    if (description) {
      return description;
    }

    if (ts.isStatement(current)) {
      break;
    }

    current = current.parent;
  }

  return undefined;
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

function localeFromPath(filePath: string): string {
  return path.basename(filePath, ".json");
}

function createMetaPayload(catalog: Map<string, CatalogEntry>): {
  version: number;
  entries: Record<
    string,
    {
      sourceMessage: string;
      description?: string;
      placeholders: string[];
      references: Reference[];
    }
  >;
} {
  const sortedEntries = [...catalog.values()].sort((left, right) =>
    left.key.localeCompare(right.key),
  );

  return {
    version: 1,
    entries: Object.fromEntries(
      sortedEntries.map((entry) => [
        entry.key,
        {
          sourceMessage: entry.sourceMessage,
          description: entry.description,
          placeholders: [...entry.placeholders],
          references: [...entry.references].sort((left, right) => {
            if (left.file !== right.file) {
              return left.file.localeCompare(right.file);
            }

            if (left.line !== right.line) {
              return left.line - right.line;
            }

            return left.column - right.column;
          }),
        },
      ]),
    ),
  };
}

function valuesAreEqual(left: string, right: string): boolean {
  return left.trimEnd() === right.trimEnd();
}

function hasNonEmptyValue(value: string | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

function isCiEnvironment(value: string | undefined): boolean {
  if (!value) {
    return false;
  }

  return value === "true" || value === "1";
}

function chunkArray<T>(items: T[], size: number): T[][] {
  if (items.length === 0) {
    return [];
  }

  const chunks: T[][] = [];

  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }

  return chunks;
}

function toRootImportPath(filePath: string, rootDirectory: string): string {
  const relativePath = toPosixPath(path.relative(rootDirectory, filePath));
  return `/${relativePath}`;
}

function toRecord(value: unknown): Record<string, string> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(
      ([key, innerValue]) => [key, String(innerValue ?? "")],
    ),
  );
}

/**
 * Vite plugin that:
 *
 * - extracts literal-first `t(...)`, `t.plural(...)`, and `t.select(...)` messages
 * - syncs locale JSON files on startup and watch events
 * - emits virtual runtime modules (`virtual:i18n` and framework adapters)
 * - optionally auto-translates empty target-locale values via AI SDK
 */
export function extractedI18nPlugin(
  userOptions: ExtractedI18nOptions = {},
): Plugin {
  const options = normalizeOptions(userOptions);

  let config: ResolvedConfig;
  let rootDirectory = "";
  let localesDirectory = "";
  let metaFilePath = "";
  let includeMatchers: IncludeMatcher[] = [];
  let includeRoots: string[] = [];

  let devServer: ViteDevServer | undefined;

  let syncTimer: NodeJS.Timeout | undefined;
  let isSyncing = false;
  let rerunRequested = false;
  let hasSyncedAtLeastOnce = false;
  let pendingVirtualReload = false;
  let latestRequestedSyncVersion = 0;

  const recentlyWrittenFiles = new Map<string, number>();
  const warnedDynamicCallsites = new Set<string>();
  const warnedAutoTranslateMessages = new Set<string>();
  let previousCalls = new Map<string, ExtractedCall>();

  const loggerInfo = (message: string): void => {
    config.logger.info(`${PREFIX} ${message}`, { timestamp: true });
  };

  const loggerWarn = (message: string): void => {
    config.logger.warn(`${PREFIX} ${message}`, { timestamp: true });
  };

  const requestSyncVersion = (): number => {
    latestRequestedSyncVersion += 1;
    return latestRequestedSyncVersion;
  };

  const isCurrentSyncVersion = (syncVersion: number): boolean =>
    syncVersion === latestRequestedSyncVersion;

  const markWritten = (filePath: string): void => {
    recentlyWrittenFiles.set(filePath, Date.now());
  };

  const wasRecentlyWritten = (filePath: string): boolean => {
    const lastWrite = recentlyWrittenFiles.get(filePath);
    if (!lastWrite) {
      return false;
    }

    if (Date.now() - lastWrite > 1_500) {
      recentlyWrittenFiles.delete(filePath);
      return false;
    }

    return true;
  };

  const isSourceFile = (filePath: string): boolean => {
    if (!isInsideDirectory(filePath, rootDirectory)) {
      return false;
    }

    const relativePath = toPosixPath(path.relative(rootDirectory, filePath));
    return includeMatchers.some(({ matcher }) => matcher.test(relativePath));
  };

  const isLocaleFile = (filePath: string): boolean => {
    if (!isInsideDirectory(filePath, localesDirectory)) {
      return false;
    }

    if (path.extname(filePath) !== ".json") {
      return false;
    }

    return path.basename(filePath) !== META_FILENAME;
  };

  const shouldIgnoreWatchEvent = (filePath: string): boolean => {
    if (wasRecentlyWritten(filePath)) {
      return true;
    }

    return false;
  };

  const writeIfChanged = async (
    filePath: string,
    content: string,
  ): Promise<boolean> => {
    const exists = await fileExists(filePath);
    const previousContent = exists ? await fs.readFile(filePath, "utf8") : "";

    if (valuesAreEqual(previousContent, content)) {
      return false;
    }

    await fs.mkdir(path.dirname(filePath), { recursive: true });
    markWritten(filePath);
    await fs.writeFile(filePath, content, "utf8");
    return true;
  };

  const readLocaleRecord = async (
    filePath: string,
  ): Promise<{ record: Record<string, string>; wasEmpty: boolean } | null> => {
    const exists = await fileExists(filePath);
    if (!exists) {
      return { record: {}, wasEmpty: true };
    }

    const raw = await fs.readFile(filePath, "utf8");
    const wasEmpty = raw.trim().length === 0;

    if (wasEmpty) {
      return { record: {}, wasEmpty };
    }

    try {
      const parsed = JSON.parse(raw) as unknown;
      const record = toRecord(parsed);
      if (!record) {
        loggerWarn(
          `Skipping ${toPosixPath(path.relative(rootDirectory, filePath))}: locale file must contain an object.`,
        );
        return null;
      }

      return { record, wasEmpty };
    } catch (error) {
      loggerWarn(
        `Skipping ${toPosixPath(path.relative(rootDirectory, filePath))}: invalid JSON (${error instanceof Error ? error.message : "unknown error"}).`,
      );
      return null;
    }
  };

  const extractFromFile = async (
    filePath: string,
  ): Promise<{
    calls: Map<string, ExtractedCall>;
    dynamic: DynamicWarning[];
  }> => {
    const code = await fs.readFile(filePath, "utf8");
    const sourceFile = ts.createSourceFile(
      filePath,
      code,
      ts.ScriptTarget.Latest,
      true,
      getScriptKind(filePath),
    );

    const relativeFile = toPosixPath(path.relative(rootDirectory, filePath));
    const calls = new Map<string, ExtractedCall>();
    const dynamic: DynamicWarning[] = [];

    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        const calleeName = getCalleeName(node.expression);

        if (calleeName === "t" || calleeName === "t.plural" || calleeName === "t.select") {
          const [firstArgument] = node.arguments;
          const { line, character } = sourceFile.getLineAndCharacterOfPosition(
            node.getStart(sourceFile),
          );
          const callsite = `${relativeFile}:${line + 1}:${character + 1}`;

          if (!firstArgument) {
            dynamic.push({ callsite, callee: calleeName });
          } else {
            const message =
              calleeName === "t"
                ? readStaticMessage(firstArgument)
                : calleeName === "t.plural"
                  ? readMessageFromHelperCall("plural", node)
                  : readMessageFromHelperCall("select", node);

            if (message === null) {
              dynamic.push({ callsite, callee: calleeName });
            } else {
              const description = findDescriptionInParents(
                code,
                sourceFile,
                node,
                options.descriptionTag,
              );

              calls.set(callsite, {
                callsite,
                file: relativeFile,
                line: line + 1,
                column: character + 1,
                message,
                key: messageToKey(message),
                description,
                placeholders: extractPlaceholders(message),
              });
            }
          }
        }
      }

      ts.forEachChild(node, visit);
    };

    visit(sourceFile);
    return { calls, dynamic };
  };

  const collectSourceFiles = async (): Promise<string[]> => {
    const files = new Set<string>();
    const excludedDirectoryNames = new Set([".git", "dist", "node_modules"]);

    const walkDirectory = async (directory: string): Promise<void> => {
      let entries: Array<import("node:fs").Dirent>;

      try {
        entries = await fs.readdir(directory, { withFileTypes: true });
      } catch {
        return;
      }

      for (const entry of entries) {
        const absolutePath = path.join(directory, entry.name);

        if (entry.isDirectory()) {
          if (excludedDirectoryNames.has(entry.name)) {
            continue;
          }

          await walkDirectory(absolutePath);
          continue;
        }

        if (!entry.isFile()) {
          continue;
        }

        if (isSourceFile(absolutePath)) {
          files.add(absolutePath);
        }
      }
    };

    for (const rootPath of includeRoots) {
      let stats: import("node:fs").Stats;

      try {
        stats = await fs.stat(rootPath);
      } catch {
        continue;
      }

      if (stats.isFile()) {
        if (isSourceFile(rootPath)) {
          files.add(rootPath);
        }
        continue;
      }

      await walkDirectory(rootPath);
    }

    return [...files].sort((left, right) => left.localeCompare(right));
  };

  const buildCatalog = (
    calls: Map<string, ExtractedCall>,
  ): Map<string, CatalogEntry> => {
    const catalog = new Map<string, CatalogEntry>();

    for (const call of calls.values()) {
      const existing = catalog.get(call.key);

      if (!existing) {
        catalog.set(call.key, {
          key: call.key,
          sourceMessage: call.message,
          description: call.description,
          placeholders: [...call.placeholders],
          references: [
            {
              file: call.file,
              line: call.line,
              column: call.column,
            },
          ],
        });
        continue;
      }

      const alreadyReferenced = existing.references.some(
        (reference) =>
          reference.file === call.file &&
          reference.line === call.line &&
          reference.column === call.column,
      );

      if (!alreadyReferenced) {
        existing.references.push({
          file: call.file,
          line: call.line,
          column: call.column,
        });
      }

      if (!existing.description && call.description) {
        existing.description = call.description;
      }
    }

    for (const entry of catalog.values()) {
      entry.references.sort((left, right) => {
        if (left.file !== right.file) {
          return left.file.localeCompare(right.file);
        }

        if (left.line !== right.line) {
          return left.line - right.line;
        }

        return left.column - right.column;
      });
    }

    return catalog;
  };

  const discoverLocaleEntries = async (): Promise<LocaleEntry[]> => {
    await fs.mkdir(localesDirectory, { recursive: true });

    const entries = await fs.readdir(localesDirectory, {
      withFileTypes: true,
    });

    const localeToPath = new Map<string, string>();

    for (const entry of entries) {
      if (!entry.isFile()) {
        continue;
      }

      if (!entry.name.endsWith(".json")) {
        continue;
      }

      if (entry.name === META_FILENAME) {
        continue;
      }

      const filePath = path.join(localesDirectory, entry.name);
      localeToPath.set(localeFromPath(filePath), filePath);
    }

    if (!localeToPath.has(options.sourceLocale)) {
      localeToPath.set(
        options.sourceLocale,
        path.join(localesDirectory, `${options.sourceLocale}.json`),
      );
    }

    return [...localeToPath.entries()]
      .map(([locale, filePath]) => ({
        locale,
        filePath,
        importPath: toRootImportPath(filePath, rootDirectory),
      }))
      .sort((left, right) => left.locale.localeCompare(right.locale));
  };

  const syncLocaleFiles = async (
    catalog: Map<string, CatalogEntry>,
  ): Promise<LocaleSyncResult> => {
    const localeEntries = await discoverLocaleEntries();

    let localesTouched = 0;
    const backfilled: BackfilledLocale[] = [];
    const changedLocales = new Map<string, Record<string, string>>();
    const localeRecords = new Map<string, Record<string, string>>();

    const catalogEntries = [...catalog.values()].sort((left, right) =>
      left.key.localeCompare(right.key),
    );

    for (const localeEntry of localeEntries) {
      const parsed = await readLocaleRecord(localeEntry.filePath);
      if (!parsed) {
        continue;
      }

      const { record: currentRecord, wasEmpty } = parsed;
      const nextRecord: Record<string, string> = { ...currentRecord };

      let addedCount = 0;

      for (const entry of catalogEntries) {
        const isSourceLocale = localeEntry.locale === options.sourceLocale;

        if (!(entry.key in nextRecord)) {
          nextRecord[entry.key] = isSourceLocale ? entry.sourceMessage : "";

          addedCount += 1;
          continue;
        }

        if (isSourceLocale && nextRecord[entry.key] !== entry.sourceMessage) {
          nextRecord[entry.key] = entry.sourceMessage;
        }
      }

      if (options.removeUnused) {
        for (const key of Object.keys(nextRecord)) {
          if (!catalog.has(key)) {
            delete nextRecord[key];
          }
        }
      }

      const sortedRecord = sortObjectByKeys(nextRecord);
      localeRecords.set(localeEntry.locale, sortedRecord);
      const nextContent = `${JSON.stringify(sortedRecord, null, 2)}\n`;

      const changed = await writeIfChanged(localeEntry.filePath, nextContent);
      if (changed) {
        localesTouched += 1;
        changedLocales.set(localeEntry.locale, sortedRecord);

        if (wasEmpty && addedCount > 0) {
          backfilled.push({ locale: localeEntry.locale, keys: addedCount });
        }
      }
    }

    return {
      localesTouched,
      backfilled,
      changedLocales,
      localeEntries,
      localeRecords,
    };
  };

  const syncMetaFile = async (
    catalog: Map<string, CatalogEntry>,
  ): Promise<void> => {
    const payload = createMetaPayload(catalog);
    const nextContent = `${JSON.stringify(payload, null, 2)}\n`;
    await writeIfChanged(metaFilePath, nextContent);
  };

  const logVerboseReport = (report: SyncReport): void => {
    if (!options.verbose) {
      return;
    }

    for (const entry of report.added) {
      const firstReference = entry.references[0];
      const location = firstReference
        ? `${firstReference.file}:${firstReference.line}`
        : "unknown";

      loggerInfo(
        `${colorize("+ added", "green")} ${entry.key} (${location}) "${truncate(entry.sourceMessage)}"`,
      );
    }

    for (const update of report.updated) {
      loggerInfo(
        `${colorize("~ updated", "yellow")} ${update.oldKey} -> ${update.newKey} (${update.file}:${update.line})`,
      );
    }

    for (const entry of report.removed) {
      const firstReference = entry.references[0];
      const location = firstReference
        ? `${firstReference.file}:${firstReference.line}`
        : "unknown";

      loggerInfo(
        `${colorize("- removed", "red")} ${entry.key} (${location}) "${truncate(entry.sourceMessage)}"`,
      );
    }

    for (const locale of report.backfilled) {
      loggerInfo(
        `${colorize("> backfilled", "cyan")} ${locale.locale}.json (${locale.keys} keys)`,
      );
    }

    const hasChanges =
      report.added.length > 0 ||
      report.updated.length > 0 ||
      report.removed.length > 0 ||
      report.backfilled.length > 0 ||
      report.autoTranslateRequested > 0 ||
      report.autoTranslateApplied > 0 ||
      report.autoTranslateSkipped > 0 ||
      report.autoTranslateFailed > 0 ||
      report.autoTranslateStaleDiscarded > 0;

    if (hasChanges) {
      loggerInfo(
        `${colorize("= sync", "cyan")}: added ${report.added.length}, updated ${report.updated.length}, removed ${report.removed.length}, locales touched ${report.localesTouched}`,
      );
    }
  };

  const computeSyncReport = (
    nextCalls: Map<string, ExtractedCall>,
    nextCatalog: Map<string, CatalogEntry>,
    sourceBeforeRecord: Record<string, string>,
  ): SyncReport => {
    const updated: UpdatedEvent[] = [];
    const updatedOldKeys = new Set<string>();
    const updatedNewKeys = new Set<string>();

    for (const [callsite, nextCall] of nextCalls) {
      const previousCall = previousCalls.get(callsite);
      if (!previousCall) {
        continue;
      }

      if (previousCall.message !== nextCall.message) {
        updated.push({
          file: nextCall.file,
          line: nextCall.line,
          column: nextCall.column,
          oldKey: previousCall.key,
          newKey: nextCall.key,
        });
        updatedOldKeys.add(previousCall.key);
        updatedNewKeys.add(nextCall.key);
      }
    }

    updated.sort((left, right) => {
      if (left.file !== right.file) {
        return left.file.localeCompare(right.file);
      }

      if (left.line !== right.line) {
        return left.line - right.line;
      }

      return left.column - right.column;
    });

    const sourceBeforeKeys = new Set(Object.keys(sourceBeforeRecord));
    const nextKeys = new Set(nextCatalog.keys());

    const added: CatalogEntry[] = [];
    const removed: CatalogEntry[] = [];

    for (const key of nextKeys) {
      if (!sourceBeforeKeys.has(key) && !updatedNewKeys.has(key)) {
        const entry = nextCatalog.get(key);
        if (entry) {
          added.push(entry);
        }
      }
    }

    if (options.removeUnused) {
      for (const key of sourceBeforeKeys) {
        if (!nextKeys.has(key) && !updatedOldKeys.has(key)) {
          removed.push({
            key,
            sourceMessage: sourceBeforeRecord[key] ?? "",
            placeholders: extractPlaceholders(sourceBeforeRecord[key] ?? ""),
            references: [],
          });
        }
      }
    }

    added.sort((left, right) => left.key.localeCompare(right.key));
    removed.sort((left, right) => left.key.localeCompare(right.key));

    return {
      added,
      removed,
      updated,
      backfilled: [],
      localesTouched: 0,
      autoTranslateRequested: 0,
      autoTranslateApplied: 0,
      autoTranslateSkipped: 0,
      autoTranslateFailed: 0,
      autoTranslateStaleDiscarded: 0,
    };
  };

  const runWithConcurrency = async <T>(
    items: T[],
    limit: number,
    worker: (item: T) => Promise<void>,
  ): Promise<void> => {
    if (items.length === 0) {
      return;
    }

    let cursor = 0;
    const runnerCount = Math.min(Math.max(limit, 1), items.length);
    const runners = Array.from({ length: runnerCount }, async () => {
      while (cursor < items.length) {
        const currentIndex = cursor;
        cursor += 1;
        await worker(items[currentIndex]);
      }
    });

    await Promise.all(runners);
  };

  const mergeChangedLocales = (
    target: Map<string, Record<string, string>>,
    source: Map<string, Record<string, string>>,
  ): void => {
    for (const [locale, record] of source) {
      target.set(locale, record);
    }
  };

  const getAutoTranslateConfig = (): AutoTranslateConfig | null => {
    if (!options.autoTranslate) {
      return null;
    }

    if (isCiEnvironment(process.env.CI)) {
      if (!warnedAutoTranslateMessages.has("ci-skip")) {
        warnedAutoTranslateMessages.add("ci-skip");
        loggerWarn("Auto-translation skipped in CI environment.");
      }
      return null;
    }

    const apiKey = options.autoTranslate.aiGatewayApiKey?.trim();
    const model = options.autoTranslate.aiModel?.trim();

    if (!apiKey || !model) {
      if (!warnedAutoTranslateMessages.has("missing-env")) {
        warnedAutoTranslateMessages.add("missing-env");
        loggerWarn(
          "Auto-translation disabled: provide autoTranslate.aiGatewayApiKey and autoTranslate.aiModel.",
        );
      }
      return null;
    }

    if (options.verbose && !warnedAutoTranslateMessages.has("enabled")) {
      warnedAutoTranslateMessages.add("enabled");
      loggerInfo(`${colorize("> ai-ready", "cyan")} model ${model}`);
    }

    return {
      aiGatewayApiKey: apiKey,
      aiModel: model,
    };
  };

  const logAutoTranslateVerbose = (message: string): void => {
    if (!options.verbose) {
      return;
    }

    loggerInfo(message);
  };

  const collectAutoTranslateCandidates = (
    report: SyncReport,
    catalog: Map<string, CatalogEntry>,
    localeSyncResult: LocaleSyncResult,
    fullSweep: boolean,
  ): Map<LocaleEntry, AutoTranslateBatchInput["items"]> => {
    const changedKeys = new Set<string>([
      ...report.added.map((entry) => entry.key),
      ...report.updated.map((entry) => entry.newKey),
    ]);
    const backfilledLocales = new Set(
      report.backfilled.map((entry) => entry.locale),
    );
    const catalogEntries = [...catalog.values()].sort((left, right) =>
      left.key.localeCompare(right.key),
    );

    const candidates = new Map<LocaleEntry, AutoTranslateBatchInput["items"]>();

    for (const localeEntry of localeSyncResult.localeEntries) {
      if (localeEntry.locale === options.sourceLocale) {
        continue;
      }

      const localeRecord =
        localeSyncResult.localeRecords.get(localeEntry.locale) ?? {};
      const localeItems: AutoTranslateBatchInput["items"] = [];

      if (fullSweep) {
        for (const entry of catalogEntries) {
          if (!hasNonEmptyValue(localeRecord[entry.key])) {
            localeItems.push({
              key: entry.key,
              sourceMessage: entry.sourceMessage,
              description: entry.description,
              placeholders: entry.placeholders,
            });
          }
        }

        if (localeItems.length > 0) {
          candidates.set(localeEntry, localeItems);
        }
        continue;
      }

      if (backfilledLocales.has(localeEntry.locale)) {
        for (const entry of catalogEntries) {
          if (!hasNonEmptyValue(localeRecord[entry.key])) {
            localeItems.push({
              key: entry.key,
              sourceMessage: entry.sourceMessage,
              description: entry.description,
              placeholders: entry.placeholders,
            });
          }
        }
      } else {
        const keys = [...changedKeys].sort((left, right) =>
          left.localeCompare(right),
        );
        for (const key of keys) {
          const entry = catalog.get(key);
          if (!entry) {
            continue;
          }

          if (!hasNonEmptyValue(localeRecord[key])) {
            localeItems.push({
              key: entry.key,
              sourceMessage: entry.sourceMessage,
              description: entry.description,
              placeholders: entry.placeholders,
            });
          }
        }
      }

      if (localeItems.length > 0) {
        candidates.set(localeEntry, localeItems);
      }
    }

    return candidates;
  };

  const applyAutoTranslatedValues = async (
    localeEntry: LocaleEntry,
    translations: Map<string, string>,
  ): Promise<{
    applied: number;
    skippedNonEmpty: number;
    skippedMissingKey: number;
    changedRecord?: Record<string, string>;
  }> => {
    if (translations.size === 0) {
      return {
        applied: 0,
        skippedNonEmpty: 0,
        skippedMissingKey: 0,
      };
    }

    const parsed = await readLocaleRecord(localeEntry.filePath);
    if (!parsed) {
      return {
        applied: 0,
        skippedNonEmpty: 0,
        skippedMissingKey: translations.size,
      };
    }

    const nextRecord = { ...parsed.record };
    let applied = 0;
    let skippedNonEmpty = 0;
    let skippedMissingKey = 0;

    for (const [key, value] of translations) {
      if (!(key in nextRecord)) {
        skippedMissingKey += 1;
        continue;
      }

      if (hasNonEmptyValue(nextRecord[key])) {
        skippedNonEmpty += 1;
        continue;
      }

      nextRecord[key] = value;
      applied += 1;
    }

    if (applied === 0) {
      return {
        applied,
        skippedNonEmpty,
        skippedMissingKey,
      };
    }

    const sortedRecord = sortObjectByKeys(nextRecord);
    const nextContent = `${JSON.stringify(sortedRecord, null, 2)}\n`;
    const changed = await writeIfChanged(localeEntry.filePath, nextContent);

    return {
      applied,
      skippedNonEmpty,
      skippedMissingKey,
      changedRecord: changed ? sortedRecord : undefined,
    };
  };

  const summarizeSkips = (
    skipped: AutoTranslateSkip[],
    reason: AutoTranslateSkipReason,
  ): number => skipped.filter((entry) => entry.reason === reason).length;

  const runAutoTranslate = async (
    syncVersion: number,
    report: SyncReport,
    catalog: Map<string, CatalogEntry>,
    localeSyncResult: LocaleSyncResult,
    fullSweep: boolean,
  ): Promise<{
    summary: AutoTranslateSummary;
    changedLocales: Map<string, Record<string, string>>;
  }> => {
    const autoTranslateConfig = getAutoTranslateConfig();
    const changedLocales = new Map<string, Record<string, string>>();

    if (!autoTranslateConfig) {
      return {
        summary: {
          requested: 0,
          applied: 0,
          skipped: 0,
          failed: 0,
          staleDiscarded: 0,
        },
        changedLocales,
      };
    }

    const candidates = collectAutoTranslateCandidates(
      report,
      catalog,
      localeSyncResult,
      fullSweep,
    );

    const targetLocales = localeSyncResult.localeEntries.filter(
      (entry) => entry.locale !== options.sourceLocale,
    ).length;
    logAutoTranslateVerbose(
      `${colorize("> ai-start", "cyan")} mode ${fullSweep ? "full-sweep" : "incremental"} locales ${targetLocales}`,
    );

    if (candidates.size === 0) {
      logAutoTranslateVerbose(
        `${colorize("= ai-idle", "cyan")} no empty or missing translations to fill`,
      );
      return {
        summary: {
          requested: 0,
          applied: 0,
          skipped: 0,
          failed: 0,
          staleDiscarded: 0,
        },
        changedLocales,
      };
    }

    interface AutoTranslateTask {
      localeEntry: LocaleEntry;
      items: AutoTranslateBatchInput["items"];
      chunkIndex: number;
      chunkTotal: number;
    }

    const tasks: AutoTranslateTask[] = [];
    let requested = 0;

    for (const [localeEntry, localeItems] of candidates) {
      requested += localeItems.length;
      logAutoTranslateVerbose(
        `${colorize("> ai-queued", "cyan")} ${localeEntry.locale} (${localeItems.length} keys)`,
      );

      const chunks = chunkArray(localeItems, AUTO_TRANSLATE_CHUNK_SIZE);
      chunks.forEach((chunk, index) => {
        tasks.push({
          localeEntry,
          items: chunk,
          chunkIndex: index + 1,
          chunkTotal: chunks.length,
        });
      });
    }

    const summary: AutoTranslateSummary = {
      requested,
      applied: 0,
      skipped: 0,
      failed: 0,
      staleDiscarded: 0,
    };

    await runWithConcurrency(
      tasks,
      AUTO_TRANSLATE_CONCURRENCY,
      async (task) => {
        const chunkSize = task.items.length;

        if (!isCurrentSyncVersion(syncVersion)) {
          summary.staleDiscarded += chunkSize;
          logAutoTranslateVerbose(
            `${colorize("~ ai-skipped", "yellow")} ${task.localeEntry.locale} chunk ${task.chunkIndex}/${task.chunkTotal} (stale)`,
          );
          return;
        }

        let translated: Awaited<ReturnType<typeof translateLocaleBatch>>;
        try {
          translated = await translateLocaleBatch({
            sourceLocale: options.sourceLocale,
            targetLocale: task.localeEntry.locale,
            aiGatewayApiKey: autoTranslateConfig.aiGatewayApiKey,
            aiModel: autoTranslateConfig.aiModel,
            items: task.items,
          });
        } catch (error) {
          summary.failed += chunkSize;
          loggerWarn(
            `ai-failed ${task.localeEntry.locale} chunk ${task.chunkIndex}/${task.chunkTotal}: ${error instanceof Error ? error.message : "unknown error"}`,
          );
          return;
        }

        if (!isCurrentSyncVersion(syncVersion)) {
          summary.staleDiscarded += chunkSize;
          logAutoTranslateVerbose(
            `${colorize("~ ai-skipped", "yellow")} ${task.localeEntry.locale} chunk ${task.chunkIndex}/${task.chunkTotal} (stale)`,
          );
          return;
        }

        const placeholderMismatchCount = summarizeSkips(
          translated.skipped,
          "placeholder-mismatch",
        );
        const missingOutputCount = summarizeSkips(
          translated.skipped,
          "missing-output",
        );
        summary.skipped += translated.skipped.length;

        if (placeholderMismatchCount > 0) {
          logAutoTranslateVerbose(
            `${colorize("~ ai-skipped", "yellow")} ${task.localeEntry.locale} chunk ${task.chunkIndex}/${task.chunkTotal} placeholder-mismatch ${placeholderMismatchCount}`,
          );
        }

        if (missingOutputCount > 0) {
          logAutoTranslateVerbose(
            `${colorize("~ ai-skipped", "yellow")} ${task.localeEntry.locale} chunk ${task.chunkIndex}/${task.chunkTotal} missing-output ${missingOutputCount}`,
          );
        }

        const applied = await applyAutoTranslatedValues(
          task.localeEntry,
          translated.translations,
        );
        summary.applied += applied.applied;
        summary.skipped += applied.skippedNonEmpty + applied.skippedMissingKey;

        if (applied.skippedNonEmpty > 0) {
          logAutoTranslateVerbose(
            `${colorize("~ ai-skipped", "yellow")} ${task.localeEntry.locale} chunk ${task.chunkIndex}/${task.chunkTotal} non-empty ${applied.skippedNonEmpty}`,
          );
        }

        if (applied.skippedMissingKey > 0) {
          logAutoTranslateVerbose(
            `${colorize("~ ai-skipped", "yellow")} ${task.localeEntry.locale} chunk ${task.chunkIndex}/${task.chunkTotal} missing-key ${applied.skippedMissingKey}`,
          );
        }

        if (applied.changedRecord) {
          changedLocales.set(task.localeEntry.locale, applied.changedRecord);
        }

        logAutoTranslateVerbose(
          `${colorize("+ ai-translated", "green")} ${task.localeEntry.locale} chunk ${task.chunkIndex}/${task.chunkTotal} applied ${applied.applied}`,
        );
      },
    );

    logAutoTranslateVerbose(
      `${colorize("= ai-pass", "cyan")}: requested ${summary.requested}, applied ${summary.applied}, skipped ${summary.skipped}, failed ${summary.failed}, stale-discarded ${summary.staleDiscarded}`,
    );

    return { summary, changedLocales };
  };

  const publishLocaleUpdates = (
    changedLocales: Map<string, Record<string, string>>,
  ): void => {
    if (!devServer || changedLocales.size === 0) {
      return;
    }

    for (const [locale, messages] of changedLocales) {
      devServer.ws.send({
        type: "custom",
        event: LOCALE_UPDATE_EVENT,
        data: {
          locale,
          messages,
        },
      });
    }
  };

  const invalidateVirtualModules = (): void => {
    if (!devServer) {
      return;
    }

    const moduleIds = [
      VIRTUAL_INTERNAL_ID,
      ...ADAPTERS.map((adapter) => adapterInternalId(adapter)),
    ];

    for (const moduleId of moduleIds) {
      const module = devServer.moduleGraph.getModuleById(moduleId);
      if (module) {
        devServer.moduleGraph.invalidateModule(module);
      }
    }
  };

  const refreshVirtualModules = (): void => {
    if (!devServer) {
      return;
    }

    invalidateVirtualModules();
    devServer.ws.send({ type: "full-reload" });
  };

  const sync = async (syncVersion: number): Promise<void> => {
    const isInitialSyncPass = !hasSyncedAtLeastOnce;
    const files = await collectSourceFiles();
    const nextCalls = new Map<string, ExtractedCall>();
    const dynamicWarnings: DynamicWarning[] = [];

    for (const filePath of files) {
      const extracted = await extractFromFile(filePath);

      for (const [callsite, call] of extracted.calls) {
        nextCalls.set(callsite, call);
      }

      dynamicWarnings.push(...extracted.dynamic);
    }

    for (const warning of dynamicWarnings) {
      if (warnedDynamicCallsites.has(warning.callsite)) {
        continue;
      }

      warnedDynamicCallsites.add(warning.callsite);
      loggerWarn(
        `Ignoring dynamic message at ${warning.callsite} (${warning.callee}). Use static literal arguments for extracted translations.`,
      );
    }

    const nextCatalog = buildCatalog(nextCalls);
    const sourceLocalePath = path.join(
      localesDirectory,
      `${options.sourceLocale}.json`,
    );
    const sourceBeforeParsed = await readLocaleRecord(sourceLocalePath);
    const sourceBeforeRecord = sourceBeforeParsed?.record ?? {};
    const report = computeSyncReport(
      nextCalls,
      nextCatalog,
      sourceBeforeRecord,
    );

    const localeSyncResult = await syncLocaleFiles(nextCatalog);
    report.backfilled = localeSyncResult.backfilled;
    report.localesTouched = localeSyncResult.localesTouched;

    const autoTranslateResult = await runAutoTranslate(
      syncVersion,
      report,
      nextCatalog,
      localeSyncResult,
      isInitialSyncPass,
    );

    report.autoTranslateRequested = autoTranslateResult.summary.requested;
    report.autoTranslateApplied = autoTranslateResult.summary.applied;
    report.autoTranslateSkipped = autoTranslateResult.summary.skipped;
    report.autoTranslateFailed = autoTranslateResult.summary.failed;
    report.autoTranslateStaleDiscarded =
      autoTranslateResult.summary.staleDiscarded;

    mergeChangedLocales(
      localeSyncResult.changedLocales,
      autoTranslateResult.changedLocales,
    );

    await syncMetaFile(nextCatalog);

    logVerboseReport(report);
    publishLocaleUpdates(localeSyncResult.changedLocales);

    previousCalls = nextCalls;
    hasSyncedAtLeastOnce = true;

    if (pendingVirtualReload) {
      pendingVirtualReload = false;
      refreshVirtualModules();
    }
  };

  const runSync = async (syncVersion: number): Promise<void> => {
    const effectiveSyncVersion = Math.max(
      syncVersion,
      latestRequestedSyncVersion,
    );

    if (isSyncing) {
      rerunRequested = true;
      return;
    }

    isSyncing = true;

    try {
      await sync(effectiveSyncVersion);
    } catch (error) {
      loggerWarn(
        `Sync failed: ${error instanceof Error ? error.message : "unknown error"}`,
      );
    } finally {
      isSyncing = false;

      if (rerunRequested) {
        rerunRequested = false;
        await runSync(latestRequestedSyncVersion);
      }
    }
  };

  const scheduleSync = (): void => {
    if (syncTimer) {
      clearTimeout(syncTimer);
    }

    const syncVersion = requestSyncVersion();
    syncTimer = setTimeout(() => {
      void runSync(syncVersion);
    }, options.debounceMs);
  };

  const setupIncludeMatchers = (): void => {
    const rawPatterns = options.include.map((pattern) => {
      const normalized = path.isAbsolute(pattern)
        ? path.relative(rootDirectory, pattern)
        : pattern;
      return toPosixPath(normalized);
    });

    const expandedPatterns = rawPatterns.flatMap((pattern) =>
      expandBraces(pattern),
    );

    includeMatchers = expandedPatterns.map((pattern) => ({
      matcher: globToRegex(pattern),
    }));

    includeRoots = [
      ...new Set(expandedPatterns.map((pattern) => getPatternRoot(pattern))),
    ]
      .map((rootPattern) => path.resolve(rootDirectory, rootPattern))
      .filter((rootPath) => isInsideDirectory(rootPath, rootDirectory));
  };

  const setupWatchers = (server: ViteDevServer): void => {
    const watchTargets = [localesDirectory, ...includeRoots];
    server.watcher.add(watchTargets);

    const resolveAbsolutePath = (filePath: string): string =>
      path.isAbsolute(filePath)
        ? path.resolve(filePath)
        : path.resolve(rootDirectory, filePath);

    const onFileEvent = (
      filePath: string,
      event: "add" | "change" | "unlink",
    ): void => {
      const absolutePath = resolveAbsolutePath(filePath);

      if (shouldIgnoreWatchEvent(absolutePath)) {
        return;
      }

      const sourceMatch = isSourceFile(absolutePath);
      const localeMatch = isLocaleFile(absolutePath);

      if (!sourceMatch && !localeMatch) {
        return;
      }

      if (localeMatch && (event === "add" || event === "unlink")) {
        pendingVirtualReload = true;
      }

      scheduleSync();
    };

    server.watcher.on("add", (filePath) => {
      onFileEvent(filePath, "add");
    });

    server.watcher.on("change", (filePath) => {
      onFileEvent(filePath, "change");
    });

    server.watcher.on("unlink", (filePath) => {
      onFileEvent(filePath, "unlink");
    });
  };

  const ensureInitialSync = async (): Promise<void> => {
    if (hasSyncedAtLeastOnce) {
      return;
    }

    await runSync(requestSyncVersion());
  };

  const createVirtualModuleCode = async (): Promise<string> => {
    await ensureInitialSync();

    const localeEntries = await discoverLocaleEntries();
    const sourceEntry = localeEntries.find(
      (entry) => entry.locale === options.sourceLocale,
    );

    if (!sourceEntry) {
      throw new Error(
        `${PREFIX} Missing source locale file: ${options.sourceLocale}.json`,
      );
    }

    const availableLocales = localeEntries.map((entry) => entry.locale);
    const loaderEntries = localeEntries
      .map((entry) => {
        if (entry.locale === options.sourceLocale) {
          return `  ${JSON.stringify(entry.locale)}: async () => sourceLocaleMessages,`;
        }

        return `  ${JSON.stringify(entry.locale)}: async () => (await import(${JSON.stringify(entry.importPath)})).default,`;
      })
      .join("\n");

    const runtimeSharedImport = toRootImportPath(
      path.join(rootDirectory, "src/i18n/runtime-shared.ts"),
      rootDirectory,
    );

    const defaultLocale = availableLocales.includes(options.defaultLocale)
      ? options.defaultLocale
      : options.sourceLocale;

    return [
      `import { createVirtualTranslatorController } from ${JSON.stringify(runtimeSharedImport)}`,
      `import sourceLocaleMessages from ${JSON.stringify(sourceEntry.importPath)}`,
      "",
      "const localeLoaders = {",
      loaderEntries,
      "}",
      "",
      "const hmrLocale = import.meta.hot?.data?.i18nLocale",
      `const initialLocale = typeof hmrLocale === "string" ? hmrLocale : ${JSON.stringify(defaultLocale)}`,
      "",
      "const controller = createVirtualTranslatorController({",
      "  initialLocale,",
      `  sourceLocale: ${JSON.stringify(options.sourceLocale)},`,
      `  availableLocales: ${JSON.stringify(availableLocales)},`,
      "  initialMessages: sourceLocaleMessages,",
      "  loadLocale: async (locale) => {",
      "    const loader = localeLoaders[locale]",
      "    if (!loader) {",
      "      throw new Error(`Unknown locale: ${locale}`)",
      "    }",
      "    return await loader()",
      "  },",
      "})",
      "",
      "export const t = controller.t",
      "export default t",
      "",
      "if (import.meta.hot) {",
      "  import.meta.hot.dispose((data) => {",
      "    data.i18nLocale = t.getLocale()",
      "  })",
      `  import.meta.hot.on(${JSON.stringify(LOCALE_UPDATE_EVENT)}, (payload) => {`,
      '    if (!payload || typeof payload !== "object") {',
      "      return",
      "    }",
      "    const data = payload",
      '    if (typeof data.locale !== "string" || !data.messages || typeof data.messages !== "object") {',
      "      return",
      "    }",
      "    controller.applyLocalePatch(data.locale, data.messages)",
      "  })",
      "}",
      "",
    ].join("\n");
  };

  const createAdapterModuleCode = (adapter: AdapterName): string => {
    if (adapter === "react") {
      return [
        'import { cloneElement, isValidElement, useSyncExternalStore } from "react"',
        'import { t as baseT } from "virtual:i18n"',
        "",
        "const withStableKeys = (value) => {",
        "  if (!Array.isArray(value)) {",
        "    return value",
        "  }",
        "  return value.map((chunk, index) => {",
        "    if (isValidElement(chunk)) {",
        "      return cloneElement(chunk, { key: index })",
        "    }",
        "    return chunk",
        "  })",
        "}",
        "",
        "const t = ((message, values) => withStableKeys(baseT(message, values)))",
        "t.plural = (variable, forms, values) => withStableKeys(baseT.plural(variable, forms, values))",
        "t.select = (variable, forms, values) => withStableKeys(baseT.select(variable, forms, values))",
        "t.setLocale = baseT.setLocale",
        "t.preload = baseT.preload",
        "t.getLocale = baseT.getLocale",
        "t.getAvailableLocales = baseT.getAvailableLocales",
        "t.subscribe = baseT.subscribe",
        "t.getSnapshot = baseT.getSnapshot",
        "",
        "export { t }",
        "",
        "export function useI18n() {",
        "  const snapshot = useSyncExternalStore(t.subscribe, t.getSnapshot, t.getSnapshot)",
        "  return {",
        "    t,",
        "    locale: snapshot.locale,",
        "    version: snapshot.version,",
        "    setLocale: t.setLocale,",
        "    preload: t.preload,",
        "    availableLocales: t.getAvailableLocales(),",
        "  }",
        "}",
        "",
      ].join("\n");
    }

    if (adapter === "react-signals") {
      return [
        'import { signal } from "@preact/signals-react"',
        'import { cloneElement, isValidElement } from "react"',
        'import { t as baseT } from "virtual:i18n"',
        "",
        "const withStableKeys = (value) => {",
        "  if (!Array.isArray(value)) {",
        "    return value",
        "  }",
        "  return value.map((chunk, index) => {",
        "    if (isValidElement(chunk)) {",
        "      return cloneElement(chunk, { key: index })",
        "    }",
        "    return chunk",
        "  })",
        "}",
        "",
        "export const snapshotSignal = signal(baseT.getSnapshot())",
        "export const localeSignal = signal(snapshotSignal.value.locale)",
        "export const versionSignal = signal(snapshotSignal.value.version)",
        "export const availableLocales = baseT.getAvailableLocales()",
        "",
        "const syncSnapshot = () => {",
        "  const snapshot = baseT.getSnapshot()",
        "  snapshotSignal.value = snapshot",
        "  localeSignal.value = snapshot.locale",
        "  versionSignal.value = snapshot.version",
        "}",
        "",
        "const unsubscribe = baseT.subscribe(syncSnapshot)",
        "",
        "if (import.meta.hot) {",
        "  import.meta.hot.dispose(() => {",
        "    unsubscribe()",
        "  })",
        "}",
        "",
        "const t = ((message, values) => {",
        "  versionSignal.value",
        "  return withStableKeys(baseT(message, values))",
        "})",
        "t.plural = (variable, forms, values) => {",
        "  versionSignal.value",
        "  return withStableKeys(baseT.plural(variable, forms, values))",
        "}",
        "t.select = (variable, forms, values) => {",
        "  versionSignal.value",
        "  return withStableKeys(baseT.select(variable, forms, values))",
        "}",
        "t.setLocale = baseT.setLocale",
        "t.preload = baseT.preload",
        "t.getLocale = baseT.getLocale",
        "t.getAvailableLocales = baseT.getAvailableLocales",
        "t.subscribe = baseT.subscribe",
        "t.getSnapshot = baseT.getSnapshot",
        "",
        "export { t }",
        "export default t",
        "",
      ].join("\n");
    }

    if (adapter === "preact") {
      return [
        'import { useSyncExternalStore } from "preact/hooks"',
        'import { t } from "virtual:i18n"',
        "",
        "export { t }",
        "",
        "export function useI18n() {",
        "  const snapshot = useSyncExternalStore(t.subscribe, t.getSnapshot, t.getSnapshot)",
        "  return {",
        "    t,",
        "    locale: snapshot.locale,",
        "    version: snapshot.version,",
        "    setLocale: t.setLocale,",
        "    preload: t.preload,",
        "    availableLocales: t.getAvailableLocales(),",
        "  }",
        "}",
        "",
      ].join("\n");
    }

    if (adapter === "vue") {
      return [
        'import { computed, onScopeDispose, shallowRef } from "vue"',
        'import { t } from "virtual:i18n"',
        "",
        "export { t }",
        "",
        "export function useI18n() {",
        "  const snapshot = shallowRef(t.getSnapshot())",
        "  const unsubscribe = t.subscribe(() => {",
        "    snapshot.value = t.getSnapshot()",
        "  })",
        "  onScopeDispose(unsubscribe)",
        "",
        "  return {",
        "    t,",
        "    locale: computed(() => snapshot.value.locale),",
        "    version: computed(() => snapshot.value.version),",
        "    setLocale: t.setLocale,",
        "    preload: t.preload,",
        "    availableLocales: t.getAvailableLocales(),",
        "  }",
        "}",
        "",
      ].join("\n");
    }

    if (adapter === "svelte") {
      return [
        'import { derived, readable } from "svelte/store"',
        'import { t } from "virtual:i18n"',
        "",
        "export { t }",
        "",
        "export const i18nSnapshot = readable(t.getSnapshot(), (set) => {",
        "  const unsubscribe = t.subscribe(() => {",
        "    set(t.getSnapshot())",
        "  })",
        "  return unsubscribe",
        "})",
        "",
        "export const locale = derived(i18nSnapshot, (snapshot) => snapshot.locale)",
        "export const version = derived(i18nSnapshot, (snapshot) => snapshot.version)",
        "export const setLocale = t.setLocale",
        "export const preload = t.preload",
        "export const getAvailableLocales = t.getAvailableLocales",
        "",
      ].join("\n");
    }

    return [
      'import { createSignal, onCleanup } from "solid-js"',
      'import { t } from "virtual:i18n"',
      "",
      "export { t }",
      "",
      "export function useI18n() {",
      "  const [snapshot, setSnapshot] = createSignal(t.getSnapshot())",
      "  const unsubscribe = t.subscribe(() => {",
      "    setSnapshot(t.getSnapshot())",
      "  })",
      "  onCleanup(unsubscribe)",
      "",
      "  return {",
      "    t,",
      "    locale: () => snapshot().locale,",
      "    version: () => snapshot().version,",
      "    setLocale: t.setLocale,",
      "    preload: t.preload,",
      "    availableLocales: t.getAvailableLocales(),",
      "  }",
      "}",
      "",
    ].join("\n");
  };

  return {
    name: "vite-plugin-extracted-i18n",
    async resolveId(source) {
      if (source === VIRTUAL_PUBLIC_ID) {
        return VIRTUAL_INTERNAL_ID;
      }

      for (const adapter of ADAPTERS) {
        if (source === adapterPublicId(adapter)) {
          return adapterInternalId(adapter);
        }
      }

      return null;
    },
    async load(id) {
      if (id === VIRTUAL_INTERNAL_ID) {
        return await createVirtualModuleCode();
      }

      for (const adapter of ADAPTERS) {
        if (id === adapterInternalId(adapter)) {
          return createAdapterModuleCode(adapter);
        }
      }

      return null;
    },
    configResolved(resolvedConfig) {
      config = resolvedConfig;
      rootDirectory = config.root;
      localesDirectory = path.resolve(rootDirectory, options.localesDir);
      metaFilePath = path.join(localesDirectory, META_FILENAME);
      setupIncludeMatchers();
    },
    async buildStart() {
      if (config.command === "build") {
        await runSync(requestSyncVersion());
      }
    },
    configureServer(server) {
      devServer = server;
      setupWatchers(server);
      scheduleSync();
    },
    async handleHotUpdate(ctx) {
      const absolutePath = path.resolve(ctx.file);

      if (!isLocaleFile(absolutePath)) {
        return;
      }

      if (wasRecentlyWritten(absolutePath)) {
        return;
      }

      const locale = localeFromPath(absolutePath);

      try {
        const raw = await ctx.read();
        const parsed = JSON.parse(raw) as unknown;
        const record = toRecord(parsed);

        if (!record) {
          return;
        }

        ctx.server.ws.send({
          type: "custom",
          event: LOCALE_UPDATE_EVENT,
          data: {
            locale,
            messages: record,
          },
        });
      } catch {
        // Ignore invalid JSON while user is editing.
      }
    },
  };
}
