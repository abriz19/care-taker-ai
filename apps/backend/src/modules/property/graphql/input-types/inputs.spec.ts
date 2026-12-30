import "reflect-metadata";

import { ValidationPipe, type Type } from "@nestjs/common";

import { VALIDATION_OPTIONS } from "@infrastructure/validation";
import { PropertyInput } from "./property.input";
import { TenantInput } from "./tenant.input";
import { CreateUnitArgs, UpdateUnitArgs } from "./unit.args";

const id = "8d1f8b8a-93a5-4d6b-8a51-0f2f3a9c1b22";
const property = { name: "House", address: "1 Test Street" };
const tenant = {
  name: "Test Tenant",
  email: "tenant@example.test",
  phone: "+1 (555) 010-0100",
};
const email = (length: number) =>
  `${"a".repeat(60)}@${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(length - 183 - 3)}.io`;

describe("property inputs", () => {
  const pipe = new ValidationPipe(VALIDATION_OPTIONS);
  const validate = (metatype: Type, value: object): Promise<unknown> =>
    pipe.transform(value, { type: "body", metatype });

  it.each<[Type, object]>([
    [PropertyInput, { name: "a".repeat(100), address: "a".repeat(300) }],
    [TenantInput, { ...tenant, name: "a".repeat(100), phone: "1".repeat(30) }],
    [TenantInput, { ...tenant, phone: null }],
    [CreateUnitArgs, { propertyId: id, label: "a".repeat(50) }],
    [UpdateUnitArgs, { id, label: "a" }],
  ])("%p accepts values at the limits (%#)", async (type, value) => {
    await expect(validate(type, value)).resolves.toEqual(value);
  });

  it("trims before counting", async () => {
    await expect(
      validate(PropertyInput, { ...property, name: "  House \n" }),
    ).resolves.toMatchObject({ name: "House" });
  });

  it.each<[string, Type, object]>([
    ["name", PropertyInput, { ...property, name: "  " }],
    ["name", PropertyInput, { ...property, name: "a".repeat(101) }],
    ["address", PropertyInput, { ...property, address: "\u200B" }],
    ["address", PropertyInput, { ...property, address: "a".repeat(301) }],
    ["address", PropertyInput, { ...property, address: "1 Test\0 Street" }],
    ["name", TenantInput, { ...tenant, name: "" }],
    ["name", TenantInput, { ...tenant, name: "a".repeat(101) }],
    ["email", TenantInput, { ...tenant, email: "tenant" }],
    ["email", TenantInput, { ...tenant, email: "" }],
    ["email", TenantInput, { ...tenant, email: email(255) }],
    ["phone", TenantInput, { ...tenant, phone: "1234" }],
    ["phone", TenantInput, { ...tenant, phone: "1".repeat(31) }],
    ["phone", TenantInput, { ...tenant, phone: "call me" }],
    ["propertyId", CreateUnitArgs, { propertyId: "1", label: "A" }],
    ["label", CreateUnitArgs, { propertyId: id, label: " " }],
    ["label", CreateUnitArgs, { propertyId: id, label: "a".repeat(51) }],
    ["id", UpdateUnitArgs, { id: "1", label: "A" }],
    ["label", UpdateUnitArgs, { id, label: "a".repeat(51) }],
  ])("refuses a wrong %s (%#)", async (field, type, value) => {
    await expect(validate(type, value)).rejects.toMatchObject({
      status: 422,
      response: { errors: { [field]: expect.any(Array) as unknown } },
    });
  });
});
