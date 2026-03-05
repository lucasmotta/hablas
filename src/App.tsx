import { useState } from "react";
import reactLogo from "./assets/react.svg";
import viteLogo from "/vite.svg";
import "./App.css";
import { useI18n } from "virtual:i18n/react";

function App() {
  const [count, setCount] = useState(0);
  const { t, locale, setLocale, availableLocales } = useI18n();

  /* i18n: Label used in the counter button */
  const counterLabel = t("count is {count}", { count });

  return (
    <>
      <div>
        <a href="https://vite.dev" target="_blank">
          <img src={viteLogo} className="logo" alt="Vite logo" />
        </a>
        <a href="https://react.dev" target="_blank">
          <img src={reactLogo} className="logo react" alt="React logo" />
        </a>
      </div>
      <h1>{t("Vite + React")}</h1>
      <p>{t("Current locale: {locale}", { locale })}</p>
      <p>{t("Hi bob")}</p>
      <div className="card">
        <button onClick={() => setCount((current) => current + 1)}>
          {counterLabel}
        </button>

        <select value={locale} onChange={(e) => setLocale(e.target.value)}>
          {availableLocales.map((locale) => (
            <option key={locale} value={locale}>
              {locale}
            </option>
          ))}
        </select>

        <p>{t("Edit {file} and save to test HMR", { file: "src/App.tsx" })}</p>
      </div>
      <p className="read-the-docs">
        {t("Click on the {vite} and {react} logos to learn more", {
          vite: "Vite",
          react: (value) => <a href="#">{value.toUpperCase()}</a>,
        })}
      </p>
    </>
  );
}

export default App;
