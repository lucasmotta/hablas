
import "./virtual-i18n"
export { AutoTranslateConfig, ExtractedI18nOptions, extractedI18nPlugin } from './vite';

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

export { applyPlaceholders, buildIcuMessage, extractPlaceholders, messageToKey, parseIcuExpression };
export type { IcuForms, IcuKind, ParsedIcuExpression };
