<script lang="ts">
  import { locale, setLocale } from 'virtual:i18n-svelte'
  import {
    cartMessage,
    demoSubtitle,
    demoTitle,
    itemsLabel,
    languageLabel,
    localeLabel,
    notificationsLabel,
    notificationsMessage,
    roleGreeting,
    roleLabel,
  } from './messages'

  const locales = ['en', 'fr', 'pt-BR', 'ru-RU'] as const
  const roles = ['admin', 'member'] as const

  let count = 2
  let notifications = 1
  let role: (typeof roles)[number] = 'member'

  $: activeLocale = $locale

  $: headerMessage = roleGreeting(role)
  $: itemMessage = cartMessage(count)
  $: unreadMessage = notificationsMessage(notifications)
</script>

<main class="layout">
  <section class="stack">
    <p class="eyebrow">Hablas · Svelte</p>
    <h1>{demoTitle()}</h1>
    <p class="muted">{demoSubtitle()}</p>
    <p>{headerMessage}</p>
  </section>

  <section class="controls" aria-label="Controls">
    <label>
      <span>{languageLabel()}</span>
      <select
        value={activeLocale}
        on:change={(event) => {
          void setLocale((event.currentTarget as HTMLSelectElement).value)
        }}
      >
        {#each locales as option}
          <option value={option}>{option}</option>
        {/each}
      </select>
    </label>

    <label>
      <span>{roleLabel()}</span>
      <select
        bind:value={role}
      >
        {#each roles as option}
          <option value={option}>{option}</option>
        {/each}
      </select>
    </label>

    <label>
      <span>{itemsLabel()}</span>
      <input type="range" min="0" max="8" bind:value={count} />
    </label>

    <label>
      <span>{notificationsLabel()}</span>
      <input type="range" min="0" max="8" bind:value={notifications} />
    </label>
  </section>

  <section class="stack" aria-live="polite">
    <p>{localeLabel(activeLocale)}</p>
    <p>{itemMessage}</p>
    <p>{unreadMessage}</p>
  </section>
</main>
