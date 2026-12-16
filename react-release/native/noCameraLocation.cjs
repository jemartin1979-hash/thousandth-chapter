// VisionCamera v4 links optional CoreLocation APIs unless this CocoaPods
// setting is false. TTC does not geotag books, covers or profile photos.
function disableLocation(podfile) {
  const lines = podfile.replace(/^\s*\$VCEnableLocation\s*=.*$/gm, "");
  return "$VCEnableLocation = false\n" + lines.trimStart();
}
function withNoCameraLocation(config) {
  const {withPodfile} = require("expo/config-plugins");
  return withPodfile(config, mod => {
    mod.modResults.contents = disableLocation(mod.modResults.contents);
    return mod;
  });
}
module.exports = withNoCameraLocation;
module.exports.disableLocation = disableLocation;
