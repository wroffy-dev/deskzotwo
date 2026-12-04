"use strict";

/**
 * Samples for the Zap editor, before a workspace has one of its own — the shape Deskzo's API gives, as
 * its documentation's examples (src/lib/api/openapi.ts in the Deskzo repository) do.
 */

const at = "2026-10-17T09:30:00.000Z";
const company = { id: "cm2k9x0aa0001deskzo0001", ref: "COM-000123", name: "Acme Chemicals India Pvt Ltd" };
const person = { id: "cm2k9x0aa0002deskzo0002", name: "Priya Sharma" };

const lead = {
  id: "cm2k9x0aa0005deskzo0005",
  ref: "LEAD-000789",
  title: "Microsoft 365 for 25 people",
  description: "Renewal plus five more seats.",
  status: "QUALIFYING",
  stage: { id: "cm2k9x0aa0006deskzo0006", key: "qualifying", name: "Qualifying" },
  pipeline: { id: "lpip_sales", key: "sales", name: "Sales" },
  value: 150000,
  expected_close_date: "2026-11-15",
  source: "WEBSITE",
  source_detail: "API",
  score: 72,
  lost_reason: null,
  company,
  contact: { id: "cm2k9x0aa0004deskzo0004", ref: "CON-000456", name: "Rahul Mehta", email: "rahul@acme.example", phone: "+91 98765 43210" },
  owner: person,
  custom_fields: {},
  created_at: at,
  updated_at: at,
};

const contact = {
  id: "cm2k9x0aa0004deskzo0004",
  ref: "CON-000456",
  name: "Rahul Mehta",
  designation: "IT_MANAGER",
  designation_name: "IT Manager",
  email: "rahul@acme.example",
  phone: "+91 98765 43210",
  linkedin_url: null,
  is_primary: true,
  receives_documents: true,
  left_at: null,
  company,
  custom_fields: {},
  created_at: at,
  updated_at: at,
};

const companyRecord = {
  ...company,
  relationship_type: "CLIENT",
  stage: "CUSTOMER",
  website: "https://acme.example",
  linkedin_url: null,
  industry: { id: "cm2k9x0aa0003deskzo0003", name: "Chemicals" },
  tags: ["key-account"],
  source: "REFERRAL",
  payment_terms: "NET_30",
  employee_count: 250,
  owner: person,
  account_manager: person,
  address: { label: "Head Office", line: "Plot 12, MIDC", city: "Mumbai", state: "Maharashtra", pincode: "400093", country: "India", gstin: "27AAACA1234A1Z5" },
  custom_fields: {},
  contacts: [contact],
  created_at: at,
  updated_at: at,
};

const ticket = {
  id: "cm2k9x0aa0010deskzo0010",
  ref: "TCK-000321",
  title: "Can't sign in to Outlook",
  description: "Since this morning, for three people.",
  status: "OPEN",
  priority: "HIGH",
  type: "PRODUCT_SUPPORT",
  company,
  contact: { id: "cm2k9x0aa0004deskzo0004", ref: "CON-000456", name: "Rahul Mehta" },
  order: null,
  assignee: person,
  opened_by: person,
  resolved_at: null,
  created_at: at,
  updated_at: at,
};

const task = {
  id: "cm2k9x0aa0008deskzo0008",
  title: "Send the renewal quote",
  description: null,
  status: "TODO",
  priority: "HIGH",
  done: false,
  done_at: null,
  due_date: "2026-10-20",
  assignee: person,
  set_by: person,
  about: { company, lead: null, ticket: null },
  checklist: [{ id: "cm2k9x0aa0009deskzo0009", title: "Check the seat count", done: false }],
  created_at: at,
  updated_at: at,
};

const invoice = {
  id: "cm2k9x0aa0014deskzo0014",
  number: "INV/2026-27/0042",
  status: "PAID",
  issue_date: "2026-10-17",
  due_date: "2026-11-16",
  currency: "INR",
  company,
  salesperson: person,
  reference: "PO-2026-118",
  total: 292050,
  created_at: at,
};

/** A trigger's sample: what the hook posts, as the trigger hands it on (src/lib/hooks.js → itemOf). */
const occurrence = (id, event, record, extra = {}) => ({ ...record, id, record_id: record.id, event, occurred_at: at, ...extra });

const stage = (status, key, name) => ({ status, stage: { id: `stage_${key}`, key, name }, pipeline_id: "lpip_sales" });

module.exports = {
  lead,
  contact,
  company: companyRecord,
  ticket,
  task,
  invoice,
  events: {
    "lead.created": occurrence("cm2k9x0aa0016deskzo0016", "lead.created", lead),
    "lead.stage_changed": occurrence("cm2k9x0aa0017deskzo0017", "lead.stage_changed", { ...lead, status: "PROPOSAL_SENT", stage: { id: "stage_proposal", key: "proposal_sent", name: "Proposal sent" } }, {
      from: stage("QUALIFYING", "qualifying", "Qualifying"),
      to: stage("PROPOSAL_SENT", "proposal_sent", "Proposal sent"),
    }),
    "lead.won": occurrence("cm2k9x0aa0018deskzo0018", "lead.won", { ...lead, status: "WON", stage: { id: "stage_won", key: "won", name: "Won" } }, {
      from: stage("NEGOTIATION", "negotiation", "Negotiation"),
      to: stage("WON", "won", "Won"),
    }),
    "contact.created": occurrence(contact.id, "contact.created", contact),
    "company.created": occurrence(companyRecord.id, "company.created", companyRecord),
    "ticket.created": occurrence("cm2k9x0aa0019deskzo0019", "ticket.created", ticket),
    "invoice.paid": occurrence("cm2k9x0aa0020deskzo0020", "invoice.paid", invoice),
  },
};
