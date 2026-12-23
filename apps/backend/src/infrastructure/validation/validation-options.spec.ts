import { toFieldErrors } from "./validation-options";

describe("toFieldErrors", () => {
  it("keeps every failing field, including nested ones", () => {
    const errors = toFieldErrors([
      { property: "name", constraints: { isString: "name must be a string" } },
      {
        property: "address",
        children: [
          { property: "city", constraints: { isNotEmpty: "city is required" } },
          { property: "zip", constraints: { isNotEmpty: "zip is required" } },
        ],
      },
    ]);

    expect(errors).toEqual({
      name: ["name must be a string"],
      "address.city": ["city is required"],
      "address.zip": ["zip is required"],
    });
  });
});
