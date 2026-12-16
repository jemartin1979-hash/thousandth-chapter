Pod::Spec.new do |s|
  s.name = 'TTCLegacyStorage'
  s.version = '1.0.0'
  s.summary = 'Read-only legacy device library recovery'
  s.description = 'Reads prior local device records without modifying their IndexedDB store.'
  s.author = 'Salt Fork Digital'
  s.license = 'Proprietary'
  s.homepage = 'https://thethousandthchapter.com'
  s.source = { :path => '.' }
  s.platforms = { :ios => '15.1' }
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'WebKit'
  s.source_files = '*.swift'
end
