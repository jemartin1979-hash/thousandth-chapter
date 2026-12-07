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
  if (platforms.includes('android')) items.push('Android: The organizer must add your Google Play email to the internal test. Then open https://play.google.com/apps/testing/com.thethousandthchapter.app with that Google account and join the test.');
  if (platforms.includes('ios')) items.push('iPhone or iPad: The organizer will invite your Apple account using TestFlight. Install TestFlight and accept Apple’s invitation to install the app.');
  if (platforms.includes('web')) items.push('Web: Open https://thousandth-chapter-dev.web.app in your browser.');
  return items.join('\n\n');
}
module.exports={checkedPlatforms,instructions};
