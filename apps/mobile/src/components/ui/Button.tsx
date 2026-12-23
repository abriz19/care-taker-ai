import { Pressable, StyleSheet, Text } from "react-native";

import { colors, spacing } from "@/constants/theme";

interface Props {
  title: string;
  onPress: () => void;
  disabled?: boolean;
}

export function Button({ title, onPress, disabled = false }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, disabled && styles.disabled]}
    >
      <Text style={styles.title}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
    borderRadius: 8,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.text,
  },
  disabled: { opacity: 0.5 },
  title: { color: colors.textInverse, fontWeight: "600" },
});
