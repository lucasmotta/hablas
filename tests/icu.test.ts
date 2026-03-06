import { describe, expect, it } from "vitest"

import { buildIcuMessage, parseIcuExpression } from "../src/runtime/icu"
import { extractPlaceholders } from "../src/runtime/message-key"

describe("icu helpers", () => {
  it("builds and parses canonical plural ICU messages", () => {
    const message = buildIcuMessage("plural", "count", {
      one: "{count} item",
      other: "{count} items",
      "=0": "No items",
    })

    expect(message).toContain("{count, plural,")

    const parsed = parseIcuExpression(message.slice(1, -1))
    expect(parsed).not.toBeNull()
    expect(parsed?.kind).toBe("plural")
    expect(parsed?.variable).toBe("count")
    expect(parsed?.forms.other).toBe("{count} items")
    expect(parsed?.forms["=0"]).toBe("No items")
  })

  it("rejects unsupported plural selectors", () => {
    expect(() =>
      buildIcuMessage("plural", "count", {
        other: "fallback",
        bob: "invalid",
      })
    ).toThrow(/Invalid ICU plural selector/i)
  })

  it("extracts placeholders from nested ICU structures", () => {
    const message = buildIcuMessage("select", "role", {
      admin: buildIcuMessage("plural", "count", {
        one: "{name} has {count} item",
        other: "{name} has {count} items",
      }),
      other: "{name} has no permissions",
    })

    expect(extractPlaceholders(message)).toEqual(["count", "name", "role"])
  })
})
