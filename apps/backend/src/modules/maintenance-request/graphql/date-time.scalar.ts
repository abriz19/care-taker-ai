import { GraphQLISODateTime, Scalar, type CustomScalar } from "@nestjs/graphql";
import { Kind, type ValueNode } from "graphql";

const WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:?\d{2})$/i;

/** An invalid date instead of an error, so that @IsDate() names the field. */
const parse = (value: unknown): Date =>
  new Date(typeof value === "string" && WITH_OFFSET.test(value) ? value : NaN);

/**
 * Replaces Nest's DateTime for the whole API. Nest also reads times without an
 * offset, in the time zone of the server.
 */
@Scalar("DateTime", () => Date)
export class DateTimeScalar implements CustomScalar<unknown, Date> {
  // Must match schema.gql, which is generated from the resolvers alone.
  description = GraphQLISODateTime.description ?? undefined;

  parseValue(value: unknown): Date {
    return parse(value);
  }

  parseLiteral(ast: ValueNode): Date {
    return parse(ast.kind === Kind.STRING ? ast.value : undefined);
  }

  serialize(value: unknown): unknown {
    return GraphQLISODateTime.serialize(value);
  }
}
