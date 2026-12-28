require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

Pod::Spec.new do |s|
  s.name           = 'ExpoTrackPlayer'
  s.version        = package['version']
  s.summary        = 'Feature-rich audio playback library for Expo'
  s.description    = 'Expo module for robust audio playback, supporting background execution, lock screen controls, autoplay, and remote media events.'
  s.author         = 'Lakhindar Pal'
  s.homepage       = 'https://github.com/LakhindarPal/expo-track-player'
  s.license        = package['license']
  s.platforms      = {
    :ios => '16.4',
    :tvos => '16.4'
  }
  s.swift_version    = '5.9'
  s.source           = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
  s.exclude_files = "Tests/**"

  s.tvos.exclude_files = [
    "Delegates/CarPlaySceneDelegate.swift",
    "Managers/CarPlayManager.swift",
  ]

  s.test_spec 'Tests' do |test_spec|
    test_spec.source_files = 'Tests/**/*.swift'
    test_spec.requires_app_host = false
    test_spec.pod_target_xcconfig = {
      'OTHER_LDFLAGS' => '$(inherited) -lc++',
    }
  end
end
