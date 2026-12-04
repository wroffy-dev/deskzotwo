"use strict";

const { version } = require("./package.json");
const { version: platformVersion } = require("zapier-platform-core");
const authentication = require("./authentication");
const { addApiKey, handleErrors } = require("./lib/http");
const triggers = require("./triggers");
const creates = require("./creates");
const searches = require("./searches");

/**
 * Deskzo for Zapier. Instant triggers through Deskzo's REST hooks, actions and searches through its public
 * API (/api/v1), with an API key made in Deskzo's Settings › Developers & API. README.md says how to try it
 * and how it is pushed to Zapier.
 */

const byKey = (list) => Object.fromEntries(list.map((item) => [item.key, item]));

module.exports = {
  version,
  platformVersion,
  authentication,
  beforeRequest: [addApiKey],
  afterResponse: [handleErrors],
  triggers: byKey(triggers),
  creates: byKey(creates),
  searches: byKey(searches),
};
