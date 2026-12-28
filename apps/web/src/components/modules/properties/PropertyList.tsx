"use client";

import { LoadFailed } from "~/components/modules/managed-requests/LoadFailed";
import { DetailsEditor } from "./DetailsEditor";
import { PROPERTY_FIELDS } from "./fields";
import { PropertyCard } from "./PropertyCard";
import { createProperty, useManagedProperties } from "./use-properties";

export function PropertyList() {
  const { data, error, refetch } = useManagedProperties();
  const properties = data?.managedProperties;
  // With an older list on the screen, a change that was saved can be missing.
  const message =
    error && properties
      ? `${error.message} This list may be out of date.`
      : error?.message;

  return (
    <>
      <h1 className="text-2xl font-semibold">Properties and tenants</h1>
      <LoadFailed message={message} onRetry={() => void refetch()} />
      <p role="status">{!data && !error && "Loading…"}</p>
      {properties && (
        <>
          {properties.length === 0 && (
            <p>
              You have no properties yet. Add the first one, then its units and
              their tenants.
            </p>
          )}
          {properties.map((property) => (
            <PropertyCard key={property.id} property={property} />
          ))}
          <DetailsEditor
            label="Add a property"
            title="Add a property"
            fields={PROPERTY_FIELDS}
            save={createProperty}
          />
        </>
      )}
    </>
  );
}
