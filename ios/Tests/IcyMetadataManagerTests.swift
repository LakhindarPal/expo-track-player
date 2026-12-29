import Foundation
import Testing

@testable import ExpoTrackPlayer

@Suite("IcyMetadataManager")
struct IcyMetadataManagerTests {
  @Test("deduplicates by raw and fallback signature and resets cleanly")
  func deduplicationAndReset() {
    var received: [(IcyMetadataRecord, Metadata?)] = []
    let manager = IcyMetadataManager()
    manager.updateMetadataFromIcy = false
    manager.listener = { record, merged in
      received.append((record, merged))
    }

    let rawRecord = IcyMetadataRecord(
      title: "Song",
      artist: "Artist",
      album: nil,
      artwork: nil,
      url: nil,
      raw: "Artist - Song"
    )
    manager.onMetadataReceived(rawRecord, currentMetadata: nil)
    manager.onMetadataReceived(rawRecord, currentMetadata: nil)
    #expect(received.count == 1)
    #expect(received[0].1 == nil)

    let fallbackRecord = IcyMetadataRecord(
      title: "Live",
      artist: "DJ",
      album: "Set",
      artwork: nil,
      url: "https://x.io",
      raw: nil
    )
    manager.onMetadataReceived(fallbackRecord, currentMetadata: nil)
    manager.onMetadataReceived(fallbackRecord, currentMetadata: nil)
    #expect(received.count == 2)

    manager.reset()
    manager.onMetadataReceived(fallbackRecord, currentMetadata: nil)
    #expect(received.count == 3)
  }

  @Test("merges incoming fields into currentMetadata when updateMetadataFromIcy is true")
  func mergeMetadata() {
    var lastMerged: Metadata?
    let manager = IcyMetadataManager()
    manager.updateMetadataFromIcy = true
    manager.listener = { _, merged in
      lastMerged = merged
    }

    let base = Metadata(
      title: "Station",
      artist: "Default Artist",
      album: "Radio",
      artwork: "https://example.com/default.jpg"
    )
    let record = IcyMetadataRecord(
      title: "New Track",
      artist: nil,
      album: nil,
      artwork: "https://example.com/track.jpg",
      url: nil,
      raw: "New Track"
    )

    manager.onMetadataReceived(record, currentMetadata: base)
    #expect(lastMerged?.title == "New Track")
    #expect(lastMerged?.artist == "Default Artist")
    #expect(lastMerged?.album == "Radio")
    #expect(lastMerged?.artwork == "https://example.com/track.jpg")
  }
}
