import { createGateway } from "@ai-sdk/gateway";
import { generateObject } from "ai";
import { z } from "zod";

const PLACEHOLDER_REGEX = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

export type AutoTranslateSkipReason = "placeholder-mismatch" | "missing-output";

export interface AutoTranslateItemInput {
  key: string;
  sourceMessage: string;
  description?: string;
  placeholders: string[];
}

export interface AutoTranslateBatchInput {
  sourceLocale: string;
  targetLocale: string;
  aiGatewayApiKey: string;
  aiModel: string;
  items: AutoTranslateItemInput[];
}

export interface AutoTranslateSkip {
  key: string;
  reason: AutoTranslateSkipReason;
}

export interface AutoTranslateBatchResult {
  translations: Map<string, string>;
  skipped: AutoTranslateSkip[];
}

const TRANSLATION_SCHEMA = z.object({
  translations: z.array(
    z.object({
      key: z.string(),
      message: z.string(),
    }),
  ),
});

function extractPlaceholderSet(message: string): Set<string> {
  const placeholders = new Set<string>();

  for (const match of message.matchAll(PLACEHOLDER_REGEX)) {
    const [, placeholder] = match;
    if (placeholder) {
      placeholders.add(placeholder);
    }
  }

  return placeholders;
}

function placeholdersMatch(expected: string[], message: string): boolean {
  const expectedSet = new Set(expected);
  const actualSet = extractPlaceholderSet(message);

  if (expectedSet.size !== actualSet.size) {
    return false;
  }

  for (const placeholder of expectedSet) {
    if (!actualSet.has(placeholder)) {
      return false;
    }
  }

  return true;
}

function buildPrompt(input: AutoTranslateBatchInput): string {
  const payload = input.items.map((item) => ({
    key: item.key,
    sourceMessage: item.sourceMessage,
    description: item.description ?? "",
    placeholders: item.placeholders,
  }));

  return [
    `Translate each sourceMessage from locale "${input.sourceLocale}" to locale "${input.targetLocale}".`,
    "Context: these strings are primarily used in UI applications and websites (buttons, labels, tooltips, form text, and navigation).",
    "Return one translation per provided key.",
    "Keep placeholder tokens unchanged, including braces and names (example: {name}, {count}).",
    "Do not add or remove placeholders.",
    "Preserve the original tone, intent, and level of formality as closely as possible.",
    "Preserve punctuation and natural casing.",
    "",
    "Input items:",
    JSON.stringify(payload, null, 2),
  ].join("\n");
}

export async function translateLocaleBatch(
  input: AutoTranslateBatchInput,
): Promise<AutoTranslateBatchResult> {
  const gatewayProvider = createGateway({
    apiKey: input.aiGatewayApiKey,
  });

  const { object } = await generateObject({
    model: gatewayProvider(input.aiModel),
    schema: TRANSLATION_SCHEMA,
    prompt: buildPrompt(input),
  });

  const expectedByKey = new Map(input.items.map((item) => [item.key, item]));
  const translations = new Map<string, string>();
  const skipped: AutoTranslateSkip[] = [];
  const skippedKeys = new Set<string>();

  for (const entry of object.translations) {
    const expected = expectedByKey.get(entry.key);
    if (!expected) {
      continue;
    }

    const message = entry.message.trim();
    if (message.length === 0) {
      skipped.push({
        key: entry.key,
        reason: "missing-output",
      });
      skippedKeys.add(entry.key);
      continue;
    }

    if (!placeholdersMatch(expected.placeholders, message)) {
      skipped.push({
        key: entry.key,
        reason: "placeholder-mismatch",
      });
      skippedKeys.add(entry.key);
      continue;
    }

    translations.set(entry.key, message);
  }

  for (const item of input.items) {
    if (translations.has(item.key) || skippedKeys.has(item.key)) {
      continue;
    }

    skipped.push({
      key: item.key,
      reason: "missing-output",
    });
  }

  skipped.sort((left, right) => left.key.localeCompare(right.key));

  return {
    translations,
    skipped,
  };
}
