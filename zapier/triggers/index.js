"use strict";

const { hookTrigger } = require("../lib/hooks");
const { apiUrl } = require("../lib/http");
const samples = require("../lib/samples");

const leadFields = [
  { key: "id", label: "Event ID" },
  { key: "record_id", label: "Lead ID" },
  { key: "ref", label: "Lead ref" },
  { key: "title", label: "Title" },
  { key: "status", label: "Status" },
  { key: "stage__name", label: "Stage" },
  { key: "value", label: "Value", type: "number" },
  { key: "expected_close_date", label: "Expected close date", type: "datetime" },
  { key: "source", label: "Source" },
  { key: "company__name", label: "Company" },
  { key: "company__ref", label: "Company ref" },
  { key: "contact__name", label: "Contact" },
  { key: "contact__email", label: "Contact email" },
  { key: "contact__phone", label: "Contact phone" },
  { key: "owner__name", label: "Owner" },
  { key: "occurred_at", label: "When", type: "datetime" },
];

const moveFields = [
  ...leadFields,
  { key: "from__status", label: "From status" },
  { key: "from__stage__name", label: "From stage" },
  { key: "to__status", label: "To status" },
  { key: "to__stage__name", label: "To stage" },
];

const contactFields = [
  { key: "id", label: "Contact ID" },
  { key: "ref", label: "Contact ref" },
  { key: "name", label: "Name" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
  { key: "designation_name", label: "Designation" },
  { key: "company__name", label: "Company" },
  { key: "company__ref", label: "Company ref" },
];

const companyFields = [
  { key: "id", label: "Company ID" },
  { key: "ref", label: "Company ref" },
  { key: "name", label: "Name" },
  { key: "relationship_type", label: "Relationship" },
  { key: "website", label: "Website" },
  { key: "address__city", label: "City" },
  { key: "address__gstin", label: "GSTIN" },
];

const ticketFields = [
  { key: "id", label: "Event ID" },
  { key: "record_id", label: "Ticket ID" },
  { key: "ref", label: "Ticket ref" },
  { key: "title", label: "Title" },
  { key: "description", label: "Description" },
  { key: "priority", label: "Priority" },
  { key: "type", label: "Type" },
  { key: "company__name", label: "Company" },
  { key: "contact__name", label: "Contact" },
  { key: "assignee__name", label: "Assigned to" },
];

const invoiceFields = [
  { key: "id", label: "Event ID" },
  { key: "record_id", label: "Invoice ID" },
  { key: "number", label: "Invoice number" },
  { key: "total", label: "Total", type: "number" },
  { key: "currency", label: "Currency" },
  { key: "company__name", label: "Company" },
  { key: "reference", label: "Reference" },
];

/** Deskzo's events, as instant triggers. Which event each is, is Deskzo's (src/lib/api/hooks/events.ts there). */
const hookTriggers = [
  hookTrigger({
    key: "new_lead",
    event: "lead.created",
    noun: "Lead",
    label: "New Lead",
    description: "Triggers when a lead is added — by a person, a website form, the API, a booking or a lead source.",
    sample: samples.events["lead.created"],
    outputFields: leadFields,
  }),
  hookTrigger({
    key: "lead_stage_changed",
    event: "lead.stage_changed",
    noun: "Lead",
    label: "Lead Stage Changed",
    description: "Triggers when a lead moves to another stage, or another pipeline. Says where it moved from and to.",
    sample: samples.events["lead.stage_changed"],
    outputFields: moveFields,
  }),
  hookTrigger({
    key: "lead_won",
    event: "lead.won",
    noun: "Lead",
    label: "Lead Won",
    description: "Triggers when a lead moves into a won stage.",
    sample: samples.events["lead.won"],
    outputFields: moveFields,
  }),
  hookTrigger({
    key: "new_contact",
    event: "contact.created",
    noun: "Contact",
    label: "New Contact",
    description: "Triggers when a contact is added to a company, however it was added.",
    sample: samples.events["contact.created"],
    outputFields: contactFields,
  }),
  hookTrigger({
    key: "new_company",
    event: "company.created",
    noun: "Company",
    label: "New Company",
    description: "Triggers when a company is added, however it was added.",
    sample: samples.events["company.created"],
    outputFields: companyFields,
  }),
  hookTrigger({
    key: "new_ticket",
    event: "ticket.created",
    noun: "Ticket",
    label: "New Ticket",
    description: "Triggers when a helpdesk ticket is opened.",
    sample: samples.events["ticket.created"],
    outputFields: ticketFields,
  }),
  hookTrigger({
    key: "invoice_paid",
    event: "invoice.paid",
    noun: "Invoice",
    label: "Invoice Paid",
    description: "Triggers when a tax invoice is paid in full.",
    sample: samples.events["invoice.paid"],
    outputFields: invoiceFields,
  }),
];

/** For the company dropdowns in the actions — hidden, never a Zap's trigger. Newest first, a page at a time. */
const companyList = {
  key: "company_list",
  noun: "Company",
  display: { label: "Companies", description: "Lists companies, for choosing one in an action.", hidden: true },
  operation: {
    canPaginate: true,
    perform: async (z, bundle) => {
      const page = (bundle.meta && Number.isInteger(bundle.meta.page) ? bundle.meta.page : 0) + 1;
      const response = await z.request({ url: apiUrl(bundle, "/companies"), params: { page, page_size: 50 } });
      return response.data.data || [];
    },
    sample: samples.company,
  },
};

module.exports = [...hookTriggers, companyList];
