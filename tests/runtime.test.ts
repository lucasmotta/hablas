import { describe, expect, it } from "vitest"

import { createVirtualTranslatorController } from "../src/runtime/runtime-shared"
import { buildIcuMessage } from "../src/runtime/icu"
import { messageToKey } from "../src/runtime/message-key"

describe("runtime translator helpers", () => {
  it("resolves plural exact matches and falls back by locale rules", () => {
    const sourceMessage = buildIcuMessage("plural", "count", {
      "=0": "Your cart is empty",
      one: "You have {count} item",
      other: "You have {count} items",
    })

    const key = messageToKey(sourceMessage)

    const controller = createVirtualTranslatorController({
      initialLocale: "en",
      sourceLocale: "en",
      availableLocales: ["en", "fr"],
      initialMessages: {
        [key]: sourceMessage,
      },
      loadLocale: async (locale) => {
        if (locale !== "fr") {
          return {}
        }

        return {
          [key]: buildIcuMessage("plural", "count", {
            "=0": "Votre panier est vide",
            one: "Vous avez {count} article",
            other: "Vous avez {count} articles",
          }),
        }
      },
    })

    expect(
      controller.t.plural(
        "count",
        {
          "=0": "Your cart is empty",
          one: "You have {count} item",
          other: "You have {count} items",
        },
        { count: 0 }
      )
    ).toBe("Your cart is empty")

    expect(
      controller.t.plural(
        "count",
        {
          "=0": "Your cart is empty",
          one: "You have {count} item",
          other: "You have {count} items",
        },
        { count: 2 }
      )
    ).toBe("You have 2 items")
  })

  it("resolves select branches and locale dictionaries after setLocale", async () => {
    const sourceMessage = buildIcuMessage("select", "role", {
      admin: "Welcome back, admin",
      other: "Welcome back",
    })

    const key = messageToKey(sourceMessage)

    const controller = createVirtualTranslatorController({
      initialLocale: "en",
      sourceLocale: "en",
      availableLocales: ["en", "pt-BR"],
      initialMessages: {
        [key]: sourceMessage,
      },
      loadLocale: async (locale) => {
        if (locale !== "pt-BR") {
          return {}
        }

        return {
          [key]: buildIcuMessage("select", "role", {
            admin: "Bem-vindo de volta, admin",
            other: "Bem-vindo de volta",
          }),
        }
      },
    })

    expect(
      controller.t.select(
        "role",
        {
          admin: "Welcome back, admin",
          other: "Welcome back",
        },
        { role: "admin" }
      )
    ).toBe("Welcome back, admin")

    await controller.t.setLocale("pt-BR")

    expect(
      controller.t.select(
        "role",
        {
          admin: "Welcome back, admin",
          other: "Welcome back",
        },
        { role: "admin" }
      )
    ).toBe("Bem-vindo de volta, admin")
  })
})
