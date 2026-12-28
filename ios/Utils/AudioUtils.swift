import AVFoundation
import UniformTypeIdentifiers
import ExpoModulesCore

struct AudioUtils {
  static func createAVPlayerItem(from source: AudioSource?) -> AVPlayerItem? {
    guard let source, let url = source.resolvedURL else {
      return nil
    }

    let finalUrl: URL
    if url.isBase64Audio {
      finalUrl = handleBase64Asset(base64String: url.absoluteString) ?? url
    } else {
      finalUrl = url
    }

    var options: [String: Any] = [:]
    if let headers = source.headers, !headers.isEmpty {
      options["AVURLAssetHTTPHeaderFieldsKey"] = headers
    }

    let asset = AVURLAsset(url: finalUrl, options: options.isEmpty ? nil : options)
    let item = AVPlayerItem(asset: asset, automaticallyLoadedAssetKeys: [.tracks, .duration])
    item.preferredForwardBufferDuration = 6.0

    if source.isLive == true {
      item.canUseNetworkResourcesForLiveStreamingWhilePaused = true
    } else {
      item.canUseNetworkResourcesForLiveStreamingWhilePaused = false
    }

    return item
  }

  static func getFileExtension(for mimeType: String) -> String {
    let clean = mimeType.components(separatedBy: ";").first?.trimmingCharacters(in: .whitespacesAndNewlines) ?? mimeType
    if let utType = UTType(mimeType: clean), let ext = utType.preferredFilenameExtension {
      return ext
    }
    return "dat"
  }

  static func handleBase64Asset(base64String: String) -> URL? {
    guard let commaIndex = base64String.firstIndex(of: ",") else {
      return nil
    }
    let header = String(base64String[..<commaIndex])
    let payload = String(base64String[base64String.index(after: commaIndex)...])
    guard let data = Data(base64Encoded: payload, options: .ignoreUnknownCharacters) else {
      return nil
    }

    var mimeType = "audio/mpeg"
    if header.hasPrefix("data:") {
      let withoutScheme = header.dropFirst("data:".count)
      if let semi = withoutScheme.firstIndex(of: ";") {
        mimeType = String(withoutScheme[..<semi])
      } else {
        mimeType = String(withoutScheme)
      }
    }

    let ext = getFileExtension(for: mimeType)
    let fileName = "etp_\(UUID().uuidString).\(ext)"
    let tempURL = FileManager.default.temporaryDirectory.appendingPathComponent(fileName)
    do {
      try data.write(to: tempURL, options: .atomic)
      return tempURL
    } catch {
      return nil
    }
  }
}

private extension URL {
  var isBase64Audio: Bool {
    absoluteString.hasPrefix("data:audio/")
  }
}
