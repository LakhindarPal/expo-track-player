internal class IcyMetadataManager {
  private var lastSignature: String?
  var listener: ((IcyMetadataRecord, Metadata?) -> Void)?
  var updateMetadataFromIcy: Bool = false

  func onMetadataReceived(_ record: IcyMetadataRecord, currentMetadata: Metadata?) {
    let signature = record.raw ?? "\(record.title ?? "")|\(record.artist ?? "")|\(record.album ?? "")|\(record.artwork ?? "")|\(record.url ?? "")"
    if signature == lastSignature {
      return
    }
    lastSignature = signature

    let merged: Metadata? = updateMetadataFromIcy
      ? Metadata(
        title: record.title ?? currentMetadata?.title,
        artist: record.artist ?? currentMetadata?.artist,
        album: record.album ?? currentMetadata?.album,
        artwork: record.artwork ?? currentMetadata?.artwork,
        isFavorite: currentMetadata?.isFavorite
      )
      : nil

    listener?(record, merged)
  }

  func reset() {
    lastSignature = nil
  }
}
