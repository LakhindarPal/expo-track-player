#if os(iOS) && canImport(CarPlay)
import Foundation
import CarPlay

public class CarPlayManager: NSObject, CPInterfaceControllerDelegate {
  public static let shared = CarPlayManager()

  private var interfaceController: CPInterfaceController?
  private var rootTemplate: CPListTemplate?
  private var browseTree: [BrowseNodeRecord] = []
  private var activeTrackId: String?

  var onPlaySiblingsRequest: (([AudioSource], Int) -> Void)?

  private override init() {
    super.init()
  }

  public func setInterfaceController(_ controller: CPInterfaceController) {
    interfaceController = controller
    interfaceController?.delegate = self
    updateRootTemplate()
  }

  func setBrowseTree(tree: [BrowseNodeRecord]) {
    browseTree = tree
    updateRootTemplate()
  }

  func setActiveTrackId(_ id: String?) {
    activeTrackId = id
  }

  private func updateRootTemplate() {
    guard let interfaceController else { return }
    let newRoot = buildListTemplate(from: browseTree, title: "Library")
    rootTemplate = newRoot
    interfaceController.setRootTemplate(newRoot, animated: true, completion: nil)
  }

  private func buildListTemplate(from nodes: [BrowseNodeRecord], title: String) -> CPListTemplate {
    var items: [CPListItem] = []

    let playableSiblings: [(id: String, source: AudioSource)] = nodes.compactMap { node in
      guard let track = node.track else { return nil }
      return (node.id, track)
    }

    for node in nodes {
      let hasChildren = !(node.children?.isEmpty ?? true)
      let isPlayable = node.track != nil

      let item = CPListItem(text: node.title, detailText: node.subtitle)
      item.accessoryType = hasChildren ? .disclosureIndicator : .none
      if let trackId = node.track?.id ?? (isPlayable ? node.id : nil) {
        item.isPlaying = (trackId == activeTrackId)
      }

      item.handler = { [weak self] _, completion in
        guard let self else {
          completion()
          return
        }
        if let children = node.children, !children.isEmpty {
          let childTemplate = self.buildListTemplate(from: children, title: node.title)
          self.interfaceController?.pushTemplate(childTemplate, animated: true, completion: nil)
        } else if isPlayable, let selectedIndex = playableSiblings.firstIndex(where: { $0.id == node.id }) {
          self.onPlaySiblingsRequest?(playableSiblings.map { $0.source }, selectedIndex)
        }
        completion()
      }

      items.append(item)
    }

    let section = CPListSection(items: items)
    return CPListTemplate(title: title, sections: [section])
  }

  public func templateWillAppear(_ aTemplate: CPTemplate, animated: Bool) {}
  public func templateDidAppear(_ aTemplate: CPTemplate, animated: Bool) {}
  public func templateWillDisappear(_ aTemplate: CPTemplate, animated: Bool) {}
  public func templateDidDisappear(_ aTemplate: CPTemplate, animated: Bool) {}
}
#endif
