import { signal } from "@preact/signals-react"
import { localeSignal, t } from "virtual:i18n-react-signals"

const LOCALES = ["en", "fr", "pt-BR", "ru-RU"] as const
const ROLES = ["admin", "member"] as const

const countSignal = signal(2)
const notificationsSignal = signal(1)
const roleSignal = signal<(typeof ROLES)[number]>("member")

export function App() {
  const locale = localeSignal.value
  const count = countSignal.value
  const notifications = notificationsSignal.value
  const role = roleSignal.value

  const headerMessage = t.select(
    "role",
    {
      admin: "Welcome back, admin.",
      member: "Welcome back.",
      other: "Welcome back.",
    },
    { role }
  )

  const cartMessage = t.plural(
    "count",
    {
      "=0": "Your cart is empty.",
      one: "You have {count} item in your cart.",
      other: "You have {count} items in your cart.",
    },
    { count }
  )

  const notificationsMessage = t.plural(
    "notifications",
    {
      "=0": "No unread notifications.",
      one: "{notifications} unread notification.",
      other: "{notifications} unread notifications.",
    },
    { notifications }
  )

  return (
    <main className="layout">
      <section className="stack">
        <p className="eyebrow">Hablas · React Signals</p>
        <h1>{t("Hablas cart demo")}</h1>
        <p className="muted">{t("A tiny example showing plural and role-aware messages.")}</p>
        <p>{headerMessage}</p>
      </section>

      <section className="controls" aria-label="Controls">
        <label>
          <span>{t("Language")}</span>
          <select
            value={locale}
            onChange={(event) => {
              void t.setLocale(event.currentTarget.value)
            }}
          >
            {LOCALES.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>

        <label>
          <span>{t("Role")}</span>
          <select
            value={role}
            onChange={(event) => {
              roleSignal.value = event.currentTarget.value as (typeof ROLES)[number]
            }}
          >
            {ROLES.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>

        <label>
          <span>{t("Items")}</span>
          <input
            type="range"
            min={0}
            max={8}
            value={count}
            onChange={(event) => {
              countSignal.value = Number(event.currentTarget.value)
            }}
          />
        </label>

        <label>
          <span>{t("Notifications")}</span>
          <input
            type="range"
            min={0}
            max={8}
            value={notifications}
            onChange={(event) => {
              notificationsSignal.value = Number(event.currentTarget.value)
            }}
          />
        </label>
      </section>

      <section className="stack" aria-live="polite">
        <p>{t("Current locale: {locale}", { locale })}</p>
        <p>{cartMessage}</p>
        <p>{notificationsMessage}</p>
      </section>
    </main>
  )
}
