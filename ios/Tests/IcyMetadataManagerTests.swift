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
    #expect(received[0].0.raw == "Artist - Song")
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
    #expect(received[1].0.title == "Live")
    #expect(received[1].0.url == "https://x.io")

    manager.reset()
    manager.onMetadataReceived(fallbackRecord, currentMetadata: nil)
    #expect(received.count == 3)
    #expect(received[2].0.title == "Live")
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
      artwork: "https://example.com/default.jpg",
      isFavorite: true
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
    #expect(lastMerged?.isFavorite == true)

    // Nil currentMetadata populates directly from ICY record
    manager.reset()
    manager.onMetadataReceived(
      IcyMetadataRecord(title: "Solo", artist: "DJ", album: nil, artwork: nil, url: nil, raw: nil),
      currentMetadata: nil
    )
    #expect(lastMerged?.title == "Solo")
    #expect(lastMerged?.artist == "DJ")
    #expect(lastMerged?.album == nil)
  }

  @Test("fallback dedup signature checks every field")
  func deduplicationChecksEveryField() {
    var received: [IcyMetadataRecord] = []
    let manager = IcyMetadataManager()
    manager.listener = { record, _ in received.append(record) }

    let variants = [
      IcyMetadataRecord(title: "Show", artist: "A", album: "Al", artwork: "a.jpg", url: "u", raw: nil),
      IcyMetadataRecord(title: "Show 2", artist: "A", album: "Al", artwork: "a.jpg", url: "u", raw: nil),
      IcyMetadataRecord(title: "Show 2", artist: "B", album: "Al", artwork: "a.jpg", url: "u", raw: nil),
      IcyMetadataRecord(title: "Show 2", artist: "B", album: "Al 2", artwork: "a.jpg", url: "u", raw: nil),
      IcyMetadataRecord(title: "Show 2", artist: "B", album: "Al 2", artwork: "b.jpg", url: "u", raw: nil),
      IcyMetadataRecord(title: "Show 2", artist: "B", album: "Al 2", artwork: "b.jpg", url: "u2", raw: nil),
    ]
    for v in variants {
      manager.onMetadataReceived(v, currentMetadata: nil)
    }
    #expect(received.count == 6)
    #expect(received.map(\.title) == variants.map(\.title))
    #expect(received.map(\.artwork) == variants.map(\.artwork))
  }
}
