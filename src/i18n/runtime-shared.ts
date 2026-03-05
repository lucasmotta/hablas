import { messageToKey } from './message-key'

const PLACEHOLDER_REGEX = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g

type Listener = () => void

export type PrimitiveValue = string | number | boolean | null | undefined | Date

export type InterpolationValue = PrimitiveValue | ((value: string) => unknown)

type InterpolationValueFor<JSX extends boolean> = JSX extends false
  ? PrimitiveValue
  : InterpolationValue

export type PlaceholderNames<Message extends string> =
  Message extends `${string}{${infer Placeholder}}${infer Rest}`
    ? Placeholder | PlaceholderNames<Rest>
    : never

type ValuesForMessage<Message extends string, JSX extends boolean> = {
  [K in PlaceholderNames<Message>]: InterpolationValueFor<JSX>
}

type ValuesArg<Message extends string, JSX extends boolean> =
  [PlaceholderNames<Message>] extends [never]
    ? [values?: Record<string, InterpolationValueFor<JSX>>]
    : [values: ValuesForMessage<Message, JSX>]

type TranslatorReturn<JSX extends boolean> = JSX extends false ? string : string | unknown

export interface TranslatorSnapshot {
  locale: string
  version: number
}

export interface VirtualTranslator<JSX extends boolean = false> {
  <const Message extends string>(
    message: Message,
    ...args: ValuesArg<Message, JSX>
  ): TranslatorReturn<JSX>
  setLocale(locale: string): Promise<void>
  preload(locale: string): Promise<void>
  getLocale(): string
  getAvailableLocales(): string[]
  subscribe(listener: Listener): () => void
  getSnapshot(): TranslatorSnapshot
}

export interface CreateVirtualTranslatorConfig<JSX extends boolean> {
  initialLocale: string
  sourceLocale: string
  availableLocales: string[]
  jsx: JSX
  initialMessages: Record<string, string>
  loadLocale(locale: string): Promise<Record<string, string>>
}

export interface VirtualTranslatorController<JSX extends boolean = false> {
  t: VirtualTranslator<JSX>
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

function formatAsString(
  template: string,
  values: Record<string, InterpolationValue>,
): string {
  const normalizedValues: Record<string, string> = {}

  for (const [placeholder, value] of Object.entries(values)) {
    if (typeof value === 'function') {
      throw new Error(
        `Function interpolation is disabled. Enable jsx mode to use formatter for "${placeholder}".`,
      )
    }

    normalizedValues[placeholder] = primitiveToString(value)
  }

  return template.replace(PLACEHOLDER_REGEX, (_match, placeholder: string) => {
    if (placeholder in normalizedValues) {
      return normalizedValues[placeholder] ?? ''
    }

    return `{${placeholder}}`
  })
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

export function createVirtualTranslatorController<JSX extends boolean>(
  config: CreateVirtualTranslatorConfig<JSX>,
): VirtualTranslatorController<JSX> {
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
    ...args: ValuesArg<Message, JSX>
  ): TranslatorReturn<JSX> => {
    const values = args[0] as Record<string, InterpolationValue> | undefined
    const template = getTemplate(message)

    if (!values || Object.keys(values).length === 0) {
      return template as TranslatorReturn<JSX>
    }

    if (config.jsx) {
      return formatAsRichValue(template, values) as TranslatorReturn<JSX>
    }

    return formatAsString(template, values) as TranslatorReturn<JSX>
  }) as VirtualTranslator<JSX>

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
