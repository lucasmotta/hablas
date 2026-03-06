
import "./virtual-i18n"
type Listener = () => void;
type PrimitiveValue = string | number | boolean | null | undefined | Date;
type InterpolationValue = PrimitiveValue | ((value: string) => unknown);
type PlaceholderNames<Message extends string> = Message extends `${string}{${infer Placeholder}}${infer Rest}` ? Placeholder | PlaceholderNames<Rest> : never;
type ValuesForMessage<Message extends string> = {
    [K in PlaceholderNames<Message>]: InterpolationValue;
};
type ValuesArg<Message extends string> = [PlaceholderNames<Message>] extends [never] ? [values?: Record<string, InterpolationValue>] : [values: ValuesForMessage<Message>];
type PluralCategory = "zero" | "one" | "two" | "few" | "many" | "other";
type ExactPluralSelector = `=${number}`;
type StrictPluralKey = PluralCategory | ExactPluralSelector;
type PluralForms = Partial<Record<PluralCategory | ExactPluralSelector, string>> & {
    other: string;
};
type NoExtraPluralKeys<T extends Record<string, string | undefined>> = T & Record<Exclude<keyof T, StrictPluralKey>, never>;
type BranchMessages<Forms extends Record<string, string | undefined>> = NonNullable<Forms[keyof Forms]>;
type IcuValuesForForms<Variable extends string, Forms extends Record<string, string | undefined>> = {
    [K in Exclude<PlaceholderNames<BranchMessages<Forms>>, Variable>]: InterpolationValue;
};
type PluralValues<Variable extends string, Forms extends Record<string, string | undefined>> = {
    [K in Variable]: number;
} & IcuValuesForForms<Variable, Forms>;
type SelectValues<Variable extends string, Forms extends Record<string, string | undefined>> = {
    [K in Variable]: PrimitiveValue;
} & IcuValuesForForms<Variable, Forms>;
type TranslatorReturn = string | unknown;
interface TranslatorSnapshot {
    locale: string;
    version: number;
}
interface VirtualTranslator {
    <const Message extends string>(message: Message, ...args: ValuesArg<Message>): TranslatorReturn;
    plural<const Variable extends string, const Forms extends PluralForms>(variable: Variable, forms: NoExtraPluralKeys<Forms>, values: PluralValues<Variable, Forms>): TranslatorReturn;
    select<const Variable extends string, const Forms extends Record<string, string>>(variable: Variable, forms: Forms & {
        other: string;
    }, values: SelectValues<Variable, Forms>): TranslatorReturn;
    setLocale(locale: string): Promise<void>;
    preload(locale: string): Promise<void>;
    getLocale(): string;
    getAvailableLocales(): string[];
    subscribe(listener: Listener): () => void;
    getSnapshot(): TranslatorSnapshot;
}
interface CreateVirtualTranslatorConfig {
    initialLocale: string;
    sourceLocale: string;
    availableLocales: string[];
    initialMessages: Record<string, string>;
    loadLocale(locale: string): Promise<Record<string, string>>;
}
interface VirtualTranslatorController {
    t: VirtualTranslator;
    applyLocalePatch(locale: string, messages: Record<string, unknown>): void;
}
declare function createVirtualTranslatorController(config: CreateVirtualTranslatorConfig): VirtualTranslatorController;

declare function messageToKey(message: string): string;
declare function extractPlaceholders(message: string): string[];
declare function applyPlaceholders(message: string, values: Record<string, string>): string;

type IcuKind = "plural" | "select";
type IcuForms = Record<string, string>;
interface ParsedIcuExpression {
    kind: IcuKind;
    variable: string;
    forms: IcuForms;
}
declare function parseIcuExpression(content: string): ParsedIcuExpression | null;
declare function buildIcuMessage(kind: IcuKind, variable: string, forms: IcuForms): string;

export { applyPlaceholders, buildIcuMessage, createVirtualTranslatorController, extractPlaceholders, messageToKey, parseIcuExpression };
export type { CreateVirtualTranslatorConfig, IcuForms, IcuKind, InterpolationValue, ParsedIcuExpression, PlaceholderNames, PrimitiveValue, TranslatorSnapshot, VirtualTranslator, VirtualTranslatorController };
