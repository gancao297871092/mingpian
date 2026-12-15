Pod::Spec.new do |s|
  s.name         = "AppVersion"
  s.version      = "1.0.0"
  s.summary      = "Native app version/build bridge for RN"
  s.homepage     = "https://www.lccxin.com"
  s.license      = "Proprietary"
  s.authors      = { "lccxin" => "dev@lccxin.com" }
  s.platform     = :ios, "12.0"
  s.source       = { :path => "." }
  s.source_files = "*.{h,m}"
  s.requires_arc = true
  s.dependency "React-Core"
end
