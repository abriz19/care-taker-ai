import { plainToInstance, type ClassConstructor } from "class-transformer";
import { validateSync } from "class-validator";

/** Refuses to start with the message that names the variable to fix. */
export function validateConfig<T extends object>(
  env: NodeJS.ProcessEnv,
  schema: ClassConstructor<T>,
): T {
  const config = plainToInstance(schema, env, {
    enableImplicitConversion: true,
  });
  const errors = validateSync(config);

  if (errors.length > 0) {
    const messages = errors.flatMap((error) =>
      Object.values(error.constraints ?? {}),
    );
    throw new Error(`Invalid environment: ${messages.join("; ")}`);
  }

  return config;
}
