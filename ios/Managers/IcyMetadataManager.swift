import Foundation
import MediaPlayer

internal class IcyMetadataManager {
  private var lastSignature: String?
  var listener: ((IcyMetadataRecord, Metadata?) -> Void)?
  var updateMetadataFromIcy: Bool = false

  func onMetadataReceived(_ record: IcyMetadataRecord, currentMetadata: Metadata?) {
    let signature = record.raw ?? "\(record.title ?? "")|\(record.artist ?? "")|\(record.album ?? "")|\(record.url ?? "")"
    if signature == lastSignature {
      return
    }
    lastSignature = signature

    var merged: Metadata? = nil
    if updateMetadataFromIcy {
      merged = Metadata(
        title: record.title ?? currentMetadata?.title,
        artist: record.artist ?? currentMetadata?.artist,
        album: record.album ?? currentMetadata?.album,
        artwork: record.artwork ?? currentMetadata?.artwork
      )
      DispatchQueue.main.async {
        var nowPlaying = MPNowPlayingInfoCenter.default().nowPlayingInfo ?? [String: Any]()
        if let title = merged?.title {
          nowPlaying[MPMediaItemPropertyTitle] = title
        }
        if let artist = merged?.artist {
          nowPlaying[MPMediaItemPropertyArtist] = artist
        }
        if let album = merged?.album {
          nowPlaying[MPMediaItemPropertyAlbumTitle] = album
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nowPlaying
      }
    }

    listener?(record, merged)
  }

  func reset() {
    lastSignature = nil
  }
}
