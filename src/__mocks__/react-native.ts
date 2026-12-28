export const Image = {
  resolveAssetSource: (source: unknown) => ({
    uri: typeof source === "string" ? source : `resolved-${source}`,
  }),
};

export const NativeModules = {};
export const Platform = { OS: "ios", select: <T>(obj: Record<string, T>) => obj.ios };
