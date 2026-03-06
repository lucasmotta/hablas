const ICU_VARIABLE_REGEX = /^[A-Za-z_][A-Za-z0-9_]*$/;

export type IcuKind = "plural" | "select";

export type IcuForms = Record<string, string>;

const ALLOWED_PLURAL_CATEGORIES = new Set([
  "zero",
  "one",
  "two",
  "few",
  "many",
  "other",
]);

export interface ParsedIcuExpression {
  kind: IcuKind;
  variable: string;
  forms: IcuForms;
}

function isOtherSelector(selector: string): boolean {
  return selector === "other";
}

function isExactPluralSelector(selector: string): boolean {
  if (!selector.startsWith("=")) {
    return false;
  }

  const numeric = Number(selector.slice(1));
  return Number.isFinite(numeric);
}

function isAllowedPluralSelector(selector: string): boolean {
  return ALLOWED_PLURAL_CATEGORIES.has(selector) || isExactPluralSelector(selector);
}

function compareSelectors(left: string, right: string): number {
  if (isOtherSelector(left) && !isOtherSelector(right)) {
    return 1;
  }

  if (!isOtherSelector(left) && isOtherSelector(right)) {
    return -1;
  }

  return left.localeCompare(right);
}

function readBalancedBraces(source: string, start: number): { end: number } | null {
  if (source[start] !== "{") {
    return null;
  }

  let depth = 0;
  for (let index = start; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") {
      depth += 1;
      continue;
    }

    if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return { end: index };
      }
    }
  }

  return null;
}

function skipWhitespace(source: string, start: number): number {
  let index = start;
  while (index < source.length && /\s/.test(source[index] ?? "")) {
    index += 1;
  }
  return index;
}

function parseSelectors(
  body: string,
  start: number,
): { selectors: IcuForms; nextIndex: number } | null {
  let index = start;
  const selectors: IcuForms = {};

  while (index < body.length) {
    index = skipWhitespace(body, index);
    if (index >= body.length) {
      break;
    }

    const selectorStart = index;
    while (index < body.length) {
      const char = body[index];
      if (!char || /\s/.test(char) || char === "{") {
        break;
      }
      index += 1;
    }

    const selector = body.slice(selectorStart, index).trim();
    if (!selector) {
      return null;
    }

    index = skipWhitespace(body, index);
    if (body[index] !== "{") {
      return null;
    }

    const range = readBalancedBraces(body, index);
    if (!range) {
      return null;
    }

    selectors[selector] = body.slice(index + 1, range.end);
    index = range.end + 1;
  }

  return {
    selectors,
    nextIndex: index,
  };
}

export function parseIcuExpression(content: string): ParsedIcuExpression | null {
  const firstComma = content.indexOf(",");
  if (firstComma === -1) {
    return null;
  }

  const variable = content.slice(0, firstComma).trim();
  if (!ICU_VARIABLE_REGEX.test(variable)) {
    return null;
  }

  const afterVariable = content.slice(firstComma + 1);
  const secondCommaOffset = afterVariable.indexOf(",");
  if (secondCommaOffset === -1) {
    return null;
  }

  const kindRaw = afterVariable.slice(0, secondCommaOffset).trim();
  if (kindRaw !== "plural" && kindRaw !== "select") {
    return null;
  }

  const selectorsStart = firstComma + 1 + secondCommaOffset + 1;
  const parsed = parseSelectors(content, selectorsStart);
  if (!parsed) {
    return null;
  }

  const remaining = content.slice(parsed.nextIndex).trim();
  if (remaining.length > 0) {
    return null;
  }

  if (!("other" in parsed.selectors)) {
    return null;
  }

  return {
    kind: kindRaw,
    variable,
    forms: parsed.selectors,
  };
}

export function buildIcuMessage(kind: IcuKind, variable: string, forms: IcuForms): string {
  const trimmedVariable = variable.trim();
  if (!ICU_VARIABLE_REGEX.test(trimmedVariable)) {
    throw new Error(`Invalid ICU variable name: "${variable}"`);
  }

  const normalizedEntries = Object.entries(forms)
    .map(([selector, value]) => [selector.trim(), value] as const)
    .filter(([selector]) => selector.length > 0)
    .sort(([left], [right]) => compareSelectors(left, right));

  if (!normalizedEntries.some(([selector]) => selector === "other")) {
    throw new Error(`Missing required ICU "${kind}" selector: "other"`);
  }

  if (kind === "plural") {
    for (const [selector] of normalizedEntries) {
      if (!isAllowedPluralSelector(selector)) {
        throw new Error(
          `Invalid ICU plural selector "${selector}". Allowed: zero, one, two, few, many, other, or =<number>.`,
        );
      }
    }
  }

  const body = normalizedEntries
    .map(([selector, value]) => `${selector} {${String(value)}}`)
    .join(" ");

  return `{${trimmedVariable}, ${kind}, ${body}}`;
}
