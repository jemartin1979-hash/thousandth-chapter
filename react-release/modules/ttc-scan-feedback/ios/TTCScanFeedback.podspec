Pod::Spec.new do |s|
  s.name = 'TTCScanFeedback'
  s.version = '1.0.0'
  s.summary = 'Local ISBN scanner feedback'
  s.description = 'Plays the TTC scan receipt and rejection tones.'
  s.author = 'Salt Fork Digital'
  s.license = 'Proprietary'
  s.homepage = 'https://thethousandthchapter.com'
  s.source = { :path => '.' }
  s.platforms = { :ios => '15.1' }
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'AVFoundation'
  s.source_files = '*.swift'
  s.resources = '*.wav'
end
