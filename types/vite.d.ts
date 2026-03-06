
import "./virtual-i18n"
import { Plugin } from 'vite';

interface AutoTranslateConfig {
    /** Vercel AI Gateway API key used by AI SDK requests. */
    aiGatewayApiKey: string;
    /**
     * AI Gateway model identifier.
     *
     * Example: `openai/gpt-4.1-mini`.
     */
    aiModel: string;
}
type AutoTranslateOption = false | AutoTranslateConfig;
interface ExtractedI18nOptions {
    /**
     * Directory that stores locale files and metadata sidecar.
     *
     * @default 'locales'
     */
    localesDir?: string;
    /**
     * Source locale code used as extraction source of truth.
     *
     * @default 'en'
     */
    sourceLocale?: string;
    /**
     * Initial runtime locale used by `virtual:i18n`.
     *
     * Falls back to `sourceLocale` when missing or unavailable.
     *
     * @default sourceLocale
     */
    defaultLocale?: string;
    /**
     * Glob patterns used to scan source files for translation calls.
     *
     * @default DEFAULT_INCLUDE
     */
    include?: string[];
    /**
     * Removes keys from locale files when no longer present in extracted source.
     *
     * @default true
     */
    removeUnused?: boolean;
    /**
     * Enables AI auto-translation.
     *
     * - `false`: disabled.
     * - `{ aiGatewayApiKey, aiModel }`: enabled with explicit credentials/model.
     *
     * @default false
     */
    autoTranslate?: AutoTranslateOption;
    /**
     * Comment tag used to extract descriptions from leading comments.
     *
     * Example: `/* i18n: Save button label *\/`
     *
     * @default 'i18n'
     */
    descriptionTag?: string;
    /**
     * Debounce delay for watch-triggered sync runs.
     *
     * @default 120
     */
    debounceMs?: number;
    /**
     * Enables human-friendly sync and AI workflow logs.
     *
     * @default false
     */
    verbose?: boolean;
}
/**
 * Vite plugin that:
 *
 * - extracts literal-first `t(...)`, `t.plural(...)`, and `t.select(...)` messages
 * - syncs locale JSON files on startup and watch events
 * - emits virtual runtime modules (`virtual:i18n` and framework adapters)
 * - optionally auto-translates empty target-locale values via AI SDK
 */
declare function extractedI18nPlugin(userOptions?: ExtractedI18nOptions): Plugin;

export { extractedI18nPlugin };
export type { AutoTranslateConfig, ExtractedI18nOptions };
