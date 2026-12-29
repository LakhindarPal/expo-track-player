import { Asset } from "expo-asset";
import { Image } from "react-native";

import type { Track, TrackSourcePatch } from "../types/options";

export function resolveSourcePatch(patch: TrackSourcePatch): TrackSourcePatch | null {
  const resolved: TrackSourcePatch = { ...patch };
  if (typeof resolved.uri === "number") {
    const asset = Asset.fromModule(resolved.uri);
    const sourceUri = asset.localUri ?? asset.uri;
    if (!sourceUri) {
      return null;
    }
    resolved.uri = sourceUri;
  }
  return resolved;
}

export function resolveSources(sources: Track[]): Track[] {
  if (!Array.isArray(sources)) {
    return [];
  }
  return sources
    .map((source) => resolveSource(source))
    .filter((source): source is Track => source != null);
}

export function resolveSource(source?: Track | null): Track | null {
  if (source == null) {
    return null;
  }

  const resolvedSource: Track = { ...source };

  if (typeof resolvedSource.artwork === "number") {
    const resolved = Image.resolveAssetSource(resolvedSource.artwork);
    const artworkUri = resolved?.uri;
    if (typeof artworkUri === "string" && artworkUri.length > 0) {
      resolvedSource.artwork = artworkUri;
    } else {
      delete resolvedSource.artwork;
    }
  }

  if (typeof resolvedSource.uri === "number") {
    const asset = Asset.fromModule(resolvedSource.uri);
    const sourceUri = asset.localUri ?? asset.uri;
    if (!sourceUri) {
      return null;
    }
    resolvedSource.uri = sourceUri;
  }

  return resolvedSource;
}
