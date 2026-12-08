// temp 0.9.x uses the old rimraf callback API for its generated, literal paths.
// Keep only that API here; never interpret a temporary directory as a glob.
const modern = require('rimraf-modern');
function optionsFor(options = {}) {
  return { glob: false, maxRetries: options.maxBusyTries ?? 6 };
}
function remove(target, options, callback) {
  if (typeof options === 'function') { callback = options; options = {}; }
  const result = modern.rimraf(target, optionsFor(options));
  if (typeof callback === 'function') { result.then(() => callback(null), callback); return; }
  return result;
}
remove.sync = (target, options) => modern.rimrafSync(target, optionsFor(options));
module.exports = remove;
