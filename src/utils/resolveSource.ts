import { Asset } from "expo-asset";
import { Image } from "react-native";

import type { AudioMetadata, BrowseNode, Track, TrackSourcePatch } from "../types/options";

function resolveArtwork(artwork: string | number | undefined): string | undefined {
  if (typeof artwork === "number") {
    const resolved = Image.resolveAssetSource(artwork);
    return typeof resolved?.uri === "string" && resolved.uri.length > 0 ? resolved.uri : undefined;
  }
  return artwork;
}

export function resolveMetadata(metadata: AudioMetadata): AudioMetadata {
  const resolved: AudioMetadata = { ...metadata };
  if (typeof resolved.artwork === "number") {
    const artworkUri = resolveArtwork(resolved.artwork);
    if (artworkUri) {
      resolved.artwork = artworkUri;
    } else {
      delete resolved.artwork;
    }
  }
  return resolved;
}

export function resolveBrowseNode(node: BrowseNode): BrowseNode {
  const resolved: BrowseNode = { ...node };
  if (typeof resolved.artwork === "number") {
    const artworkUri = resolveArtwork(resolved.artwork);
    if (artworkUri) {
      resolved.artwork = artworkUri;
    } else {
      delete resolved.artwork;
    }
  }
  if (resolved.track !== undefined) {
    const resolvedTrack = resolveSource(resolved.track);
    if (resolvedTrack) {
      resolved.track = resolvedTrack;
    } else {
      delete resolved.track;
    }
  }
  if (Array.isArray(resolved.children)) {
    resolved.children = resolved.children.map(resolveBrowseNode);
  }
  return resolved;
}

export function resolveBrowseTree(tree: BrowseNode[]): BrowseNode[] {
  if (!Array.isArray(tree)) {
    return [];
  }
  return tree.map(resolveBrowseNode);
}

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
    const artworkUri = resolveArtwork(resolvedSource.artwork);
    if (artworkUri) {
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
