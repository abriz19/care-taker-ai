import type { CodegenConfig } from "@graphql-codegen/cli";

// Reads the committed schema, so no running backend is needed.
const config: CodegenConfig = {
  overwrite: true,
  schema: "../../apps/backend/schema.gql",
  documents: "src/operations/**/*.graphql",
  generates: {
    "src/generated/graphql.ts": {
      plugins: ["typescript", "typescript-operations", "typed-document-node"],
      config: {
        enumsAsTypes: true,
        useTypeImports: true,
        defaultScalarType: "unknown",
        scalars: { DateTime: "string" },
      },
    },
  },
};

export default config;
