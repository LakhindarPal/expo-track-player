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
}

struct RemoteControlConfig: Record {
  @Field var capabilities: [String]?
  @Field var forwardInterval: Double?
  @Field var backwardInterval: Double?
  @Field var isLiveStream: Bool? = false
}

struct SetupOptions: Record {
  @Field var contentType: String = "music"
  @Field var pauseOnDisconnect: Bool = true
  @Field var audioMixing: String = "exclusive"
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
}

struct BrowseNodeRecord: Record {
  @Field var id: String = ""
  @Field var title: String = ""
  @Field var subtitle: String?
  @Field var artwork: String?
  @Field var track: AudioSource?
  @Field var extras: [String: Any]?
  @Field var children: [BrowseNodeRecord]?
}

struct TrackSourcePatch: Record {
  @Field var uri: String?
  @Field var headers: [String: String]?
  @Field var mimeType: String?
  @Field var expiresAt: Double?
}
