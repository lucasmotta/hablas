import { messageToKey } from './message-key'
import { buildIcuMessage, parseIcuExpression } from './icu'

const PLACEHOLDER_REGEX = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g

type Listener = () => void

export type PrimitiveValue = string | number | boolean | null | undefined | Date

export type InterpolationValue = PrimitiveValue | ((value: string) => unknown)

export type PlaceholderNames<Message extends string> =
  Message extends `${string}{${infer Placeholder}}${infer Rest}`
    ? Placeholder | PlaceholderNames<Rest>
    : never

type ValuesForMessage<Message extends string> = {
  [K in PlaceholderNames<Message>]: InterpolationValue
}

type ValuesArg<Message extends string> =
  [PlaceholderNames<Message>] extends [never]
    ? [values?: Record<string, InterpolationValue>]
    : [values: ValuesForMessage<Message>]

type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other'
type ExactPluralSelector = `=${number}`
type StrictPluralKey = PluralCategory | ExactPluralSelector
type PluralForms = Partial<Record<PluralCategory | ExactPluralSelector, string>> & {
  other: string
}
type NoExtraPluralKeys<T extends Record<string, string | undefined>> = T & Record<
  Exclude<keyof T, StrictPluralKey>,
  never
>

type BranchMessages<Forms extends Record<string, string | undefined>> = NonNullable<
  Forms[keyof Forms]
>

type IcuValuesForForms<
  Variable extends string,
  Forms extends Record<string, string | undefined>,
> = {
  [K in Exclude<PlaceholderNames<BranchMessages<Forms>>, Variable>]: InterpolationValue
}

type PluralValues<
  Variable extends string,
  Forms extends Record<string, string | undefined>,
> = {
  [K in Variable]: number
} & IcuValuesForForms<Variable, Forms>

type SelectValues<
  Variable extends string,
  Forms extends Record<string, string | undefined>,
> = {
  [K in Variable]: PrimitiveValue
} & IcuValuesForForms<Variable, Forms>

type TranslatorReturn = string | unknown

export interface TranslatorSnapshot {
  locale: string
  version: number
}

export interface VirtualTranslator {
  <const Message extends string>(
    message: Message,
    ...args: ValuesArg<Message>
  ): TranslatorReturn
  plural<const Variable extends string, const Forms extends PluralForms>(
    variable: Variable,
    forms: NoExtraPluralKeys<Forms>,
    values: PluralValues<Variable, Forms>,
  ): TranslatorReturn
  select<const Variable extends string, const Forms extends Record<string, string>>(
    variable: Variable,
    forms: Forms & { other: string },
    values: SelectValues<Variable, Forms>,
  ): TranslatorReturn
  setLocale(locale: string): Promise<void>
  preload(locale: string): Promise<void>
  getLocale(): string
  getAvailableLocales(): string[]
  subscribe(listener: Listener): () => void
  getSnapshot(): TranslatorSnapshot
}

export interface CreateVirtualTranslatorConfig {
  initialLocale: string
  sourceLocale: string
  availableLocales: string[]
  initialMessages: Record<string, string>
  loadLocale(locale: string): Promise<Record<string, string>>
}

export interface VirtualTranslatorController {
  t: VirtualTranslator
  applyLocalePatch(locale: string, messages: Record<string, unknown>): void
}

function primitiveToString(value: PrimitiveValue): string {
  if (value instanceof Date) {
    return value.toISOString()
  }

  if (value === null || value === undefined) {
    return ''
  }

  return String(value)
}

function normalizeMessages(messages: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(messages).map(([key, value]) => [key, String(value ?? '')]),
  )
}

