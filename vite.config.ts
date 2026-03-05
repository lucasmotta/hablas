import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { extractedI18nPlugin } from "./plugins/extracted-i18n";

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");

  return {
    plugins: [
      react({
        babel: {
          plugins: ["module:@preact/signals-react-transform"],
        },
      }),
      extractedI18nPlugin({
        localesDir: "locales",
        sourceLocale: "en",
        include: ["src/**/*.{js,jsx,ts,tsx}"],
        removeUnused: true,
        newLocaleFill: "empty",
        jsx: true,
        functions: ["t"],
        descriptionTag: "i18n",
        catalogFormat: "json",
        debounceMs: 120,
        verbose: true,
        autoTranslate: {
          aiGatewayApiKey: env.AI_GATEWAY_API_KEY,
          aiModel: env.AI_MODEL,
        },
      }),
    ],
  };
});
