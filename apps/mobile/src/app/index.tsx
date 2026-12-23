import { Stack } from "expo-router";
import { ScrollView, StyleSheet } from "react-native";

import { colors, spacing } from "@/constants/theme";
import { HealthStatus } from "@/features/health/HealthStatus";

export default function HomeScreen() {
  return (
    <>
      <Stack.Screen options={{ title: "care-taker-ai" }} />
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
        contentInsetAdjustmentBehavior="automatic"
      >
        <HealthStatus />
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: colors.background },
  content: { padding: spacing.md },
});
