import {
  UnprocessableEntityException,
  type ValidationError,
  type ValidationPipeOptions,
} from "@nestjs/common";

export type FieldErrors = Record<string, string[]>;

export function toFieldErrors(
  errors: ValidationError[],
  parent = "",
): FieldErrors {
  return Object.assign(
    {},
    ...errors.map((error): FieldErrors => {
      const field = parent ? `${parent}.${error.property}` : error.property;

      return {
        ...(error.constraints && { [field]: Object.values(error.constraints) }),
        ...toFieldErrors(error.children ?? [], field),
      };
    }),
  ) as FieldErrors;
}

export const VALIDATION_OPTIONS: ValidationPipeOptions = {
  transform: true,
  whitelist: true,
  exceptionFactory: (validationErrors) => {
    const errors = toFieldErrors(validationErrors);
    const message = Object.values(errors)[0]?.[0] ?? "Validation failed.";

    return new UnprocessableEntityException({ message, errors });
  },
};
