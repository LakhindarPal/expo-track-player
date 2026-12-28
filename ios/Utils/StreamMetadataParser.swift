import Foundation
import AVFoundation

internal struct StreamMetadataParser {
  private static let imageExtensions = [".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp"]

  static func parseTimedMetadata(_ items: [AVMetadataItem]) async -> IcyMetadataRecord? {
    var title: String?
    var artist: String?
    var album: String?
    var artwork: String?
    var url: String?
    var raw: String?

    for item in items {
      let value = try? await item.load(.stringValue)
      guard let value else { continue }

      if let commonKey = item.commonKey {
        switch commonKey {
        case .commonKeyTitle:
          let parsed = parseStreamTitle(value)
          title = parsed.title
          if artist == nil { artist = parsed.artist }
        case .commonKeyArtist:
          artist = value
        case .commonKeyAlbumName:
          album = value
        default:
          break
        }
      }

      if let keySpace = item.keySpace, keySpace == .icy, let key = item.key as? String {
        if key == "StreamTitle" {
          let parsed = parseStreamTitle(value)
          title = parsed.title
          if artist == nil { artist = parsed.artist }
          raw = value
        } else if key == "StreamUrl" {
          url = value
          if artwork == nil && looksLikeImageURL(value) {
            artwork = value
          }
        }
      }
    }

    if title == nil && artist == nil && album == nil && artwork == nil && url == nil && raw == nil {
      return nil
    }

    return IcyMetadataRecord(
      title: title,
      artist: artist,
      album: album,
      artwork: artwork,
      url: url,
      raw: raw
    )
  }

  static func parseStreamTitle(_ raw: String) -> (title: String?, artist: String?) {
    let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.isEmpty { return (nil, nil) }

    if let range = trimmed.range(of: " - ") {
      let artistPart = String(trimmed[..<range.lowerBound]).trimmingCharacters(in: .whitespacesAndNewlines)
      let titlePart = String(trimmed[range.upperBound...]).trimmingCharacters(in: .whitespacesAndNewlines)
      return (titlePart.isEmpty ? nil : titlePart, artistPart.isEmpty ? nil : artistPart)
    }

    return (trimmed, nil)
  }

  private static func looksLikeImageURL(_ url: String) -> Bool {
    let clean = url.components(separatedBy: "#").first?.components(separatedBy: "?").first?.lowercased() ?? ""
    return imageExtensions.contains { clean.hasSuffix($0) }
  }
}
