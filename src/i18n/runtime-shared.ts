import { messageToKey } from './message-key'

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

  const t = (<const Message extends string>(
    message: Message,
    ...args: ValuesArg<Message>
  ): TranslatorReturn => {
    const values = args[0] as Record<string, InterpolationValue> | undefined
    const template = getTemplate(message)

    if (!values || Object.keys(values).length === 0) {
      return template as TranslatorReturn
    }

    return formatAsRichValue(template, values) as TranslatorReturn
  }) as VirtualTranslator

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
