"use strict";

const { apiUrl } = require("./lib/http");

/**
 * Connecting a Deskzo workspace: its address and an API key. The key is made in Deskzo, in Settings ›
 * Developers & API, by someone allowed to use the API; it acts as them, and only within the scopes it
 * was given. Zapier tests the pair against GET /api/v1/me, which answers with the key and its person.
 */
module.exports = {
  type: "custom",
  fields: [
    {
      key: "workspace_url",
      label: "Deskzo address",
      required: true,
      type: "string",
      helpText: "The address you sign in to Deskzo at, like `https://acme.deskzo.com`.",
    },
    {
      key: "api_key",
      label: "API key",
      required: true,
      type: "password",
      helpText:
        "Make one in Deskzo under **Settings › Developers & API**. Give it the scopes your Zaps need: `leads:read` for lead triggers, `leads:write` to add or change leads, `contacts:read` for new contacts, and so on. The key acts as you, and sees only what you can see.",
    },
  ],
  test: async (z, bundle) => {
    const response = await z.request({ url: apiUrl(bundle, "/me") });
    return response.data.data;
  },
  // Shown beside the connection in Zapier: who the key acts as, and its name.
  connectionLabel: (z, bundle) => {
    const me = bundle.inputData || {};
    const who = me.person && me.person.name;
    const key = me.key && me.key.name;
    return [who, key && `key “${key}”`].filter(Boolean).join(" · ");
  },
};
