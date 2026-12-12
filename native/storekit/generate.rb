# The runner already includes xcodeproj for the Capacitor app. Generate only
# the isolated simulator host and its XCTest target, never the shipping app.
require 'xcodeproj'
require 'yaml'

spec = YAML.safe_load(File.read('project.yml'))
name = spec.fetch('name')
project = Xcodeproj::Project.new("#{name}.xcodeproj")
targets = {}
spec.fetch('targets').each do |key, target|
  type = {'application' => :application, 'bundle.unit-test' => :unit_test_bundle}.fetch(target['type'])
  item = project.new_target(type, key, :ios, spec['options']['deploymentTarget']['iOS'])
  targets[key] = item
  item.build_configurations.each do |config|
    settings = spec['settings']['base'].merge(target['settings']['base'])
    settings.each { |k,v| config.build_settings[k] = v == true ? 'YES' : v }
    config.build_settings['ENABLE_TESTABILITY'] = 'YES' if config.name == 'Debug'
  end
  target.fetch('sources').each do |source|
    path = source.fetch('path')
    files = File.directory?(path) ? Dir["#{path}/*.swift"] : [path]
    abort 'Missing simulator sources' if files.empty?
    files.each do |file|
      abort 'Missing simulator file' unless File.file?(file)
      ref = project.main_group.new_file(file)
      if source['buildPhase'] == 'resources'
        item.resources_build_phase.add_file_reference(ref)
      else
        item.source_build_phase.add_file_reference(ref)
      end
    end
  end
  target.fetch('dependencies', []).each { |dep| item.add_dependency(targets.fetch(dep.fetch('target'))) }
end
project.save
scheme = Xcodeproj::XCScheme.new
tests = spec.fetch('schemes').fetch(name).fetch('test').fetch('targets').fetch(0)
scheme.configure_with_targets(targets.fetch(name), targets.fetch(tests))
scheme.save_as(project.path, name, true)
