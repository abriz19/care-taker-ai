import { ApolloDriver, type ApolloDriverConfig } from "@nestjs/apollo";
import { ConfigService } from "@nestjs/config";
import { GraphQLModule as NestGraphQLModule } from "@nestjs/graphql";
import type { Request, Response } from "express";

import { AppEnvironment, type Configuration } from "@config";

export const GraphQLModule = NestGraphQLModule.forRootAsync<ApolloDriverConfig>(
  {
    driver: ApolloDriver,
    inject: [ConfigService],
    useFactory: (config: ConfigService<Configuration, true>) => {
      const isProduction =
        config.get("app.nodeEnv", { infer: true }) ===
        AppEnvironment.PRODUCTION;

      return {
        // In memory. The committed schema.gql is written by `yarn codegen`.
        autoSchemaFile: true,
        sortSchema: true,
        introspection: !isProduction,
        includeStacktraceInErrorResponses: false,
        hideSchemaDetailsFromClientErrors: isProduction,
        playground: false,
        // Counted through fragments, so a small query cannot ask for a huge answer.
        // The introspection query, which production switches off, needs the higher one.
        maxRecursiveSelections: isProduction ? 100 : 500,
        // Nest's default context has no `res`; the exception filter reads it.
        context: ({ req, res }: { req: Request; res: Response }) => ({
          req,
          res,
        }),
      };
    },
  },
);
