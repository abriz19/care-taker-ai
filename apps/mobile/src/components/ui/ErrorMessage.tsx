import { StyleSheet, Text } from "react-native";

import { colors } from "@/constants/theme";

export function ErrorMessage({ error }: { error: Error }) {
  return (
    <Text accessibilityRole="alert" style={styles.text}>
      {error.message}
    </Text>
  );
}

const styles = StyleSheet.create({ text: { color: colors.danger } });
