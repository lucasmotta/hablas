export {
  createVirtualTranslatorController,
  type VirtualTranslator,
  type VirtualTranslatorController,
  type TranslatorSnapshot,
  type CreateVirtualTranslatorConfig,
  type PrimitiveValue,
  type InterpolationValue,
  type PlaceholderNames,
} from "./runtime-shared"

export { messageToKey, extractPlaceholders, applyPlaceholders } from "./message-key"
export {
  buildIcuMessage,
  parseIcuExpression,
  type IcuKind,
  type IcuForms,
  type ParsedIcuExpression,
} from "./icu"
