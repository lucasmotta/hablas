export { extractedI18nPlugin } from "./vite"
export type { ExtractedI18nOptions, AutoTranslateConfig } from "./vite"

export { messageToKey, extractPlaceholders, applyPlaceholders } from "./runtime/message-key"

export {
  buildIcuMessage,
  parseIcuExpression,
  type IcuKind,
  type IcuForms,
  type ParsedIcuExpression,
} from "./runtime/icu"
