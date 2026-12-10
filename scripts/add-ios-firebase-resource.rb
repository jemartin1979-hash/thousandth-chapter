# Add the configuration to the application target (not just the filesystem).
require 'xcodeproj'
root = 'ios/App'
project = Xcodeproj::Project.open("#{root}/App.xcodeproj")
target = project.targets.find { |t| t.name == 'App' } or abort 'App target missing'
group = project.main_group.find_subpath('App', false) or abort 'App group missing'
['GoogleService-Info.plist', 'PrivacyInfo.xcprivacy'].each do |name|
  next unless File.file?("#{root}/App/#{name}")
  ref = group.files.find { |f| f.path == name } || group.new_file(name)
  target.add_resources([ref]) unless target.resources_build_phase.files_references.include?(ref)
end
project.save
