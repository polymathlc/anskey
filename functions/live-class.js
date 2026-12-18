'use strict';

// Keep the class service and its API intact. Compose the Poly Fruits
// endpoints at the HTTP boundary, sharing the existing identity checks.
const core = require('./live-class-core');
const { withFruits } = require('./poly-fruits-route');

function createLiveClassService(options) {
  const live = core.createLiveClassService(options);
  // Simple read/write stores cannot settle a wallet atomically.
  if (typeof options.db.runTransaction !== 'function') return live;
  return { ...live, handler: withFruits(live,options.db) };
}
module.exports = { ...core, createLiveClassService };
