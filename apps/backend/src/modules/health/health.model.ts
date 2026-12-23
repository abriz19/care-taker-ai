import { Field, ObjectType, registerEnumType } from "@nestjs/graphql";

export enum HealthStatus {
  OK = "OK",
  DEGRADED = "DEGRADED",
}

export enum DatabaseStatus {
  UP = "UP",
  DOWN = "DOWN",
}

registerEnumType(HealthStatus, { name: "HealthStatus" });
registerEnumType(DatabaseStatus, { name: "DatabaseStatus" });

@ObjectType("Health")
export class HealthModel {
  @Field(() => HealthStatus)
  status: HealthStatus;

  @Field(() => DatabaseStatus)
  database: DatabaseStatus;
}
