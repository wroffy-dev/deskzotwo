"use strict";

const { apiUrl, dayOf, filled, numberOf } = require("../lib/http");
const { LEAD_SOURCES, LEAD_STATUSES, CONTACT_DESIGNATIONS, PRIORITIES, TICKET_TYPES } = require("../lib/choices");
const samples = require("../lib/samples");

/**
 * Deskzo's actions: each a call to its public API with the connection's key, which acts as its person —
 * so what they may not do in Deskzo, the Zap may not do either, and Deskzo says why.
 */

/** A company: chosen from the list, found by a search step, or given as its ref (COM-000123) or id. */
const companyField = (required) => ({
  key: "company",
  label: "Company",
  required,
  dynamic: "company_list.ref.name",
  search: "find_company.ref",
  helpText: "Pick one, use a **Find Company** step, or give its ref (like `COM-000123`) or ID.",
});

const personField = (key, label, helpText) => ({ key, label, required: false, helpText });

const post = async (z, bundle, path, body) => {
  const response = await z.request({ method: "POST", url: apiUrl(bundle, path), body });
  return response.data.data;
};

const createLead = {
  key: "create_lead",
  noun: "Lead",
  display: { label: "Create Lead", description: "Adds a lead to a company, in the main pipeline unless the key's person's team has its own." },
  operation: {
    inputFields: [
      companyField(true),
      { key: "title", label: "Title", required: true, helpText: "What the deal is, like “Microsoft 365 for 25 people”." },
      { key: "contact", label: "Contact", required: false, search: "find_contact.ref", helpText: "The company's contact, by ref (like `CON-000456`) or ID — or use a **Find Contact** step." },
      { key: "value", label: "Value", required: false, type: "number", helpText: "In the workspace's currency." },
      { key: "expected_close_date", label: "Expected close date", required: false, type: "datetime" },
      { key: "description", label: "Description", required: false, type: "text" },
      personField("owner", "Owner", "A Deskzo user's email or ID. Left empty, the workspace's assignment rules choose."),
      { key: "source", label: "Source", required: false, choices: LEAD_SOURCES },
      { key: "source_detail", label: "Source detail", required: false, helpText: "Which form, campaign or page, in a few words." },
    ],
    perform: (z, bundle) => {
      const d = bundle.inputData;
      return post(
        z,
        bundle,
        "/leads",
        filled({
          company: d.company,
          title: d.title,
          contact: d.contact,
          value: numberOf(d.value, "Value"),
          expected_close_date: dayOf(d.expected_close_date),
          description: d.description,
          owner: d.owner,
          source: d.source,
          source_detail: d.source_detail,
        }),
      );
    },
    sample: samples.lead,
  },
};

const createContact = {
  key: "create_contact",
  noun: "Contact",
  display: { label: "Create Contact", description: "Adds a contact to a company." },
  operation: {
    inputFields: [
      companyField(true),
      { key: "name", label: "Name", required: true },
      { key: "email", label: "Email", required: false },
      { key: "phone", label: "Phone", required: false, helpText: "With the country code, like +91 98765 43210." },
      { key: "designation", label: "Designation", required: false, choices: CONTACT_DESIGNATIONS },
      { key: "designation_name", label: "Designation name", required: false, helpText: "One of the workspace's own designations, by name." },
      { key: "linkedin_url", label: "LinkedIn URL", required: false },
      { key: "is_primary", label: "Primary contact?", required: false, type: "boolean" },
    ],
    perform: (z, bundle) => {
      const d = bundle.inputData;
      return post(
        z,
        bundle,
        "/contacts",
        filled({
          company: d.company,
          name: d.name,
          email: d.email,
          phone: d.phone,
          designation: d.designation,
          designation_name: d.designation_name,
          linkedin_url: d.linkedin_url,
          is_primary: d.is_primary === undefined || d.is_primary === "" ? undefined : d.is_primary === true || d.is_primary === "true",
        }),
      );
    },
    sample: samples.contact,
  },
};

