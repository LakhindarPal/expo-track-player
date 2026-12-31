import ExpoModulesCore
import Foundation

struct AudioSource: Record {
  @Field var id: String? = nil
  @Field var uri: String? = nil
  @Field var headers: [String: String]? = nil
  @Field var title: String? = nil
  @Field var artist: String? = nil
  @Field var album: String? = nil
  @Field var artwork: String? = nil
  @Field var duration: Double? = nil
  @Field var isLive: Bool? = nil
  @Field var isFavorite: Bool? = nil
  @Field var mimeType: String? = nil
  @Field var expiresAt: Double? = nil
  @Field var extras: [String: Any]? = nil

  var resolvedURL: URL? {
    guard let uri, !uri.isEmpty else {
      return nil
    }
    if uri.hasPrefix("/") {
      return URL(fileURLWithPath: uri)
    }
    return URL(string: uri)
  }

  func toEventDictionary() -> [String: Any] {
    var dict: [String: Any] = [:]
    if let id { dict["id"] = id }
    if let uri { dict["uri"] = uri }
    if let headers { dict["headers"] = headers }
    if let title { dict["title"] = title }
    if let artist { dict["artist"] = artist }
    if let album { dict["album"] = album }
    if let artwork { dict["artwork"] = artwork }
    if let duration { dict["duration"] = duration }
    if let isLive { dict["isLive"] = isLive }
    if let isFavorite { dict["isFavorite"] = isFavorite }
    if let mimeType { dict["mimeType"] = mimeType }
    if let expiresAt { dict["expiresAt"] = expiresAt }
    if let extras { dict["extras"] = extras }
    return dict
  }
}
