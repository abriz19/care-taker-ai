/** @type {import("prettier").Config} */
export default {
  plugins: [
    "@ianvs/prettier-plugin-sort-imports",
    "prettier-plugin-tailwindcss",
  ],
  importOrder: [
    "^reflect-metadata$",
    "<BUILTIN_MODULES>",
    "^@nestjs/(.*)$",
    "^react$|^react/|^react-native|^next$|^next/|^expo",
    "<THIRD_PARTY_MODULES>",
    "",
    "^@abriz/(.*)$",
    "",
    "^@(config|infrastructure|shared)(/.*)?$",
    "^[~@]/",
    "^[.]",
  ],
  importOrderParserPlugins: ["typescript", "jsx", "decorators-legacy"],
  importOrderTypeScriptVersion: "5.0.0",
};
