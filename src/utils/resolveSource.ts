import { Asset } from "expo-asset";
import { Image } from "react-native";

import type { AudioMetadata, BrowseNode, Track, TrackSourcePatch } from "../types/options";

export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const isFiniteModuleId = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

function applyResolvedArtwork<T extends { artwork?: string | number }>(target: T): void {
  if (typeof target.artwork !== "number") {
    return;
  }
  if (!Number.isFinite(target.artwork)) {
    delete target.artwork;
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
  return asset.localUri || asset.uri || null;
}

export function resolveMetadata(metadata: AudioMetadata): AudioMetadata {
  if (!isPlainObject(metadata)) {
    return {};
  }
  const resolved: AudioMetadata = { ...metadata };
  applyResolvedArtwork(resolved);
  return resolved;
}

function resolveBrowseNode(node: BrowseNode): BrowseNode {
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
    resolved.children = resolved.children.filter(isPlainObject).map(resolveBrowseNode);
  }
  return resolved;
}

export function resolveBrowseTree(tree: BrowseNode[]): BrowseNode[] {
  if (!Array.isArray(tree)) {
    return [];
  }
  return tree.filter(isPlainObject).map(resolveBrowseNode);
}

export function resolveSourcePatch(patch: TrackSourcePatch): TrackSourcePatch | null {
  if (!isPlainObject(patch)) {
    return null;
  }
  const resolved: TrackSourcePatch = { ...patch };
  if (typeof resolved.uri === "number") {
    const sourceUri = isFiniteModuleId(resolved.uri) ? resolveAssetUri(resolved.uri) : null;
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
  if (!isPlainObject(source)) {
    return null;
  }

  const resolvedSource: Track = { ...source };
  applyResolvedArtwork(resolvedSource);

  if (typeof resolvedSource.uri === "number") {
    const sourceUri = isFiniteModuleId(resolvedSource.uri)
      ? resolveAssetUri(resolvedSource.uri)
      : null;
    if (!sourceUri) {
      return null;
    }
    resolvedSource.uri = sourceUri;
  }

  return resolvedSource;
}
