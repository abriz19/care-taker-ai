import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";

import { Providers } from "@/providers";

export { ErrorBoundary } from "expo-router";

export default function RootLayout() {
  return (
    <Providers>
      <StatusBar style="dark" />
      <Stack />
    </Providers>
  );
}
