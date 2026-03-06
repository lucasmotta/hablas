import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import { extractedI18nPlugin } from "hablas/vite"

export default defineConfig({
  plugins: [
    react({
      babel: {
        plugins: ["module:@preact/signals-react-transform"],
      },
    }),
    extractedI18nPlugin({
      localesDir: "locales",
      sourceLocale: "en",
      defaultLocale: "en",
      include: ["src/**/*.{ts,tsx}"],
      removeUnused: true,
      verbose: true,
    }),
  ],
})