function hasUsableTranslation(value: string | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function normalizeIcuForms(forms: Record<string, string | undefined>): Record<string, string> {
  const normalized: Record<string, string> = {}

  for (const [selector, value] of Object.entries(forms)) {
    if (typeof value !== 'string') {
      continue
    }

    normalized[selector] = value
  }

  return normalized
}

function readBalancedBraces(source: string, start: number): { end: number } | null {
  if (source[start] !== '{') {
    return null
  }

  let depth = 0

  for (let index = start; index < source.length; index += 1) {
    const char = source[index]
    if (char === '{') {
      depth += 1
      continue
    }

    if (char === '}') {
      depth -= 1
      if (depth === 0) {
        return { end: index }
      }
    }
  }

  return null
}

function resolveIcuTemplate(
  template: string,
  values: Record<string, InterpolationValue>,
  locale: string,
): string {
  let index = 0
  let result = ''

  while (index < template.length) {
    const braceIndex = template.indexOf('{', index)
    if (braceIndex === -1) {
      result += template.slice(index)
      break
    }

    result += template.slice(index, braceIndex)
    const range = readBalancedBraces(template, braceIndex)

    if (!range) {
      result += template.slice(braceIndex)
      break
    }

    const content = template.slice(braceIndex + 1, range.end)
    const parsed = parseIcuExpression(content)

    if (!parsed) {
      result += `{${content}}`
      index = range.end + 1
      continue
    }

    const variableValue = values[parsed.variable]
    const selectedBranch = (() => {
      if (parsed.kind === 'select') {
        const selector = String(variableValue ?? '')
        return parsed.forms[selector] ?? parsed.forms.other
      }

      const numericValue = typeof variableValue === 'number' ? variableValue : Number(variableValue)

      if (Number.isFinite(numericValue)) {
        const exactSelector = `=${numericValue}`
        if (exactSelector in parsed.forms) {
          return parsed.forms[exactSelector]
        }

        const pluralCategory = new Intl.PluralRules(locale).select(numericValue)
        const categorySelector =
          pluralCategory in parsed.forms ? pluralCategory : 'other'
        const rawBranch = parsed.forms[categorySelector]
        if (!rawBranch) {
          return parsed.forms.other
        }

        return rawBranch.replace(/#/g, String(numericValue))
      }

      return parsed.forms.other
    })()

    result += resolveIcuTemplate(selectedBranch ?? '', values, locale)
    index = range.end + 1
  }

  return result
}

function formatAsRichValue(
  template: string,
  values: Record<string, InterpolationValue>,
): string | unknown {
  const chunks: Array<string | unknown> = []
  let lastIndex = 0

  for (const match of template.matchAll(PLACEHOLDER_REGEX)) {
    const [token, placeholder] = match
    const index = match.index ?? 0

    if (index > lastIndex) {
      chunks.push(template.slice(lastIndex, index))
    }

    const value = values[placeholder]

    if (typeof value === 'function') {
      chunks.push(value(placeholder))
    } else if (value === undefined) {
      chunks.push(token)
    } else {
      chunks.push(primitiveToString(value))
    }

    lastIndex = index + token.length
  }

  if (lastIndex < template.length) {
    chunks.push(template.slice(lastIndex))
  }

  if (chunks.every((chunk) => typeof chunk === 'string')) {
    return chunks.join('')
  }

  if (chunks.length === 1) {
    return chunks[0]
  }

  return chunks
}

export function createVirtualTranslatorController(
  config: CreateVirtualTranslatorConfig,
): VirtualTranslatorController {
  const knownLocales = [...new Set(config.availableLocales)]
  if (!knownLocales.includes(config.sourceLocale)) {
    knownLocales.push(config.sourceLocale)
  }

  const localeSet = new Set(knownLocales)
  const dictionaries = new Map<string, Record<string, string>>([
    [config.sourceLocale, normalizeMessages(config.initialMessages)],
  ])
  const pendingLoads = new Map<string, Promise<void>>()
  const listeners = new Set<Listener>()

  let currentLocale = localeSet.has(config.initialLocale)
    ? config.initialLocale
    : config.sourceLocale
  let version = 0
  let snapshot: TranslatorSnapshot = { locale: currentLocale, version }

  const notify = (): void => {
    for (const listener of listeners) {
      listener()
    }
  }

  const updateSnapshot = (): void => {
    snapshot = {
      locale: currentLocale,
      version,
    }
  }

  const loadLocale = async (locale: string): Promise<void> => {
    if (!localeSet.has(locale)) {
      throw new Error(`Unknown locale: ${locale}`)
    }

    if (dictionaries.has(locale)) {
      return
    }

    const inFlight = pendingLoads.get(locale)
    if (inFlight) {
      await inFlight
      return
    }

    const task = (async () => {
      const loaded = await config.loadLocale(locale)
      dictionaries.set(locale, normalizeMessages(loaded))
    })()

    pendingLoads.set(locale, task)

    try {
      await task
    } finally {
      pendingLoads.delete(locale)
    }
  }

  const setLocale = async (locale: string): Promise<void> => {
    if (locale === currentLocale && dictionaries.has(locale)) {
      return
    }

    await loadLocale(locale)

    if (locale !== currentLocale) {
      currentLocale = locale
      version += 1
      updateSnapshot()
      notify()
    }
  }

  const preload = async (locale: string): Promise<void> => {
    await loadLocale(locale)
  }

  const getTemplate = (message: string): string => {
    const key = messageToKey(message)
    const activeDictionary = dictionaries.get(currentLocale)
    const sourceDictionary = dictionaries.get(config.sourceLocale)

    const activeTranslation = activeDictionary?.[key]
    if (hasUsableTranslation(activeTranslation)) {
      return activeTranslation
    }

    const sourceTranslation = sourceDictionary?.[key]
    if (hasUsableTranslation(sourceTranslation)) {
      return sourceTranslation
    }

    return message
  }

  const translate = (
    message: string,
    values?: Record<string, InterpolationValue>,
  ): TranslatorReturn => {
    const template = getTemplate(message)
    const resolvedTemplate = values
      ? resolveIcuTemplate(template, values, currentLocale)
      : template

    if (!values || Object.keys(values).length === 0) {
      return resolvedTemplate as TranslatorReturn
    }

    return formatAsRichValue(resolvedTemplate, values) as TranslatorReturn
  }

  const t = (<const Message extends string>(
    message: Message,
    ...args: ValuesArg<Message>
  ): TranslatorReturn => {
    const values = args[0] as Record<string, InterpolationValue> | undefined
    return translate(message, values)
  }) as VirtualTranslator

  t.plural = (
    variable,
    forms,
    values,
  ): TranslatorReturn =>
    translate(
      buildIcuMessage('plural', variable, normalizeIcuForms(forms)),
      values as Record<string, InterpolationValue>,
    )

  t.select = (
    variable,
    forms,
    values,
  ): TranslatorReturn =>
    translate(
      buildIcuMessage('select', variable, normalizeIcuForms(forms)),
      values as Record<string, InterpolationValue>,
    )

  t.setLocale = setLocale
  t.preload = preload
  t.getLocale = () => currentLocale
  t.getAvailableLocales = () => [...knownLocales]
  t.subscribe = (listener: Listener) => {
    listeners.add(listener)

    return () => {
      listeners.delete(listener)
    }
  }
  t.getSnapshot = () => snapshot

  const applyLocalePatch = (locale: string, messages: Record<string, unknown>): void => {
    if (!localeSet.has(locale)) {
      return
    }

    dictionaries.set(locale, normalizeMessages(messages))

    if (locale === currentLocale) {
      version += 1
      updateSnapshot()
      notify()
    }
  }

  return {
    t,
    applyLocalePatch,
  }
}
