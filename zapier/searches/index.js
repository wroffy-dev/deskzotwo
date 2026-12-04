"use strict";

const { apiUrl } = require("../lib/http");
const samples = require("../lib/samples");

/**
 * Finding a contact or a company by email or phone, as the key's person can see them.
 *
 * Deskzo's lists take a search, which finds a word anywhere in a name, an email or a phone. A search step
 * wants the one that *is* that email or number, so the list's answers are narrowed here: an email
 * matched whole (case aside), a phone by its last ten digits — "+91 98765 43210", "098765-43210" and
 * "9876543210" are the same number.
 */

const emailKey = (value) => String(value || "").trim().toLowerCase();

/** A phone by its last ten digits; shorter numbers whole. Null when it has fewer than six digits. */
function phoneKey(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.length < 6) return null;
  return digits.slice(-10);
}

async function listContacts(z, bundle, search) {
  const response = await z.request({ url: apiUrl(bundle, "/contacts"), params: { search, page_size: 100 } });
  return response.data.data || [];
}

/** The contacts with exactly this email, or this phone. */
async function contactsMatching(z, bundle, { email, phone }) {
  if (email) {
    const want = emailKey(email);
    const rows = await listContacts(z, bundle, want);
    const found = rows.filter((c) => emailKey(c.email) === want);
    if (found.length) return found;
  }
  const want = phoneKey(phone);
  if (want) {
    // A phone is stored as it was typed, spaces and all — searched by its last four digits, then matched whole.
    const tries = [String(phone).trim(), want.slice(-4)];
    for (const search of [...new Set(tries)]) {
      const rows = await listContacts(z, bundle, search);
      const found = rows.filter((c) => phoneKey(c.phone) === want);
      if (found.length) return found;
    }
  }
  return [];
}

const findContact = {
  key: "find_contact",
  noun: "Contact",
  display: { label: "Find Contact", description: "Finds a contact by email or phone." },
  operation: {
    inputFields: [
      { key: "email", label: "Email", required: false },
      { key: "phone", label: "Phone", required: false, helpText: "Matched by its last ten digits, however it is written." },
    ],
    perform: async (z, bundle) => {
      const { email, phone } = bundle.inputData;
      if (!emailKey(email) && !phoneKey(phone)) throw new z.errors.Error("Give an email or a phone number to look for.", "invalid_request", 400);
      return contactsMatching(z, bundle, { email, phone });
    },
    sample: samples.contact,
  },
};

const findCompany = {
  key: "find_company",
  noun: "Company",
  display: { label: "Find Company", description: "Finds a company by one of its contacts' email or phone, or by its name." },
  operation: {
    inputFields: [
      { key: "email", label: "Contact email", required: false, helpText: "The company of the contact with this email." },
      { key: "phone", label: "Contact phone", required: false, helpText: "The company of the contact with this phone number." },
      { key: "name", label: "Company name", required: false, helpText: "Or the company by its name." },
    ],
    perform: async (z, bundle) => {
      const { email, phone, name } = bundle.inputData;
      if (!emailKey(email) && !phoneKey(phone) && !String(name || "").trim()) {
        throw new z.errors.Error("Give a contact's email or phone, or the company's name, to look for.", "invalid_request", 400);
      }
      if (emailKey(email) || phoneKey(phone)) {
        const contacts = await contactsMatching(z, bundle, { email, phone });
        const refs = [...new Set(contacts.map((c) => c.company && (c.company.ref || c.company.id)).filter(Boolean))];
        if (refs.length) {
          const companies = [];
          for (const ref of refs.slice(0, 5)) {
            const response = await z.request({ url: apiUrl(bundle, `/companies/${encodeURIComponent(ref)}`), skipThrowForStatus: true });
            // One the key's person can't open is left out, not an error.
            if (response.status === 200 && response.data && response.data.data) companies.push(response.data.data);
          }
          if (companies.length) return companies;
        }
      }
      const wanted = String(name || "").trim();
      if (!wanted) return [];
      const response = await z.request({ url: apiUrl(bundle, "/companies"), params: { search: wanted, page_size: 25 } });
      const rows = response.data.data || [];
      // The one by exactly that name first.
      const same = (c) => String(c.name || "").trim().toLowerCase() === wanted.toLowerCase();
      return [...rows.filter(same), ...rows.filter((c) => !same(c))];
    },
    sample: samples.company,
  },
};

module.exports = [findContact, findCompany];
