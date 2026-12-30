"use client";

import { useRef, useState } from "react";

import type {
  ManagedPropertyFieldsFragment,
  ManagedUnitFieldsFragment,
} from "@abriz/types";

import { Card } from "~/components/ui/Card";
import { DetailsEditor } from "./DetailsEditor";
import { PROPERTY_FIELDS, TENANT_FIELDS, UNIT_FIELDS } from "./fields";
import { quietButton } from "./styles";
import { TenantItem } from "./TenantItem";
import {
  addTenant,
  createUnit,
  updateProperty,
  updateUnit,
} from "./use-properties";

function Unit({
  unit: { id, label, tenants },
}: {
  unit: ManagedUnitFieldsFragment;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const current = tenants.filter(({ access }) => access !== "ENDED");
  const movedOut = tenants.filter(({ access }) => access === "ENDED");
  // The buttons of a tenant who moved out are gone, and the focus with them.
  const [endedName, setEndedName] = useState("");
  const handleEnded = (name: string) => {
    setEndedName(name);
    headingRef.current?.focus();
  };

  return (
    <section
      aria-label={label}
      className="space-y-3 rounded-md border border-slate-200 p-3"
      // The next action, whichever button starts it, makes the message old.
      onClick={(event) => {
        if (event.target instanceof HTMLButtonElement) setEndedName("");
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <h3
          ref={headingRef}
          tabIndex={-1}
          className="min-w-0 break-words font-semibold"
        >
          {label}
        </h3>
        <DetailsEditor
          label="Edit"
          title={`Edit ${label}`}
          className={quietButton}
          fields={UNIT_FIELDS}
          values={{ label }}
          save={(values) => updateUnit(id, values)}
        />
      </div>
      {/* Always there, so screen readers announce what appears in it. */}
      <p role="status" className="break-words text-sm">
        {endedName && `The tenancy of ${endedName} has ended.`}
      </p>
      {current.length === 0 ? (
        <p className="text-sm">
          No tenant here at the moment. Add the tenant first, then create an
          invitation link.
        </p>
      ) : (
        <ul aria-label={`Tenants of ${label}`} className="space-y-3">
          {current.map((tenant) => (
            <TenantItem
              key={tenant.id}
              tenant={tenant}
              onEnded={() => handleEnded(tenant.name)}
            />
          ))}
        </ul>
      )}
      <DetailsEditor
        label="Add a tenant"
        title={`Add a tenant to ${label}`}
        fields={TENANT_FIELDS}
        save={(values) => addTenant(id, values)}
      />
      {movedOut.length > 0 && (
        <>
          <h4 className="text-sm font-semibold">Moved out</h4>
          <ul aria-label={`Moved out of ${label}`} className="space-y-3">
            {movedOut.map((tenant) => (
              <TenantItem
                key={tenant.id}
                tenant={tenant}
                onEnded={() => handleEnded(tenant.name)}
              />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export function PropertyCard({
  property: { id, name, address, units },
}: {
  property: ManagedPropertyFieldsFragment;
}) {
  return (
    <Card aria-label={name}>
      <div className="flex flex-wrap items-start justify-between gap-x-4">
        <div className="min-w-0 break-words">
          <h2 className="text-lg font-semibold">{name}</h2>
          <p className="text-sm text-slate-600">{address}</p>
        </div>
        <DetailsEditor
          label="Edit"
          title={`Edit ${name}`}
          className={quietButton}
          fields={PROPERTY_FIELDS}
          values={{ name, address }}
          save={(values) => updateProperty(id, values)}
        />
      </div>
      {units.length === 0 && (
        <p className="text-sm">
          No units yet. Add each home in this property, also when it is only
          one.
        </p>
      )}
      {units.map((unit) => (
        <Unit key={unit.id} unit={unit} />
      ))}
      <DetailsEditor
        label="Add a unit"
        title={`Add a unit to ${name}`}
        fields={UNIT_FIELDS}
        save={(values) => createUnit(id, values)}
      />
    </Card>
  );
}
