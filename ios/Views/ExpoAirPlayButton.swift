import ExpoModulesCore
import AVKit

public class ExpoAirPlayButton: ExpoView {
  private let routePickerView = AVRoutePickerView()

  public required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    addSubview(routePickerView)
  }

  public override func layoutSubviews() {
    super.layoutSubviews()
    routePickerView.frame = bounds
  }
}
