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
        // Nest's default context has no `res`; the exception filter reads it.
        context: ({ req, res }: { req: Request; res: Response }) => ({
          req,
          res,
        }),
      };
    },
  },
);
