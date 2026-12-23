import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import importPlugin from "eslint-plugin-import";
import globals from "globals";

import base from "./base.js";

export default [
  ...base,
  {
    files: ["**/*.ts"],
    languageOptions: { globals: { ...globals.node, ...globals.jest } },
    rules: {
      // Nest modules are often empty decorated classes.
      "@typescript-eslint/no-extraneous-class": "off",
    },
  },
];

/**
 * Import direction: modules/ -> shared/ -> infrastructure/, and no feature
 * imports another feature.
 * @param {string} src absolute path of the app's src/
 */
export function layerBoundaries(src) {
  const modules = join(src, "modules");
  const features = existsSync(modules)
    ? readdirSync(modules, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
    : [];

  return {
    files: ["src/**/*.ts"],
    plugins: { import: importPlugin },
    settings: { "import/resolver": { typescript: true } },
    rules: {
      "import/no-cycle": "error",
      "import/no-restricted-paths": [
        "error",
        {
          basePath: src,
          zones: [
            {
              target: "./infrastructure",
              from: ["./shared", "./modules"],
              message: "infrastructure/ holds no business logic.",
            },
            {
              target: "./shared",
              from: "./modules",
              message: "shared/ cannot depend on a feature.",
            },
            ...features.map((name) => ({
              target: `./modules/${name}`,
              from: "./modules",
              except: [`./${name}`],
              message:
                "Features do not import each other; move what both need to shared/.",
            })),
          ],
        },
      ],
    },
  };
}
