import { Asset } from "expo-asset";
import { Image } from "react-native";

import type { AudioMetadata, BrowseNode, Track, TrackSourcePatch } from "../types/options";

function applyResolvedArtwork<T extends { artwork?: string | number }>(target: T): void {
  if (typeof target.artwork !== "number") {
    return;
  }
  const resolved = Image.resolveAssetSource(target.artwork);
  if (typeof resolved?.uri === "string" && resolved.uri.length > 0) {
    target.artwork = resolved.uri;
  } else {
    delete target.artwork;
  }
}

function resolveAssetUri(assetId: number): string | null {
  const asset = Asset.fromModule(assetId);
  return asset.localUri ?? asset.uri ?? null;
}

export function resolveMetadata(metadata: AudioMetadata): AudioMetadata {
  const resolved: AudioMetadata = { ...metadata };
  applyResolvedArtwork(resolved);
  return resolved;
}

export function resolveBrowseNode(node: BrowseNode): BrowseNode {
  const resolved: BrowseNode = { ...node };
  applyResolvedArtwork(resolved);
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
    const sourceUri = resolveAssetUri(resolved.uri);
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
  applyResolvedArtwork(resolvedSource);

  if (typeof resolvedSource.uri === "number") {
    const sourceUri = resolveAssetUri(resolvedSource.uri);
    if (!sourceUri) {
      return null;
    }
    resolvedSource.uri = sourceUri;
  }

  return resolvedSource;
}
