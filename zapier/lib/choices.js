"use strict";

/**
 * The values Deskzo's API takes for its fixed lists, with what they say. The server's own lists are in
 * the Deskzo repository (src/lib/leads/source.ts, src/lib/validation/*.ts); `npm run check:zapier`
 * there checks every value here is still one Deskzo takes.
 */

const LEAD_SOURCES = {
  WEBSITE: "Website",
  REFERRAL: "Referral",
  LINKEDIN: "LinkedIn",
  CALLING: "Outbound call",
  EMAIL: "Email",
  EVENT: "Event",
  PARTNER: "Partner",
  ADVERTISEMENT: "Advertisement",
  EXISTING_CUSTOMER: "Existing customer",
  WALK_IN: "Walk-in",
  WHATSAPP: "WhatsApp",
  OTHER: "Other",
};

const LEAD_STATUSES = {
  NEW: "New",
  CONTACTED: "Contacted",
  QUALIFYING: "Qualifying",
  QUALIFIED: "Qualified",
  PROPOSAL_SENT: "Proposal sent",
  NEGOTIATION: "Negotiation",
  WON: "Won",
  LOST: "Lost",
  DISQUALIFIED: "Disqualified",
};

const CONTACT_DESIGNATIONS = {
  IT_MANAGER: "IT manager",
  PURCHASE_MANAGER: "Purchase manager",
  IT_HEAD: "IT head",
  DIRECTOR: "Director",
  CEO: "CEO",
  CIO: "CIO",
  HR: "HR",
  OTHER: "Other",
};

const PRIORITIES = { LOW: "Low", MEDIUM: "Medium", HIGH: "High", URGENT: "Urgent" };

const TICKET_TYPES = {
  PRODUCT_SUPPORT: "Product support",
  DEMO: "Demo",
  INSTALLATION: "Installation",
  TRAINING: "Training",
  OTHER: "Other",
};

module.exports = { LEAD_SOURCES, LEAD_STATUSES, CONTACT_DESIGNATIONS, PRIORITIES, TICKET_TYPES };
