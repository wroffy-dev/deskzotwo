"use strict";

/**
 * The Zapier app against a stand-in Deskzo (nock): every request is answered here, and any other leaves
 * the test failing — nothing goes to Deskzo, to Zapier or anywhere else.
 *
 *   npm test
 */

// Before zapier-platform-core loads: a test run, so it keeps its memory log to itself.
process.env.NODE_ENV = "test";

const { describe, it, before, after, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
// nock 15 is an ES module: its default export, when required.
const nockModule = require("nock");
const nock = nockModule.default || nockModule;
const zapier = require("zapier-platform-core");
const { compileApp, validateApp } = require("zapier-platform-core/src/tools/schema");
const App = require("../index");
const { workspaceOrigin } = require("../lib/http");

const appTester = zapier.createAppTester(App);
const ORIGIN = "https://acme.deskzo.example";
const KEY = "dzk_0123456789abcdef0123.dzs_not_a_real_secret";
const authData = { workspace_url: "acme.deskzo.example/", api_key: KEY };
const deskzo = () => nock(ORIGIN, { reqheaders: { authorization: `Bearer ${KEY}` } });

before(() => nock.disableNetConnect());
afterEach(() => {
  const left = nock.pendingMocks();
  nock.cleanAll();
  assert.deepEqual(left, [], "every expected request was made");
});
after(() => nock.enableNetConnect());

describe("the app", () => {
  it("is a valid Zapier app", () => {
    assert.deepEqual(validateApp(compileApp(App)), []);
  });

  it("has the triggers, actions and searches asked for", () => {
    assert.deepEqual(Object.keys(App.triggers).sort(), ["company_list", "invoice_paid", "lead_stage_changed", "lead_won", "new_company", "new_contact", "new_lead", "new_ticket"]);
    assert.deepEqual(Object.keys(App.creates).sort(), ["create_contact", "create_lead", "create_task", "create_ticket", "update_lead"]);
    assert.deepEqual(Object.keys(App.searches).sort(), ["find_company", "find_contact"]);
    for (const [key, trigger] of Object.entries(App.triggers)) {
      if (key !== "company_list") assert.equal(trigger.operation.type, "hook", `${key} is an instant trigger`);
    }
  });

  it("takes a workspace address however it is written, and only ever uses https", () => {
    assert.equal(workspaceOrigin("acme.deskzo.com"), "https://acme.deskzo.com");
    assert.equal(workspaceOrigin(" https://acme.deskzo.com/leads?x=1 "), "https://acme.deskzo.com");
    assert.equal(workspaceOrigin("http://crm.acme.in"), "https://crm.acme.in");
    assert.throws(() => workspaceOrigin(""), /Enter your Deskzo address/);
    assert.throws(() => workspaceOrigin("ftp://acme.deskzo.com"), /https/);
  });
});

describe("connecting", () => {
  it("tests the key against /api/v1/me and labels the connection", async () => {
    deskzo()
      .get("/api/v1/me")
      .reply(200, { data: { key: { id: "dzk_0123456789abcdef0123", name: "Zapier", scopes: ["leads:read"] }, person: { id: "u1", name: "Priya Sharma", email: "priya@acme.example", role: "SALES" } } });
    const me = await appTester(App.authentication.test, { authData });
    assert.equal(me.person.name, "Priya Sharma");
    const label = await appTester(App.authentication.connectionLabel, { authData, inputData: me });
    assert.equal(label, "Priya Sharma · key “Zapier”");
  });

  it("says what is wrong when the key is", async () => {
    deskzo().get("/api/v1/me").reply(401, { error: { code: "unauthorized", message: "The API key is missing, wrong, expired or revoked." } });
    await assert.rejects(appTester(App.authentication.test, { authData }), /revoked\. Reconnect Deskzo with a working key/);
  });
});

describe("instant triggers", () => {
  const trigger = App.triggers.new_lead.operation;
  const targetUrl = "https://hooks.zapier.example/hooks/standard/1/abc/";

  it("subscribe: posts the event and Zapier's address, and keeps the hook's id and secret", async () => {
    deskzo()
      .post("/api/v1/hooks", { event: "lead.created", target_url: targetUrl })
      .reply(201, { data: { id: "hook_1", event: "lead.created", target_url: targetUrl, status: "active", secret: "dzh_secret" } });
    const kept = await appTester(trigger.performSubscribe, { authData, targetUrl });
    assert.equal(kept.id, "hook_1");
    assert.equal(kept.secret, "dzh_secret");
  });

  it("subscribe: Deskzo's refusal, in its words", async () => {
    deskzo()
      .post("/api/v1/hooks")
      .reply(403, { error: { code: "integration_off", message: "Zapier is switched off for this company. An admin can switch it back on in Settings › Integrations." } });
    await assert.rejects(appTester(trigger.performSubscribe, { authData, targetUrl }), /Zapier is switched off for this company/);
  });

  it("each trigger subscribes to its own event", async () => {
    const events = { new_lead: "lead.created", lead_stage_changed: "lead.stage_changed", lead_won: "lead.won", new_contact: "contact.created", new_company: "company.created", new_ticket: "ticket.created", invoice_paid: "invoice.paid" };
    for (const [key, event] of Object.entries(events)) {
      deskzo().post("/api/v1/hooks", { event, target_url: targetUrl }).reply(201, { data: { id: `hook_${key}`, event, secret: "dzh_x" } });
      const kept = await appTester(App.triggers[key].operation.performSubscribe, { authData, targetUrl });
      assert.equal(kept.id, `hook_${key}`);
    }
  });

  it("unsubscribe: removes the hook — and one already gone is fine", async () => {
    deskzo().delete("/api/v1/hooks/hook_1").reply(200, { data: { id: "hook_1", removed: true } });
    assert.deepEqual(await appTester(trigger.performUnsubscribe, { authData, subscribeData: { id: "hook_1" } }), { id: "hook_1", removed: true });
    deskzo().delete("/api/v1/hooks/hook_2").reply(404, { error: { code: "not_found", message: "No hook by that id was made with this key." } });
    assert.deepEqual(await appTester(trigger.performUnsubscribe, { authData, subscribeData: { id: "hook_2" } }), { id: "hook_2", removed: false });
  });

  it("unsubscribe: any other failure is an error", async () => {
    deskzo().delete("/api/v1/hooks/hook_3").reply(500, { error: { code: "server_error", message: "Something went wrong." } });
    await assert.rejects(appTester(trigger.performUnsubscribe, { authData, subscribeData: { id: "hook_3" } }), /Something went wrong/);
  });

  const occurrence = {
    id: "evt_1",
    event: "lead.created",
    occurred_at: "2026-12-04T10:00:00.000Z",
    data: { id: "lead_1", ref: "LEAD-000001", title: "Microsoft 365 for 25", company: { ref: "COM-000001", name: "Zenith Pharma" } },
  };
  const body = JSON.stringify(occurrence);
  const signed = (secret, timestamp = "1764842400") => ({
    "Http-X-Deskzo-Timestamp": timestamp,
    "Http-X-Deskzo-Signature": crypto.createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex"),
    "Http-Content-Type": "application/json",
  });

  it("a signed post: the record's fields at the top, with the event's own id", async () => {
    const items = await appTester(trigger.perform, {
      authData,
      subscribeData: { id: "hook_1", secret: "dzh_secret" },
      cleanedRequest: occurrence,
      rawRequest: { method: "POST", headers: signed("dzh_secret"), content: body },
    });
    assert.equal(items.length, 1);
    assert.equal(items[0].id, "evt_1");
    assert.equal(items[0].record_id, "lead_1");
    assert.equal(items[0].ref, "LEAD-000001");
    assert.equal(items[0].event, "lead.created");
    assert.equal(items[0].company.name, "Zenith Pharma");
  });

  it("a post signed with another secret, or not at all, is dropped", async () => {
    const forged = await appTester(trigger.perform, {
      authData,
      subscribeData: { id: "hook_1", secret: "dzh_secret" },
      cleanedRequest: occurrence,
      rawRequest: { method: "POST", headers: signed("dzh_someone_else"), content: body },
    });
    assert.deepEqual(forged, []);
    const unsigned = await appTester(trigger.perform, {
      authData,
      subscribeData: { id: "hook_1", secret: "dzh_secret" },
      cleanedRequest: occurrence,
      rawRequest: { method: "POST", headers: { "Http-Content-Type": "application/json" }, content: body },
    });
    assert.deepEqual(unsigned, []);
    const tampered = await appTester(trigger.perform, {
      authData,
      subscribeData: { id: "hook_1", secret: "dzh_secret" },
      cleanedRequest: occurrence,
      rawRequest: { method: "POST", headers: signed("dzh_secret"), content: body.replace("Microsoft", "Google") },
    });
    assert.deepEqual(tampered, []);
  });

  it("a post of another event is not this trigger's", async () => {
    const other = await appTester(trigger.perform, { authData, cleanedRequest: { ...occurrence, event: "lead.won" } });
    assert.deepEqual(other, []);
  });

  it("samples: the latest of the event, in the same shape and with the same ids as the posts", async () => {
    deskzo()
      .get("/api/v1/events")
      .query({ event: "lead.stage_changed", limit: "3" })
      .reply(200, {
        data: [
          {
            id: "evt_9",
            event: "lead.stage_changed",
            occurred_at: "2026-12-04T10:00:00.000Z",
            data: { id: "lead_1", ref: "LEAD-000001", status: "PROPOSAL_SENT" },
            from: { status: "QUALIFYING", stage: { id: "s1", key: "qualifying", name: "Qualifying" }, pipeline_id: "p" },
            to: { status: "PROPOSAL_SENT", stage: { id: "s2", key: "proposal_sent", name: "Proposal sent" }, pipeline_id: "p" },
          },
        ],
      });
    const items = await appTester(App.triggers.lead_stage_changed.operation.performList, { authData });
    assert.equal(items[0].id, "evt_9");
    assert.equal(items[0].record_id, "lead_1");
    assert.equal(items[0].from.stage.name, "Qualifying");
    assert.equal(items[0].to.status, "PROPOSAL_SENT");
  });

  it("each trigger's sample has an id, as Zapier needs", () => {
    for (const [key, t] of Object.entries(App.triggers)) assert.ok(t.operation.sample && t.operation.sample.id, `${key} has a sample with an id`);
  });
});

describe("actions", () => {
  it("Create Lead: the fields filled in, a date as a day, a value as a number", async () => {
    deskzo()
      .post("/api/v1/leads", { company: "COM-000001", title: "Firewall renewal", value: 150000.5, expected_close_date: "2026-12-31", source: "WEBSITE" })
      .reply(201, { data: { id: "lead_2", ref: "LEAD-000002", title: "Firewall renewal" } });
    const lead = await appTester(App.creates.create_lead.operation.perform, {
      authData,
      inputData: { company: "COM-000001", title: " Firewall renewal ", value: "1,50,000.50", expected_close_date: "2026-12-31T00:00:00+05:30", source: "WEBSITE", contact: "", owner: "  " },
    });
    assert.equal(lead.ref, "LEAD-000002");
  });

  it("Create Lead: Deskzo's refusal names the field", async () => {
    deskzo()
      .post("/api/v1/leads")
      .reply(400, { error: { code: "invalid_request", message: "Some fields aren't right.", fields: { company: "No company by that ref." } } });
    await assert.rejects(appTester(App.creates.create_lead.operation.perform, { authData, inputData: { company: "COM-404", title: "X deal" } }), /Some fields aren't right\. \(company: No company by that ref\.\)/);
  });

  it("Create Contact", async () => {
    deskzo()
      .post("/api/v1/contacts", { company: "COM-000001", name: "Anita Rao", email: "anita@zenith.example", phone: "+91 90000 11111", designation: "CIO", is_primary: true })
      .reply(201, { data: { id: "c1", ref: "CON-000001", name: "Anita Rao" } });
    const contact = await appTester(App.creates.create_contact.operation.perform, {
      authData,
      inputData: { company: "COM-000001", name: "Anita Rao", email: "anita@zenith.example", phone: "+91 90000 11111", designation: "CIO", is_primary: "true" },
    });
    assert.equal(contact.ref, "CON-000001");
  });

  it("Create Task, with a checklist", async () => {
    deskzo()
      .post("/api/v1/tasks", { title: "Send the quote", due_date: "2026-12-10", priority: "HIGH", lead: "LEAD-000002", checklist: ["Check the seats", "Attach the PO"] })
      .reply(201, { data: { id: "t1", title: "Send the quote" } });
    const task = await appTester(App.creates.create_task.operation.perform, {
      authData,
      inputData: { title: "Send the quote", due_date: "2026-12-10", priority: "HIGH", lead: "LEAD-000002", checklist: ["Check the seats", " ", "Attach the PO"] },
    });
    assert.equal(task.id, "t1");
  });

  it("Create Ticket", async () => {
    deskzo()
      .post("/api/v1/tickets", { company: "COM-000001", title: "Can't sign in", contact: "CON-000001", priority: "URGENT", type: "PRODUCT_SUPPORT" })
      .reply(201, { data: { id: "tk1", ref: "TCK-000001" } });
    const ticket = await appTester(App.creates.create_ticket.operation.perform, {
      authData,
      inputData: { company: "COM-000001", title: "Can't sign in", contact: "CON-000001", priority: "URGENT", type: "PRODUCT_SUPPORT" },
    });
    assert.equal(ticket.ref, "TCK-000001");
  });

  it("Update Lead: its fields, then its stage — the lead as it ends up", async () => {
    deskzo().patch("/api/v1/leads/LEAD-000002", { value: 175000, expected_close_date: "2027-01-15" }).reply(200, { data: { ref: "LEAD-000002", value: 175000, status: "QUALIFYING" } });
    deskzo().post("/api/v1/leads/LEAD-000002/stage", { status: "WON" }).reply(200, { data: { ref: "LEAD-000002", value: 175000, status: "WON" } });
    const lead = await appTester(App.creates.update_lead.operation.perform, {
      authData,
      inputData: { lead: "LEAD-000002", value: "175000", expected_close_date: "2027-01-15", status: "WON" },
    });
    assert.equal(lead.status, "WON");
  });

  it("Update Lead: a stage by key wins over a status; only the move when nothing else changes", async () => {
    deskzo().post("/api/v1/leads/LEAD-000002/stage", { stage: "lost_to_competitor", lost_reason: "Went with another partner" }).reply(200, { data: { ref: "LEAD-000002", status: "LOST" } });
    const lead = await appTester(App.creates.update_lead.operation.perform, {
      authData,
      inputData: { lead: "LEAD-000002", stage: "lost_to_competitor", status: "WON", lost_reason: "Went with another partner" },
    });
    assert.equal(lead.status, "LOST");
  });

  it("Update Lead: nothing to change is said, not sent", async () => {
    await assert.rejects(appTester(App.creates.update_lead.operation.perform, { authData, inputData: { lead: "LEAD-000002" } }), /Nothing to change/);
  });
});

describe("searches", () => {
  const rahul = { id: "c1", ref: "CON-000456", name: "Rahul Mehta", email: "Rahul@Acme.example", phone: "+91 98765 43210", company: { id: "co1", ref: "COM-000123", name: "Acme" } };
  const rahulOld = { id: "c2", ref: "CON-000457", name: "Rahul M", email: "rahul@acme.example.org", phone: "+91 98765 43211", company: { id: "co2", ref: "COM-000124", name: "Acme Old" } };

  it("Find Contact by email: the one with exactly that email, case aside", async () => {
    deskzo().get("/api/v1/contacts").query({ search: "rahul@acme.example", page_size: "100" }).reply(200, { data: [rahulOld, rahul] });
    const found = await appTester(App.searches.find_contact.operation.perform, { authData, inputData: { email: " RAHUL@acme.example " } });
    assert.deepEqual(found.map((c) => c.ref), ["CON-000456"]);
  });

  it("Find Contact by phone: by its last ten digits, however written", async () => {
    deskzo().get("/api/v1/contacts").query({ search: "09876543210", page_size: "100" }).reply(200, { data: [] });
    deskzo().get("/api/v1/contacts").query({ search: "3210", page_size: "100" }).reply(200, { data: [rahul, rahulOld] });
    const found = await appTester(App.searches.find_contact.operation.perform, { authData, inputData: { phone: "09876543210" } });
    assert.deepEqual(found.map((c) => c.ref), ["CON-000456"]);
  });

  it("Find Contact: nobody is an empty answer, not an error", async () => {
    deskzo().get("/api/v1/contacts").query({ search: "nobody@acme.example", page_size: "100" }).reply(200, { data: [] });
    assert.deepEqual(await appTester(App.searches.find_contact.operation.perform, { authData, inputData: { email: "nobody@acme.example" } }), []);
  });

  it("Find Contact: something to look for is needed", async () => {
    await assert.rejects(appTester(App.searches.find_contact.operation.perform, { authData, inputData: { phone: "12" } }), /Give an email or a phone/);
  });

  it("Find Company by a contact's email: that contact's company", async () => {
    deskzo().get("/api/v1/contacts").query({ search: "rahul@acme.example", page_size: "100" }).reply(200, { data: [rahul] });
    deskzo().get("/api/v1/companies/COM-000123").reply(200, { data: { id: "co1", ref: "COM-000123", name: "Acme" } });
    const found = await appTester(App.searches.find_company.operation.perform, { authData, inputData: { email: "rahul@acme.example" } });
    assert.deepEqual(found.map((c) => c.ref), ["COM-000123"]);
  });

  it("Find Company by name: the exact name first", async () => {
    deskzo()
      .get("/api/v1/companies")
      .query({ search: "Acme", page_size: "25" })
      .reply(200, { data: [{ ref: "COM-000124", name: "Acme Old" }, { ref: "COM-000123", name: "acme" }] });
    const found = await appTester(App.searches.find_company.operation.perform, { authData, inputData: { name: "Acme" } });
    assert.deepEqual(found.map((c) => c.ref), ["COM-000123", "COM-000124"]);
  });

  it("the company dropdown: a page of companies at a time", async () => {
    deskzo().get("/api/v1/companies").query({ page: "2", page_size: "50" }).reply(200, { data: [{ id: "co1", ref: "COM-000123", name: "Acme" }] });
    const rows = await appTester(App.triggers.company_list.operation.perform, { authData, meta: { page: 1 } });
    assert.equal(rows[0].ref, "COM-000123");
  });
});
