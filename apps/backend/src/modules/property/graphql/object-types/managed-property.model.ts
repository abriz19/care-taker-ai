import { Field, ID, ObjectType, registerEnumType } from "@nestjs/graphql";

import { TenantAccess } from "../../services/managed-property";

registerEnumType(TenantAccess, { name: "TenantAccess" });

@ObjectType("ManagedTenant")
export class ManagedTenantModel {
  @Field(() => ID)
  id: string;

  @Field()
  name: string;

  @Field()
  email: string;

  @Field(() => String, { nullable: true })
  phone: string | null;

  @Field(() => TenantAccess)
  access: TenantAccess;

  @Field(() => Date, {
    nullable: true,
    description: "Set for INVITED and INVITATION_EXPIRED.",
  })
  invitationExpiresAt: Date | null;
}

@ObjectType("ManagedUnit")
export class ManagedUnitModel {
  @Field(() => ID)
  id: string;

  @Field()
  label: string;

  @Field(() => [ManagedTenantModel])
  tenants: ManagedTenantModel[];
}

@ObjectType("ManagedProperty")
export class ManagedPropertyModel {
  @Field(() => ID)
  id: string;

  @Field()
  name: string;

  @Field()
  address: string;

  @Field(() => [ManagedUnitModel])
  units: ManagedUnitModel[];
}
