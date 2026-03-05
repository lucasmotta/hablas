# Adapter Guide

This guide documents the virtual adapter modules exposed by the plugin runtime.

## Core runtime

Use the core runtime when you want full control over state wiring:

```ts
import { t } from 'virtual:i18n'

t('Hello {name}', { name: 'Lucas' })
await t.setLocale('pt')
```

## React (`virtual:i18n/react`)

Hook-based adapter using `useSyncExternalStore`.

```tsx
import { useI18n } from 'virtual:i18n/react'

export function App() {
  const { t, locale, setLocale, availableLocales } = useI18n()

  return (
    <>
      <p>{t('Current locale: {locale}', { locale })}</p>
      <select value={locale} onChange={(event) => void setLocale(event.target.value)}>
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

## React Signals (`virtual:i18n/react-signals`)

No hook in consumer components. Uses `@preact/signals-react`.

```tsx
import { availableLocales, localeSignal, t } from 'virtual:i18n/react-signals'

export function App() {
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

React signals transform setup in `vite.config.ts`:

```ts
import react from '@vitejs/plugin-react'

react({
  babel: {
    plugins: ['module:@preact/signals-react-transform'],
  },
})
```

## Preact (`virtual:i18n/preact`)

Hook-based adapter using Preact's external store hook.

```tsx
import { useI18n } from 'virtual:i18n/preact'

export function App() {
  const { t, locale, setLocale } = useI18n()
  return <button onClick={() => void setLocale(locale === 'en' ? 'fr' : 'en')}>{t('Switch locale')}</button>
}
```

## Vue (`virtual:i18n/vue`)

Composable returning reactive refs.

```ts
import { useI18n } from 'virtual:i18n/vue'

const { t, locale, setLocale } = useI18n()
await setLocale('fr')
```

## Svelte (`virtual:i18n/svelte`)

Exports stores plus direct runtime methods.

```ts
import { locale, setLocale, t } from 'virtual:i18n/svelte'
```

Use in markup:

```svelte
<script lang="ts">
  import { locale, setLocale, t } from 'virtual:i18n/svelte'
</script>

<p>{t('Current locale: {locale}', { locale: $locale })}</p>
<button on:click={() => setLocale('fr')}>{t('Switch locale')}</button>
```

## Solid (`virtual:i18n/solid`)

Hook-style helper returning Solid accessors.

```tsx
import { useI18n } from 'virtual:i18n/solid'

export function App() {
  const { t, locale, setLocale } = useI18n()
  return <button onClick={() => void setLocale(locale() === 'en' ? 'fr' : 'en')}>{t('Switch locale')}</button>
}
```

## Choosing an adapter

- Prefer `virtual:i18n/react-signals` if you want no-hook React usage with fine-grained updates.
- Prefer `virtual:i18n/react` for standard React patterns and zero extra runtime dependencies.
- Prefer framework-native adapters (`preact`, `vue`, `svelte`, `solid`) when building within those stacks.
- Use `virtual:i18n` directly if you want to integrate with your own state model.
