'use strict';
const availablePlatforms = ['android', 'ios', 'web'];
function checkedPlatforms(input, fail) {
  if (!Array.isArray(input) || !input.length || input.length > 3 || input.some(p => !availablePlatforms.includes(p))) {
    fail('invalid-argument', 'Select the testing platforms.');
  }
  return [...new Set(input)];
}
function instructions(platforms) {
  const items = [];
  if (platforms.includes('android')) items.push('Android: The organizer must add your Google Play email to the internal test. Then open https://play.google.com/apps/testing/com.thethousandthchapter.app with that Google account, join the test and follow the installation link. No developer account is required. Full step-by-step guide: https://thethousandthchapter.com/testing/android');
  if (platforms.includes('ios')) items.push('iPhone or iPad: Install Apple’s free TestFlight app (https://apps.apple.com/us/app/testflight/id899247664). No paid Apple Developer membership is required. We currently use internal TestFlight testing. First accept the Apple App Store Connect invitation using your regular Apple Account. Then, once the organizer adds you to the testing group, open the separate TestFlight invitation on your device, accept it and tap Install. Do not purchase a developer membership. Full step-by-step guide: https://thethousandthchapter.com/testing/ios');
  if (platforms.includes('web')) items.push('Web: Open https://thousandth-chapter-dev.web.app in your browser.');
  return items.join('\n\n');
}
module.exports={checkedPlatforms,instructions};
