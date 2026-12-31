#if os(iOS) && canImport(CarPlay)
import Foundation
import CarPlay

private final class WeakCarPlayItem {
  weak var item: CPListItem?
  let trackId: String?

  init(item: CPListItem, trackId: String?) {
    self.item = item
    self.trackId = trackId
  }
}

public class CarPlayManager: NSObject {
  public static let shared = CarPlayManager()

  private var interfaceController: CPInterfaceController?
  private var browseTree: [BrowseNodeRecord] = []
  private var activeTrackId: String?
  private var displayedItems: [WeakCarPlayItem] = []

  var onPlaySiblingsRequest: (([AudioSource], Int) -> Void)?

  private override init() {
    super.init()
  }

  private func performOnMain(_ block: @escaping () -> Void) {
    if Thread.isMainThread {
      block()
    } else {
      DispatchQueue.main.async(execute: block)
    }
  }

  public func setInterfaceController(_ controller: CPInterfaceController) {
    performOnMain {
      self.interfaceController = controller
      self.updateRootTemplate(animated: false)
    }
  }

  public func clearInterfaceController(_ controller: CPInterfaceController) {
    performOnMain {
      if self.interfaceController === controller {
        self.interfaceController = nil
        self.displayedItems.removeAll()
      }
    }
  }

  func setBrowseTree(tree: [BrowseNodeRecord]) {
    performOnMain {
      self.browseTree = tree
      // Avoid blowing away an active nested navigation stack on tree updates.
      if let controller = self.interfaceController, controller.templates.count <= 1 {
        self.updateRootTemplate(animated: true)
      }
    }
  }

  func setActiveTrackId(_ id: String?) {
    performOnMain {
      self.activeTrackId = id
      self.displayedItems.removeAll { $0.item == nil }
      for entry in self.displayedItems {
        if let trackId = entry.trackId {
          entry.item?.isPlaying = (trackId == id)
        } else {
          entry.item?.isPlaying = false
        }
      }
    }
  }

  private func updateRootTemplate(animated: Bool) {
    guard let interfaceController else { return }
    displayedItems.removeAll()
    let newRoot = buildListTemplate(from: browseTree, title: "Library")
    interfaceController.setRootTemplate(newRoot, animated: animated, completion: nil)
  }

  private func buildListTemplate(from nodes: [BrowseNodeRecord], title: String) -> CPListTemplate {
    let limitedNodes = Array(nodes.prefix(CPListTemplate.maximumItemCount))
    var items: [CPListItem] = []
    let playableSources: [AudioSource] = limitedNodes.compactMap { $0.track }
    var playableCursor = 0

    for node in limitedNodes {
      let hasChildren = !(node.children?.isEmpty ?? true)
      let isPlayable = node.track != nil
      let siblingIndex: Int? = if isPlayable {
        defer { playableCursor += 1 }
        playableCursor
      } else {
        nil
      }

      let item = CPListItem(text: node.title, detailText: node.subtitle)
      item.accessoryType = hasChildren ? .disclosureIndicator : .none
      let trackId = node.track?.id ?? (isPlayable ? node.id : nil)
      if let trackId {
        item.isPlaying = (trackId == activeTrackId)
      }
      displayedItems.append(WeakCarPlayItem(item: item, trackId: trackId))

      item.handler = { [weak self] _, completion in
        guard let self else {
          completion()
          return
        }
        if let children = node.children, !children.isEmpty {
          let childTemplate = self.buildListTemplate(from: children, title: node.title)
          self.interfaceController?.pushTemplate(childTemplate, animated: true, completion: nil)
        } else if let siblingIndex {
          self.onPlaySiblingsRequest?(playableSources, siblingIndex)
        }
        completion()
      }

      items.append(item)
    }

    let section = CPListSection(items: items)
    return CPListTemplate(title: title, sections: [section])
  }
}
#endif
