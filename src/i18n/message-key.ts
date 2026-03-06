import { sha512 } from '@noble/hashes/sha2.js'
import { utf8ToBytes } from '@noble/hashes/utils.js'
import { parseIcuExpression } from './icu'

const PLACEHOLDER_REGEX = /\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}/g
const HASH_KEY_LENGTH = 6
const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const IDENTIFIER_REGEX = /^[A-Za-z_][A-Za-z0-9_]*$/

function bytesToBase64(bytes: Uint8Array): string {
  let result = ''
  let index = 0

  while (index + 2 < bytes.length) {
    const chunk = (bytes[index] << 16) | (bytes[index + 1] << 8) | bytes[index + 2]
    result += BASE64_ALPHABET[(chunk >> 18) & 0x3f]
    result += BASE64_ALPHABET[(chunk >> 12) & 0x3f]
    result += BASE64_ALPHABET[(chunk >> 6) & 0x3f]
    result += BASE64_ALPHABET[chunk & 0x3f]
    index += 3
  }

  const remaining = bytes.length - index
  if (remaining === 1) {
    const chunk = bytes[index] << 16
    result += BASE64_ALPHABET[(chunk >> 18) & 0x3f]
    result += BASE64_ALPHABET[(chunk >> 12) & 0x3f]
    result += '=='
  } else if (remaining === 2) {
    const chunk = (bytes[index] << 16) | (bytes[index + 1] << 8)
    result += BASE64_ALPHABET[(chunk >> 18) & 0x3f]
    result += BASE64_ALPHABET[(chunk >> 12) & 0x3f]
    result += BASE64_ALPHABET[(chunk >> 6) & 0x3f]
    result += '='
  }

  return result
}

export function messageToKey(message: string): string {
  // Mirrors FormatJS idInterpolationPattern style: [sha512:contenthash:base64:6]
  const digest = sha512(utf8ToBytes(message))
  return bytesToBase64(digest).slice(0, HASH_KEY_LENGTH)
}

function readBalancedBraces(source: string, start: number): { end: number } | null {
  if (source[start] !== '{') {
    return null
  }

  let depth = 0
  for (let index = start; index < source.length; index += 1) {
    const char = source[index]
    if (char === '{') {
      depth += 1
      continue
    }

    if (char === '}') {
      depth -= 1
      if (depth === 0) {
        return { end: index }
      }
    }
  }

  return null
}

function collectPlaceholders(message: string, placeholders: Set<string>): void {
  let index = 0

  while (index < message.length) {
    const braceIndex = message.indexOf('{', index)
    if (braceIndex === -1) {
      break
    }

    const range = readBalancedBraces(message, braceIndex)
    if (!range) {
      break
    }

    const content = message.slice(braceIndex + 1, range.end)
    const parsed = parseIcuExpression(content)

    if (parsed) {
      placeholders.add(parsed.variable)
      for (const formMessage of Object.values(parsed.forms)) {
        collectPlaceholders(formMessage, placeholders)
      }
    } else {
      const placeholder = content.trim()
      if (IDENTIFIER_REGEX.test(placeholder)) {
        placeholders.add(placeholder)
      }
    }

    index = range.end + 1
  }
}

export function extractPlaceholders(message: string): string[] {
  const placeholders = new Set<string>()
  collectPlaceholders(message, placeholders)

  return [...placeholders].sort((left, right) => left.localeCompare(right))
}

export function applyPlaceholders(
  message: string,
  values: Record<string, string>,
): string {
  return message.replace(PLACEHOLDER_REGEX, (_match, placeholder: string) => {
    if (placeholder in values) {
      return values[placeholder] ?? ''
    }

    return `{${placeholder}}`
  })
}
