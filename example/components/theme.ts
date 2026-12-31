import { useColorScheme } from "react-native";

export interface ThemeColors {
  bg: string;
  surface: string;
  surfaceSubtle: string;
  border: string;
  borderStrong: string;
  borderSubtle: string;
  text: string;
  textMuted: string;
  textSubtle: string;
  textDisabled: string;
  iconMuted: string;
  accent: string;
  accentSoft: string;
  accentText: string;
  danger: string;
  badgeRemoteBg: string;
  badgeRemoteText: string;
  badgeLocalBg: string;
  badgeLocalText: string;
  badgeLiveBg: string;
  badgeLiveText: string;
}

const lightColors: ThemeColors = {
  bg: "#F8FAFC",
  surface: "#FFFFFF",
  surfaceSubtle: "#F8FAFC",
  border: "#E2E8F0",
  borderStrong: "#CBD5E1",
  borderSubtle: "#F1F5F9",
  text: "#0F172A",
  textMuted: "#64748B",
  textSubtle: "#475569",
  textDisabled: "#94A3B8",
  iconMuted: "#64748B",
  accent: "#4F46E5",
  accentSoft: "#E0E7FF",
  accentText: "#4338CA",
  danger: "#DC2626",
  badgeRemoteBg: "#EFF6FF",
  badgeRemoteText: "#1D4ED8",
  badgeLocalBg: "#ECFDF5",
  badgeLocalText: "#047857",
  badgeLiveBg: "#FEF2F2",
  badgeLiveText: "#DC2626",
};

const darkColors: ThemeColors = {
  bg: "#0B0F19",
  surface: "#151B2B",
  surfaceSubtle: "#1E2638",
  border: "#263046",
  borderStrong: "#364159",
  borderSubtle: "#1E2638",
  text: "#F1F5F9",
  textMuted: "#94A3B8",
  textSubtle: "#CBD5E1",
  textDisabled: "#64748B",
  iconMuted: "#94A3B8",
  accent: "#6366F1",
  accentSoft: "#312E81",
  accentText: "#C7D2FE",
  danger: "#F87171",
  badgeRemoteBg: "#1E3A5F",
  badgeRemoteText: "#93C5FD",
  badgeLocalBg: "#064E3B",
  badgeLocalText: "#6EE7B7",
  badgeLiveBg: "#451A1A",
  badgeLiveText: "#FCA5A5",
};

export function useTheme() {
  const isDark = useColorScheme() === "dark";
  return {
    isDark,
    colorScheme: (isDark ? "dark" : "light") as "dark" | "light",
    colors: isDark ? darkColors : lightColors,
  };
}
