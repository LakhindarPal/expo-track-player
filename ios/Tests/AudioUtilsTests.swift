import Testing

@testable import ExpoTrackPlayer



@Suite("AudioUtils.getFileExtension")
struct GetFileExtensionTests {
  @Test("resolves a known audio mime type to its extension")
  func resolvesKnownMimeType() {
    #expect(AudioUtils.getFileExtension(for: "audio/mpeg") == "mp3")
    #expect(AudioUtils.getFileExtension(for: "  audio/mp4; charset=utf-8  ") == "m4a")
  }

  @Test("falls back to dat for an unrecognized mime type")
  func fallsBackToDatForUnknownMimeType() {
    #expect(AudioUtils.getFileExtension(for: "not-a-real/mime-type") == "dat")
  }
}
