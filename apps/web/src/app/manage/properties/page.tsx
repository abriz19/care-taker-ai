import type { Metadata } from "next";

import { PropertyList } from "~/components/modules/properties/PropertyList";

export const metadata: Metadata = { title: "Properties and tenants" };

export default function PropertiesPage() {
  return <PropertyList />;
}
