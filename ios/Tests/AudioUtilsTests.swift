import Testing
import AVFoundation
import AudioToolbox

@testable import ExpoTrackPlayer



@Suite("AudioUtils.getFileExtension")
struct GetFileExtensionTests {
  @Test
  func `resolves a known audio mime type to its extension`() {
    #expect(AudioUtils.getFileExtension(for: "audio/mpeg") == "mp3")
  }

  @Test
  func `falls back to dat for an unrecognized mime type`() {
    #expect(AudioUtils.getFileExtension(for: "not-a-real/mime-type") == "dat")
  }
}
