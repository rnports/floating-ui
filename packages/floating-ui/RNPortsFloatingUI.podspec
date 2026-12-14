require 'json'

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))

Pod::Spec.new do |s|
  s.name         = 'RNPortsFloatingUI'
  s.version      = package['version']
  s.summary      = package['description']
  s.homepage     = package['homepage']
  s.license      = 'MIT'
  s.author       = 'shixianqin'
  s.platforms    = { :ios => '15.1' }
  s.source       = { :path => '.' }
  s.source_files = 'ios/**/*.{swift,m,h}'
  s.exclude_files = 'ios/Tests/**/*', 'ios/Package.swift'
  s.swift_version = '5.9'
  s.dependency 'React-Core'
end
