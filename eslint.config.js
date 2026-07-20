import js from "@eslint/js";
import tseslint from "@typescript-eslint/eslint-plugin";
import tsParser from "@typescript-eslint/parser";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import noRawHex from "./eslint-rules/no-raw-hex.js";
import noHomedirOutsideConfigRoot from "./eslint-rules/no-homedir-outside-config-root.js";

const ccstackPlugin = {
  rules: {
    "no-raw-hex": noRawHex,
    "no-homedir-outside-config-root": noHomedirOutsideConfigRoot,
  },
};

export default [
  {
    ignores: ["dist/**", "**/dist-web/**", "node_modules/**", "*.config.js", "*.config.ts"],
  },
  js.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
      globals: { ...globals.node, ...globals.browser, Bun: "readonly", NodeJS: "readonly" },
    },
    plugins: {
      "@typescript-eslint": tseslint,
      "react-hooks": reactHooks,
      ccstack: ccstackPlugin,
    },
    rules: {
      ...tseslint.configs.recommended.rules,
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      "no-restricted-globals": [
        "error",
        { name: "homedir", message: "See no-homedir-outside-config-root." },
      ],
    },
  },
  {
    // R3 / D5 — the config-root resolver is the ONE file allowed to touch homedir()/HOME.
    // ccstack/no-homedir-outside-config-root self-exempts its own path, so it is safe to
    // apply everywhere including here.
    files: ["app/**/*.{ts,tsx}", "cli/**/*.{ts,tsx}"],
    plugins: { ccstack: ccstackPlugin },
    rules: {
      "ccstack/no-homedir-outside-config-root": "error",
    },
  },
  {
    // no-raw-hex applies to web component code only — theme.css (not linted by eslint) is
    // the one legitimate place hex values live.
    files: ["app/web/src/**/*.{ts,tsx}"],
    plugins: { ccstack: ccstackPlugin },
    rules: {
      "ccstack/no-raw-hex": "error",
    },
  },
];
