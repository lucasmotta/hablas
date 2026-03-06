import { defineConfig } from "vite"
import { svelte } from "@sveltejs/vite-plugin-svelte"
import { extractedI18nPlugin } from "hablas/vite"

export default defineConfig({
  plugins: [
    svelte(),
    extractedI18nPlugin({
      localesDir: "locales",
      sourceLocale: "en",
      defaultLocale: "en",
      include: ["src/**/*.{ts,svelte}"],
      removeUnused: true,
      verbose: true,
    }),
  ],
})
