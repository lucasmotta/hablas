# Vite Extracted i18n Plugin

This project includes a Vite plugin that extracts literal-first translation calls and exposes a Vite-native consumer runtime via `virtual:i18n`.

## Highlights

- Extracts `t('...')` calls where the first argument is a static string literal.
- Generates deterministic keys using FormatJS-style hashing: `[sha512:contenthash:base64:6]`.
- Syncs `locales/*.json` on startup and on file changes.
- Adds missing keys and removes unused keys.
- Backfills new or empty locale files with empty values (`""`) for non-source locales.
- Exposes a callable virtual runtime (`virtual:i18n`) with async locale switching.
- Lazy-loads non-default locale dictionaries on demand.
- Pushes locale HMR updates to the browser without full reload for regular dictionary edits.
- Exposes adapter modules for React, React Signals, Preact, Vue, Svelte, and Solid.

## Plugin setup

Configured in `vite.config.ts`:

```ts
import { extractedI18nPlugin } from './plugins/extracted-i18n'

extractedI18nPlugin({
  localesDir: 'locales',
  sourceLocale: 'en',
  defaultLocale: 'en',
  include: ['src/**/*.{js,jsx,ts,tsx}'],
  removeUnused: true,
  autoTranslate: false, // or { aiGatewayApiKey, aiModel }
  descriptionTag: 'i18n',
  debounceMs: 120,
  verbose: true,
})
```

## Auto-translation

Enable auto-translation with:

```ts
extractedI18nPlugin({
  // ...
  autoTranslate: {
    aiGatewayApiKey: env.AI_GATEWAY_API_KEY,
    aiModel: env.AI_MODEL,
  },
})
```

`false` is the default and disables auto-translation.

Example with Vite `loadEnv`:

```ts
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')

  return {
    plugins: [
      extractedI18nPlugin({
        // ...
        autoTranslate:
          env.AI_GATEWAY_API_KEY && env.AI_MODEL
            ? {
                aiGatewayApiKey: env.AI_GATEWAY_API_KEY,
                aiModel: env.AI_MODEL,
              }
            : false,
      }),
    ],
  }
})
```

Behavior:

- Runs in dev and build.
- Skips when `CI` is `"true"` or `"1"`.
- Translates all non-source locales.
- On process startup (dev) and on build, scans all locales and fills any empty/missing values.
- Uses changed source keys plus new-locale backfill keys.
- Never overwrites non-empty locale values.
- Uses per-locale chunked requests (120 items per chunk, concurrency 2).
- Enforces placeholder preservation (for example `{name}`).

## Virtual runtime API

```ts
import { t } from 'virtual:i18n'

t('Hello {name}', { name: 'Lucas' })
t.plural(
  'count',
  {
    one: 'You have {count} item',
    other: 'You have {count} items',
  },
  { count: 2 },
)
t.select(
  'role',
  {
    admin: 'Welcome back, admin',
    other: 'Welcome back',
  },
  { role: 'admin' },
)

await t.preload('pt')
await t.setLocale('pt')

const locale = t.getLocale()
const locales = t.getAvailableLocales()

const unsubscribe = t.subscribe(() => {
  console.log('locale changed', t.getSnapshot())
})
unsubscribe()
```

Behavior:

- `t(...)` is synchronous.
- `virtual:i18n` accepts placeholder values as primitives or functions that return strings.
- `t.plural(...)` and `t.select(...)` compile to ICU message format and share the same extraction/lookup pipeline.
- `setLocale` is async and atomic (UI notifications happen after dictionary load + swap).
- Fallback chain is: active locale dictionary -> source locale dictionary -> original message literal.
- On `setLocale` load failure, locale remains unchanged and the promise rejects.

## Adapter modules

Use framework-specific wrappers when you want automatic reactivity:

- `virtual:i18n/react`
- `virtual:i18n/react-signals`
- `virtual:i18n/preact`
- `virtual:i18n/vue`
- `virtual:i18n/svelte`
- `virtual:i18n/solid`

Full adapter documentation: [docs/adapters/README.md](./docs/adapters/README.md)

React example:

```tsx
import { useI18n } from 'virtual:i18n/react'

function Component() {
  const { t, locale, setLocale } = useI18n()

  return (
    <button onClick={() => void setLocale(locale === 'en' ? 'fr' : 'en')}>
      {t('Switch locale')}
    </button>
  )
}
```

React Signals (no hook) example:

```tsx
import { availableLocales, localeSignal, t } from 'virtual:i18n/react-signals'

function Component() {
  const locale = localeSignal.value

  return (
    <>
      <p>{t('Current locale: {locale}', { locale })}</p>
      <select value={locale} onChange={(event) => void t.setLocale(event.target.value)}>
        {availableLocales.map((candidate) => (
          <option key={candidate} value={candidate}>
            {candidate}
          </option>
        ))}
      </select>
    </>
  )
}
```

To make `.value` reads reactive without `useSignals`, enable the transform plugin in React:

```ts
import react from '@vitejs/plugin-react'

react({
  babel: {
    plugins: ['module:@preact/signals-react-transform'],
  },
})
```

## Description metadata

Use a leading comment right above a `t(...)` call:

```ts
/* i18n: Label used in checkout total button */
const label = t('Checkout total')
```

The description is saved in `locales/.extracted-meta.json`.

## HMR behavior

- Editing an active locale file updates rendered strings via live patch + notify.
- Editing an inactive locale file updates cache but does not notify current subscribers.
- Adding/removing locale files triggers virtual module invalidation and reload.

## Data files

- `locales/<locale>.json`
- `locales/.extracted-meta.json`

## Run

```bash
bun install
bun run dev
```
