declare module 'virtual:i18n' {
  type PrimitiveValue = string | number | boolean | null | undefined | Date
  type InterpolationValue = PrimitiveValue | ((value: string) => string)

  type PlaceholderNames<Message extends string> =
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
  type PluralForms = Partial<
    Record<PluralCategory | ExactPluralSelector, string>
  > & {
    other: string
  }
  type NoExtraPluralKeys<T extends Record<string, string | undefined>> = T &
    Record<Exclude<keyof T, StrictPluralKey>, never>

  type BranchMessages<Forms extends Record<string, string | undefined>> =
    NonNullable<Forms[keyof Forms]>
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

  interface Snapshot {
    locale: string
    version: number
  }

  export interface Translator {
    <const Message extends string>(
      message: Message,
      ...args: ValuesArg<Message>
    ): string
    plural<const Variable extends string, const Forms extends PluralForms>(
      variable: Variable,
      forms: NoExtraPluralKeys<Forms>,
      values: PluralValues<Variable, Forms>,
    ): string
    select<const Variable extends string, const Forms extends Record<string, string>>(
      variable: Variable,
      forms: Forms & { other: string },
      values: SelectValues<Variable, Forms>,
    ): string
    setLocale(locale: string): Promise<void>
    preload(locale: string): Promise<void>
    getLocale(): string
    getAvailableLocales(): string[]
    subscribe(listener: () => void): () => void
    getSnapshot(): Snapshot
  }

  export const t: Translator
  export default t
}

declare module 'virtual:i18n/react' {
  import type { ReactNode } from 'react'
  import type { Translator } from 'virtual:i18n'

  type PrimitiveValue = string | number | boolean | null | undefined | Date
  type InterpolationValue = PrimitiveValue | ((value: string) => ReactNode)

  type PlaceholderNames<Message extends string> =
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
  type PluralForms = Partial<
    Record<PluralCategory | ExactPluralSelector, string>
  > & {
    other: string
  }
  type NoExtraPluralKeys<T extends Record<string, string | undefined>> = T &
    Record<Exclude<keyof T, StrictPluralKey>, never>

  type BranchMessages<Forms extends Record<string, string | undefined>> =
    NonNullable<Forms[keyof Forms]>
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

  interface ReactTranslator {
    <const Message extends string>(
      message: Message,
      ...args: ValuesArg<Message>
    ): ReactNode
    plural<const Variable extends string, const Forms extends PluralForms>(
      variable: Variable,
      forms: NoExtraPluralKeys<Forms>,
      values: PluralValues<Variable, Forms>,
    ): ReactNode
    select<const Variable extends string, const Forms extends Record<string, string>>(
      variable: Variable,
      forms: Forms & { other: string },
      values: SelectValues<Variable, Forms>,
    ): ReactNode
    setLocale(locale: string): Promise<void>
    preload(locale: string): Promise<void>
    getLocale(): string
    getAvailableLocales(): string[]
    subscribe(listener: () => void): () => void
    getSnapshot(): { locale: string; version: number }
  }

  interface ReactI18nState {
    t: ReactTranslator
    locale: string
    version: number
    setLocale(locale: string): Promise<void>
    preload(locale: string): Promise<void>
    availableLocales: string[]
  }

  export function useI18n(): ReactI18nState
  export const t: ReactTranslator
  export type { Translator }
}

declare module 'virtual:i18n/react-signals' {
  import type { ReactNode } from 'react'
  import type { Translator } from 'virtual:i18n'

  interface SignalLike<T> {
    value: T
  }

  type PrimitiveValue = string | number | boolean | null | undefined | Date
  type InterpolationValue = PrimitiveValue | ((value: string) => ReactNode)

  type PlaceholderNames<Message extends string> =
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
  type PluralForms = Partial<
    Record<PluralCategory | ExactPluralSelector, string>
  > & {
    other: string
  }
  type NoExtraPluralKeys<T extends Record<string, string | undefined>> = T &
    Record<Exclude<keyof T, StrictPluralKey>, never>

  type BranchMessages<Forms extends Record<string, string | undefined>> =
    NonNullable<Forms[keyof Forms]>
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

  interface ReactSignalsTranslator {
    <const Message extends string>(
      message: Message,
      ...args: ValuesArg<Message>
    ): ReactNode
    plural<const Variable extends string, const Forms extends PluralForms>(
      variable: Variable,
      forms: NoExtraPluralKeys<Forms>,
      values: PluralValues<Variable, Forms>,
    ): ReactNode
    select<const Variable extends string, const Forms extends Record<string, string>>(
      variable: Variable,
      forms: Forms & { other: string },
      values: SelectValues<Variable, Forms>,
    ): ReactNode
    setLocale(locale: string): Promise<void>
    preload(locale: string): Promise<void>
    getLocale(): string
    getAvailableLocales(): string[]
    subscribe(listener: () => void): () => void
    getSnapshot(): { locale: string; version: number }
  }

  export const t: ReactSignalsTranslator
  export const snapshotSignal: SignalLike<{ locale: string; version: number }>
  export const localeSignal: SignalLike<string>
  export const versionSignal: SignalLike<number>
  export const availableLocales: string[]
  export default t
  export type { Translator }
}

declare module 'virtual:i18n/preact' {
  import type { Translator } from 'virtual:i18n'

  interface PreactI18nState {
    t: Translator
    locale: string
    version: number
    setLocale(locale: string): Promise<void>
    preload(locale: string): Promise<void>
    availableLocales: string[]
  }

  export function useI18n(): PreactI18nState
  export { t } from 'virtual:i18n'
}

declare module 'virtual:i18n/vue' {
  import type { Translator } from 'virtual:i18n'

  interface VueI18nState {
    t: Translator
    locale: { value: string }
    version: { value: number }
    setLocale(locale: string): Promise<void>
    preload(locale: string): Promise<void>
    availableLocales: string[]
  }

  export function useI18n(): VueI18nState
  export { t } from 'virtual:i18n'
}

declare module 'virtual:i18n/svelte' {
  import type { Translator } from 'virtual:i18n'

  interface Snapshot {
    locale: string
    version: number
  }

  interface Readable<T> {
    subscribe(run: (value: T) => void): () => void
  }

  export const t: Translator
  export const i18nSnapshot: Readable<Snapshot>
  export const locale: Readable<string>
  export const version: Readable<number>
  export function setLocale(locale: string): Promise<void>
  export function preload(locale: string): Promise<void>
  export function getAvailableLocales(): string[]
}

declare module 'virtual:i18n/solid' {
  import type { Translator } from 'virtual:i18n'

  interface SolidI18nState {
    t: Translator
    locale: () => string
    version: () => number
    setLocale(locale: string): Promise<void>
    preload(locale: string): Promise<void>
    availableLocales: string[]
  }

  export function useI18n(): SolidI18nState
  export { t } from 'virtual:i18n'
}
