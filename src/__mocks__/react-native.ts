export const Image = {
  resolveAssetSource: (source: unknown): { uri: string } | null =>
    source == null ? null : { uri: typeof source === "string" ? source : `resolved-${source}` },
};

export const NativeModules = {};
export const Platform = {
  OS: "ios",
  select<T>(obj: Partial<Record<string, T>> & { default?: T }): T | undefined {
    return obj[this.OS] ?? obj.default;
  },
};
