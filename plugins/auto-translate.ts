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
    "",
    "Context:",
    "These strings are used in user interfaces for websites and applications (buttons, labels, tooltips, notifications, counters, and system messages).",
    "The product domain may vary.",
    "",
    "Instructions:",
    "",
    "1. Return one translation per provided key using the same JSON structure.",
    "",
    "2. Preserve the ICU Message Format structure.",
    "   - Keep the plural/select logic intact.",
    "   - Do not remove semantic branches such as =0, one, or other.",
    "   - Plural categories may be adapted or expanded when required by the target locale.",
    "",
    "3. Preserve placeholders exactly as written.",
    "   - Do not rename placeholders.",
    "   - Do not convert {count} to # or vice versa.",
    "   - Do not add or remove placeholders.",
    "",
    "4. Ensure translations are grammatically correct for the target locale, including plural and gender agreement when applicable.",
    "",
    "5. Prefer natural terminology commonly used in software interfaces for the target locale.",
    "",
    "6. If a term is ambiguous (e.g., item), choose a neutral translation that works across many application contexts.",
    "",
    "7. Preserve punctuation, casing, and message intent.",
    "",
    "8. When ICU plural categories can be simplified for the target locale without changing meaning, simplify them.",
    "",
    "9. Adjust plural branches so the resulting message is grammatically correct in the target language.",
    "",
    "10. Use a natural tone typical for software interfaces in the target locale. Avoid overly formal or literary phrasing.",
    "",
    "Input items (JSON):",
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
