import { useState } from "react";
import reactLogo from "./assets/react.svg";
import viteLogo from "/vite.svg";
import "./App.css";
import { availableLocales, localeSignal, t } from "virtual:i18n/react-signals";

function App() {
  const [count, setCount] = useState(0);
  const locale = localeSignal.value;

  const gender = t.select(
    "gender",
    {
      female: "I am a female",
      male: "I am a male",
      other: "Undisclosed",
    },
    { gender: "other" },
  );

  const counterLabel = t.plural(
    "count",
    {
      one: "You have {count} item in your cart",
      other: "You have {count} items in your cart",
      "=0": "Your cart is empty",
      "=3": "",
    },
    { count },
  );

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
      <h1>{t("Vite + React!")}</h1>
      <p>{t("Double count is {count}", { count: count * 2 })}</p>
      <div className="card">
        <button onClick={() => setCount((current) => current + 1)}>
          {counterLabel}
        </button>

        <select
          name="locale"
          value={locale}
          onChange={(e) => void t.setLocale(e.target.value)}
        >
          {availableLocales.map((candidate) => (
            <option key={candidate} value={candidate}>
              {candidate}
            </option>
          ))}
        </select>

        <p>{t("Edit {file} and save to test HMR", { file: "src/App.tsx" })}</p>
        <p>{gender}</p>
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
