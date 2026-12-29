import { Track } from "../types";
import { resolveSource, resolveSourcePatch, resolveSources } from "../utils/resolveSource";

jest.mock("react-native", () => ({
  Platform: { OS: "ios" },
  Image: {
    resolveAssetSource: jest.fn((id: number) => ({ uri: `resolved-asset-${id}` })),
  },
}));

jest.mock("expo-asset", () => ({
  Asset: {
    fromModule: jest.fn((id: number) => ({ localUri: `local-${id}`, uri: `uri-${id}` })),
  },
}));

describe("resolveSource Unit Tests & Edge Cases", () => {
  test("resolveSource returns null for null/undefined input", () => {
    expect(resolveSource(null)).toBeNull();
    expect(resolveSource(undefined)).toBeNull();
  });

  test("resolveSource resolves numeric artwork using Image.resolveAssetSource", () => {
    const source = { id: "1", uri: "http://example.com/audio.mp3", artwork: 42, title: "Song 1" };
    const resolved = resolveSource(source);

    expect(resolved).not.toBeNull();
    expect(resolved?.artwork).toBe("resolved-asset-42");
    expect(resolved?.title).toBe("Song 1");
  });

  test("resolveSource resolves numeric module uri using Asset.fromModule", () => {
    const source = { id: "2", uri: 99, title: "Local Module Song" };
    const resolved = resolveSource(source);

    expect(resolved).not.toBeNull();
    expect(resolved?.uri).toBe("local-99");
  });

  test("resolveSources handles non-arrays and filters out null elements", () => {
    expect(resolveSources(null as unknown as Track[])).toEqual([]);
    expect(resolveSources("invalid" as unknown as Track[])).toEqual([]);

    const sources = [
      { id: "1", uri: "http://example.com/a.mp3" },
      null,
      undefined,
      { id: "2", uri: "http://example.com/b.mp3" },
    ];
    const resolved = resolveSources(sources as unknown as Track[]);
    expect(resolved).toHaveLength(2);
    expect(resolved[0].id).toBe("1");
    expect(resolved[1].id).toBe("2");
  });

  test("resolveSource returns null for numeric module uri asset if resolution fails", () => {
    const { Asset } = require("expo-asset");
    const assetFromModule = Asset.fromModule as jest.Mock;
    assetFromModule.mockImplementationOnce(() => ({ localUri: undefined, uri: undefined }));

    const source = { id: "3", uri: 123, title: "Broken Asset Song" };
    const resolved = resolveSource(source);

    expect(resolved).toBeNull();
  });

  test("resolveSource omits artwork when numeric artwork asset resolution returns no uri", () => {
    const { Image } = require("react-native");
    const imageResolveAssetSource = Image.resolveAssetSource as jest.Mock;
    imageResolveAssetSource.mockImplementationOnce(() => ({ uri: undefined }));

    const source = {
      id: "4",
      uri: "http://example.com/audio.mp3",
      artwork: 99,
      title: "Artwork Missing Song",
    };
    const resolved = resolveSource(source);

    expect(resolved).not.toBeNull();
    expect(resolved?.artwork).toBeUndefined();
  });

  test("resolveSourcePatch resolves numeric uri, preserves fields, and returns null on asset failure", () => {
    expect(
      resolveSourcePatch({
        uri: "https://example.com/fresh.mp3",
        headers: { Authorization: "Bearer token" },
        mimeType: "audio/mpeg",
        expiresAt: 123_456,
      }),
    ).toEqual({
      uri: "https://example.com/fresh.mp3",
      headers: { Authorization: "Bearer token" },
      mimeType: "audio/mpeg",
      expiresAt: 123_456,
    });

    expect(resolveSourcePatch({ headers: { "X-Key": "1" } })).toEqual({
      headers: { "X-Key": "1" },
    });

    expect(resolveSourcePatch({ uri: 77, expiresAt: 999 })).toEqual({
      uri: "local-77",
      expiresAt: 999,
    });

    const { Asset } = require("expo-asset");
    (Asset.fromModule as jest.Mock).mockImplementationOnce(() => ({
      localUri: undefined,
      uri: undefined,
    }));
    expect(resolveSourcePatch({ uri: 78 })).toBeNull();
  });
});
