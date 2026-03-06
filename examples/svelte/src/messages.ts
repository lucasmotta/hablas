import { t } from "virtual:i18n-svelte"

export function demoTitle(): string {
  return t("Hablas cart demo")
}

export function demoSubtitle(): string {
  return t("A tiny example showing plural and role-aware messages.")
}

export function roleGreeting(role: string): string {
  return t.select(
    "role",
    {
      admin: "Welcome back, admin.",
      member: "Welcome back.",
      other: "Welcome back.",
    },
    { role }
  )
}

export function cartMessage(count: number): string {
  return t.plural(
    "count",
    {
      "=0": "Your cart is empty.",
      one: "You have {count} item in your cart.",
      other: "You have {count} items in your cart.",
    },
    { count }
  )
}

export function notificationsMessage(notifications: number): string {
  return t.plural(
    "notifications",
    {
      "=0": "No unread notifications.",
      one: "{notifications} unread notification.",
      other: "{notifications} unread notifications.",
    },
    { notifications }
  )
}

export function languageLabel(): string {
  return t("Language")
}

export function roleLabel(): string {
  return t("Role")
}

export function itemsLabel(): string {
  return t("Items")
}

export function notificationsLabel(): string {
  return t("Notifications")
}

export function localeLabel(locale: string): string {
  return t("Current locale: {locale}", { locale })
}
