import { TenantAccess, toManagedTenant } from "./managed-property";

const HOUR = 60 * 60 * 1000;
const later = new Date(Date.now() + HOUR);
const earlier = new Date(Date.now() - HOUR);

const tenant = {
  id: "tenant-1",
  name: "Test Tenant",
  email: "tenant@example.test",
  phone: null,
  userId: null,
  endedAt: null,
  invitations: [],
};

describe("toManagedTenant", () => {
  it.each([
    ["nothing yet", {}, TenantAccess.NOT_INVITED, null],
    [
      "an open invitation",
      { invitations: [{ expiresAt: later }] },
      TenantAccess.INVITED,
      later,
    ],
    [
      "an expired invitation",
      { invitations: [{ expiresAt: earlier }] },
      TenantAccess.INVITATION_EXPIRED,
      earlier,
    ],
    ["an account", { userId: "user-1" }, TenantAccess.ACTIVE, null],
    [
      "an account and an ended tenancy",
      { userId: "user-1", endedAt: earlier },
      TenantAccess.ENDED,
      null,
    ],
  ])("shows the access with %s", (_case, change, access, expiry) => {
    expect(toManagedTenant({ ...tenant, ...change })).toEqual({
      id: "tenant-1",
      name: "Test Tenant",
      email: "tenant@example.test",
      phone: null,
      access,
      invitationExpiresAt: expiry,
    });
  });
});
