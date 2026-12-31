import { Track } from "../types";
import {
  resolveBrowseTree,
  resolveMetadata,
  resolveSource,
  resolveSourcePatch,
  resolveSources,
} from "../utils/resolveSource";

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

  test("resolveMetadata resolves numeric artwork and removes it on failed resolution", () => {
    expect(resolveMetadata({ title: "Song", artwork: 10 })).toEqual({
      title: "Song",
      artwork: "resolved-asset-10",
    });
    expect(resolveMetadata({ title: "Remote", artwork: "https://example.com/a.jpg" })).toEqual({
      title: "Remote",
      artwork: "https://example.com/a.jpg",
    });

    const { Image } = require("react-native");
    (Image.resolveAssetSource as jest.Mock).mockImplementationOnce(() => ({ uri: "" }));
    expect(resolveMetadata({ title: "Missing Art", artwork: 11 })).toEqual({
      title: "Missing Art",
    });
  });

  test("resolveBrowseTree resolves nested nodes, artwork, and tracks without dropping folders on failed tracks", () => {
    expect(resolveBrowseTree(null as never)).toEqual([]);

    const { Image } = require("react-native");
    const { Asset } = require("expo-asset");
    const imgMock = Image.resolveAssetSource as jest.Mock;
    const assetMock = Asset.fromModule as jest.Mock;
    imgMock.mockClear();
    assetMock.mockClear();
    imgMock.mockImplementationOnce(() => ({ uri: undefined }));
    assetMock.mockImplementationOnce(() => ({ localUri: undefined, uri: undefined }));

    const input = [
      {
        id: "broken-art-folder",
        title: "Folder",
        artwork: 5,
        children: [
          {
            id: "broken-track",
            title: "Broken",
            track: { id: "t-bad", uri: 6 },
          },
          {
            id: "valid-track",
            title: "Valid",
            artwork: 7,
            track: { id: "t-ok", uri: 8, artwork: 9 },
          },
          null as never,
        ],
      },
    ];
    const resolved = resolveBrowseTree(input);

    expect(imgMock.mock.calls).toEqual([[5], [7], [9]]);
    expect(assetMock.mock.calls).toEqual([[6], [8]]);
    // Input objects are not mutated
    expect(input[0].artwork).toBe(5);
    expect(resolved).toEqual([
      {
        id: "broken-art-folder",
        title: "Folder",
        children: [
          { id: "broken-track", title: "Broken" },
          {
            id: "valid-track",
            title: "Valid",
            artwork: "resolved-asset-7",
            track: { id: "t-ok", uri: "local-8", artwork: "resolved-asset-9" },
          },
        ],
      },
    ]);
  });

  test("handles non-finite numbers, null resolveAssetSource, localUri fallback, and non-plain objects", () => {
    const { Image } = require("react-native");
    const { Asset } = require("expo-asset");
    expect(resolveSource({ id: "nf", uri: Number.NaN as never })).toBeNull();
    expect(resolveSource({ id: "inf", uri: Infinity as never })).toBeNull();
    expect(resolveSource({ id: "nf-art", uri: "ok.mp3", artwork: Number.NaN as never })).toEqual({
      id: "nf-art",
      uri: "ok.mp3",
    });
    expect(resolveSource({ id: "inf-art", uri: "ok.mp3", artwork: Infinity as never })).toEqual({
      id: "inf-art",
      uri: "ok.mp3",
    });
    expect(resolveSource([] as never)).toBeNull();
    expect(resolveSourcePatch([] as never)).toBeNull();
    expect(resolveMetadata([] as never)).toEqual({});

    (Image.resolveAssetSource as jest.Mock).mockReturnValueOnce(null);
    expect(resolveSource({ id: "null-art", uri: "ok.mp3", artwork: 12 })).toEqual({
      id: "null-art",
      uri: "ok.mp3",
    });

    (Asset.fromModule as jest.Mock).mockReturnValueOnce({
      localUri: null,
      uri: "https://fallback.example/a.mp3",
    });
    expect(resolveSource({ id: "fb", uri: 55 })).toEqual({
      id: "fb",
      uri: "https://fallback.example/a.mp3",
    });
  });
});
