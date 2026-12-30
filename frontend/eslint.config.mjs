import js from "@eslint/js";
import globals from "globals";

export default [
  {
    ignores: [
      "node_modules/**",
      "www/**",
      "android/**",
      "test-results/**",
      "playwright-report/**",
      "perf-results/**",
      "tests/snapshots/**",
      "data/**",
      "design/**",
      "docs/**"
    ]
  },
  js.configs.recommended,
  {
    files: ["scripts/**/*.js"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: { ...globals.browser }
    }
  },
  {
    files: ["tools/**/*.mjs", "tests/**/*.mjs", "*.mjs"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: { ...globals.node }
    }
  },
  {
    files: ["tests/**/*.mjs"],
    languageOptions: {
      globals: { window: "writable", document: "writable" }
    }
  },
  {
    files: ["e2e/**/*.mjs"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: { ...globals.node, ...globals.browser }
    }
  },
  { rules: { "no-constant-condition": "warn" } },
  { rules: { "no-dupe-else-if": "warn" } },
  { rules: { "no-empty": "warn" } },
  { rules: { "no-extra-boolean-cast": "warn" } },
  { rules: { "no-regex-spaces": "warn" } },
  { rules: { "no-undef": "warn" } },
  { rules: { "no-unused-vars": "warn" } },
  { rules: { "no-useless-assignment": "warn" } },
  { rules: { "no-useless-escape": "warn" } },
  { rules: { "preserve-caught-error": "warn" } },
  {
    files: ["scripts/api/**/*.js", "scripts/sync/**/*.js"],
    rules: {
      "no-undef": "error",
      "no-unused-vars": "error",
      "preserve-caught-error": "error"
    }
  }
];
