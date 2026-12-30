import Testing

@testable import ExpoTrackPlayer

@Suite("StreamMetadataParser")
struct StreamMetadataParserTests {
  @Test("splits artist and title on hyphen separator")
  func splitsArtistAndTitle() {
    let parsed = StreamMetadataParser.parseStreamTitle("Daft Punk - One More Time")
    #expect(parsed.artist == "Daft Punk")
    #expect(parsed.title == "One More Time")
  }

  @Test("returns trimmed title when separator is missing")
  func handlesTitleOnly() {
    let parsed = StreamMetadataParser.parseStreamTitle("  Live Radio Show  ")
    #expect(parsed.artist == nil)
    #expect(parsed.title == "Live Radio Show")
  }

  @Test("handles empty input and trims before separator lookup")
  func handlesEmptyAndEdgeSeparators() {
    let empty = StreamMetadataParser.parseStreamTitle("   ")
    #expect(empty.artist == nil)
    #expect(empty.title == nil)

    // Trimming strips outer spaces before searching for " - ", so leading/trailing hyphens stay in title.
    let leading = StreamMetadataParser.parseStreamTitle(" - Only Title")
    #expect(leading.artist == nil)
    #expect(leading.title == "- Only Title")

    let trailing = StreamMetadataParser.parseStreamTitle("Only Artist - ")
    #expect(trailing.artist == nil)
    #expect(trailing.title == "Only Artist -")
  }

  @Test("splits on first separator when multiple exist")
  func splitsOnFirstSeparator() {
    let parsed = StreamMetadataParser.parseStreamTitle("Artist - Song - Remix")
    #expect(parsed.artist == "Artist")
    #expect(parsed.title == "Song - Remix")
  }
}
