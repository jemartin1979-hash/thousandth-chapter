Pod::Spec.new do |s|
  s.name = 'TTCScreenshotOCR'
  s.version = '1.0.0'
  s.summary = 'On-device OCR for selected book screenshots'
  s.description = 'Recognizes user-selected local screenshots without network processing.'
  s.author = 'Salt Fork Digital'
  s.license = 'Proprietary'
  s.homepage = 'https://thethousandthchapter.com'
  s.source = { :path => '.' }
  s.platforms = { :ios => '15.1' }
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'Vision', 'ImageIO'
  s.source_files = '*.swift'
end
