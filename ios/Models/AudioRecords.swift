import ExpoModulesCore

enum LoopMode: String, Enumerable {
  case none
  case track
  case queue
  case autoplay
}

struct Metadata: Record {
  @Field var title: String?
  @Field var artist: String?
  @Field var album: String?
  @Field var artwork: String?
  @Field var isFavorite: Bool?

  func toEventDictionary() -> [String: Any] {
    var dict: [String: Any] = [:]
    if let title { dict["title"] = title }
    if let artist { dict["artist"] = artist }
    if let album { dict["album"] = album }
    if let artwork { dict["artwork"] = artwork }
    if let isFavorite { dict["isFavorite"] = isFavorite }
    return dict
  }
}

struct RemoteControlConfig: Record {
  @Field var capabilities: [RemoteCommandType]?
  @Field var forwardInterval: Double?
  @Field var backwardInterval: Double?
  @Field var isLiveStream: Bool? = nil
}

struct SetupOptions: Record {
  @Field var contentType: AudioContentType = .music
  @Field var pauseOnDisconnect: Bool = true
  @Field var audioMixing: AudioMixingMode = .exclusive
  @Field var updateMetadataFromIcy: Bool = false
}

struct SetQueueOptions: Record {
  @Field var startIndex: Int?
  @Field var startPlaying: Bool = false
}

struct IcyMetadataRecord: Record {
  @Field var title: String?
  @Field var artist: String?
  @Field var album: String?
  @Field var artwork: String?
  @Field var url: String?
  @Field var raw: String?

  func toEventDictionary() -> [String: Any] {
    var dict: [String: Any] = [:]
    if let title { dict["title"] = title }
    if let artist { dict["artist"] = artist }
    if let album { dict["album"] = album }
    if let artwork { dict["artwork"] = artwork }
    if let url { dict["url"] = url }
    if let raw { dict["raw"] = raw }
    return dict
  }
}

struct BrowseNodeRecord: Record {
  @Field var id: String = ""
  @Field var title: String = ""
  @Field var subtitle: String?
  @Field var artwork: String?
  @Field var track: AudioSource?
  @Field var children: [BrowseNodeRecord]?
}

struct TrackSourcePatch: Record {
  @Field var uri: String?
  @Field var headers: [String: String]?
  @Field var mimeType: String?
  @Field var expiresAt: Double?
}
