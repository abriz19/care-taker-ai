import { ActivityIndicator, StyleSheet, Text } from "react-native";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorMessage } from "@/components/ui/ErrorMessage";
import { colors } from "@/constants/theme";
import { useHealth } from "./use-health";

export function HealthStatus() {
  const { data, error, isPending, isFetching, refetch } = useHealth();

  return (
    <Card>
      <Text accessibilityRole="header" style={styles.title}>
        Backend
      </Text>
      {isPending && <ActivityIndicator accessibilityLabel="Checking" />}
      {error && <ErrorMessage error={error} />}
      {data && !error && (
        <>
          <Text style={styles.text}>Status: {data.health.status}</Text>
          <Text style={styles.text}>Database: {data.health.database}</Text>
        </>
      )}
      <Button
        title="Check again"
        disabled={isFetching}
        onPress={() => void refetch()}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 18, fontWeight: "600", color: colors.text },
  text: { color: colors.text },
});