const createTask = {
  key: "create_task",
  noun: "Task",
  display: { label: "Create Task", description: "Adds a task — the key's person's own, unless it is given to someone else." },
  operation: {
    inputFields: [
      { key: "title", label: "Title", required: true },
      { key: "description", label: "Description", required: false, type: "text" },
      { key: "due_date", label: "Due date", required: false, type: "datetime" },
      { key: "priority", label: "Priority", required: false, choices: PRIORITIES },
      personField("assignee", "Assign to", "A Deskzo user's email or ID. Left empty, the key's person."),
      companyField(false),
      { key: "lead", label: "Lead", required: false, helpText: "A lead's ref (like `LEAD-000789`) or ID — from a lead trigger, say." },
      { key: "ticket", label: "Ticket", required: false, helpText: "A ticket's ref (like `TCK-000321`) or ID." },
      { key: "checklist", label: "Checklist", required: false, list: true, helpText: "Steps to tick off, one a line." },
    ],
    perform: (z, bundle) => {
      const d = bundle.inputData;
      const checklist = Array.isArray(d.checklist) ? d.checklist.map((s) => String(s).trim()).filter(Boolean) : undefined;
      return post(
        z,
        bundle,
        "/tasks",
        filled({
          title: d.title,
          description: d.description,
          due_date: dayOf(d.due_date),
          priority: d.priority,
          assignee: d.assignee,
          company: d.company,
          lead: d.lead,
          ticket: d.ticket,
          checklist,
        }),
      );
    },
    sample: samples.task,
  },
};

const createTicket = {
  key: "create_ticket",
  noun: "Ticket",
  display: { label: "Create Ticket", description: "Opens a helpdesk ticket for a company." },
  operation: {
    inputFields: [
      companyField(true),
      { key: "title", label: "Title", required: true },
      { key: "description", label: "Description", required: false, type: "text" },
      { key: "contact", label: "Contact", required: false, search: "find_contact.ref", helpText: "Who raised it: a contact's ref or ID — or use a **Find Contact** step." },
      { key: "type", label: "Type", required: false, choices: TICKET_TYPES },
      { key: "priority", label: "Priority", required: false, choices: PRIORITIES },
      personField("assignee", "Assign to", "A Deskzo user's email or ID."),
    ],
    perform: (z, bundle) => {
      const d = bundle.inputData;
      return post(z, bundle, "/tickets", filled({ company: d.company, title: d.title, description: d.description, contact: d.contact, type: d.type, priority: d.priority, assignee: d.assignee }));
    },
    sample: samples.ticket,
  },
};

const updateLead = {
  key: "update_lead",
  noun: "Lead",
  display: { label: "Update Lead", description: "Changes a lead's title, value, close date, description or contact, and moves it to another stage. Only what is filled in changes." },
  operation: {
    inputFields: [
      { key: "lead", label: "Lead", required: true, helpText: "The lead's ref (like `LEAD-000789`) or ID — from a lead trigger, say." },
      { key: "title", label: "Title", required: false },
      { key: "value", label: "Value", required: false, type: "number" },
      { key: "expected_close_date", label: "Expected close date", required: false, type: "datetime" },
      { key: "description", label: "Description", required: false, type: "text" },
      { key: "contact", label: "Contact", required: false, search: "find_contact.ref", helpText: "A contact's ref or ID." },
      { key: "stage", label: "Move to stage", required: false, helpText: "A stage's key or ID, as in Deskzo's Settings › Pipeline. Or choose a status below instead." },
      { key: "status", label: "Move to status", required: false, choices: LEAD_STATUSES, helpText: "The first stage with this meaning. Ignored when a stage is given." },
      { key: "lost_reason", label: "Why it was lost", required: false, helpText: "When moving it to a lost stage." },
    ],
    perform: async (z, bundle) => {
      const d = bundle.inputData;
      const ref = encodeURIComponent(String(d.lead || "").trim());
      if (!ref) throw new z.errors.Error("Say which lead — its ref or ID.", "invalid_request", 400);
      const changes = filled({
        title: d.title,
        value: numberOf(d.value, "Value"),
        expected_close_date: dayOf(d.expected_close_date),
        description: d.description,
        contact: d.contact,
      });
      const move = filled(d.stage ? { stage: d.stage, lost_reason: d.lost_reason } : { status: d.status, lost_reason: d.lost_reason });
      const moving = !!(move.stage || move.status);
      if (!Object.keys(changes).length && !moving) {
        throw new z.errors.Error("Nothing to change — fill in at least one field, or a stage to move it to.", "invalid_request", 400);
      }
      let lead = null;
      if (Object.keys(changes).length) {
        const response = await z.request({ method: "PATCH", url: apiUrl(bundle, `/leads/${ref}`), body: changes });
        lead = response.data.data;
      }
      if (moving) {
        const response = await z.request({ method: "POST", url: apiUrl(bundle, `/leads/${ref}/stage`), body: move });
        lead = response.data.data;
      }
      return lead;
    },
    sample: samples.lead,
  },
};

module.exports = [createLead, createContact, createTask, createTicket, updateLead];
