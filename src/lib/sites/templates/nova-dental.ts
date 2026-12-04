import type { WebsiteSpec } from "@/lib/sites/spec";

/**
 * "Nova Dental Studio", the first design in the catalogue (dental, free): a family practice whose main
 * button on every page is "Book an appointment". Sample content only — the business is made up, and the
 * page says so nowhere because the customer's own details replace all of it before anything is published.
 *
 * Seeded by `npm run sites:seed` as version 1 of template `nova-dental`. A change after that is a new
 * version, never an edit of this one (src/lib/sites/catalogue.ts).
 */

const BOOK = { kind: "link", label: "Book an appointment", href: "/contact#book" } as const;
const CALL = { kind: "link", label: "Call the clinic", href: "/contact" } as const;

export const NOVA_DENTAL: WebsiteSpec = {
  v: 1,
  name: "Nova Dental Studio",
  theme: { accent: "#0369a1", font: "inter" },
  pages: [
    {
      slug: "home",
      inNav: true,
      doc: {
        title: "Home",
        seo: { title: "Family dentist", description: "Gentle dental care for children and adults: check-ups, cleaning, aligners and same-day help when it hurts." },
        blocks: [
          {
            id: "hero",
            type: "hero",
            props: {
              eyebrow: "Family dental clinic",
              heading: "Gentle dental care for the whole family",
              subheading: "Check-ups, cleaning, aligners and kids' first visits. Open six days a week.",
              primary: BOOK,
              secondary: CALL,
            },
          },
          {
            id: "treatments",
            type: "featureGrid",
            props: {
              heading: "Treatments",
              intro: "Everything a family needs, in one calm clinic.",
              columns: 4,
              items: [
                { icon: "check", title: "Check-ups", body: "A full check and clean every six months." },
                { icon: "sparkles", title: "Aligners", body: "Clear, removable aligners, planned with you." },
                { icon: "users", title: "Kids' dentistry", body: "Unhurried first visits that children look forward to." },
                { icon: "calendar", title: "Same-day help", body: "Tooth pain? Call us and we'll see you today." },
              ],
            },
          },
          {
            id: "doctor",
            type: "richText",
            props: {
              heading: "Meet your dentist",
              content: [{ type: "paragraph", text: "Your dentist's name, training and the way they like to work. Patients choose a clinic for the person, so say who you are." }],
            },
          },
          {
            id: "faq",
            type: "faq",
            props: {
              heading: "Questions patients ask",
              items: [
                { question: "Do you see children?", answer: ["Yes. We see children from their first tooth, and keep first visits short and friendly."] },
                { question: "What are your opening hours?", answer: ["Monday to Saturday. Your hours go here."] },
                { question: "Can I come in the same day?", answer: ["If you are in pain, call us and we will fit you in."] },
              ],
            },
          },
          { id: "cta", type: "cta", props: { heading: "Ready for your check-up?", body: "Pick a time that suits you. We'll confirm by SMS.", primary: BOOK, variant: "band" } },
        ],
      },
    },
    {
      slug: "treatments",
      inNav: true,
      doc: {
        title: "Treatments",
        seo: { title: "Treatments", description: "Check-ups, cleaning, aligners, kids' dentistry and same-day appointments." },
        blocks: [
          { id: "head", type: "pageHeader", props: { heading: "Treatments", intro: "What we do, and what to expect at each visit." } },
          {
            id: "list",
            type: "featureGrid",
            props: {
              heading: "Our treatments",
              columns: 2,
              items: [
                { icon: "check", title: "Check-up and cleaning", body: "About 40 minutes. We check every tooth and your gums, and clean." },
                { icon: "sparkles", title: "Aligners", body: "A free first consultation, then a plan and a price before anything starts." },
                { icon: "users", title: "Children", body: "From the first tooth. Parents stay in the room." },
                { icon: "shield", title: "Fillings and root canals", body: "Done gently, with the time it needs." },
              ],
            },
          },
          { id: "cta", type: "cta", props: { heading: "Not sure what you need?", body: "Book a check-up and we'll tell you.", primary: BOOK, variant: "panel" } },
        ],
      },
    },
    {
      slug: "contact",
      inNav: true,
      doc: {
        title: "Visit us",
        seo: { title: "Visit us", description: "Address, opening hours and how to book." },
        blocks: [
          { id: "head", type: "pageHeader", props: { heading: "Visit us", intro: "Your address, landmarks and parking go here." } },
          {
            id: "book",
            type: "richText",
            props: {
              anchor: "book",
              heading: "Book an appointment",
              content: [{ type: "paragraph", text: "Call us, or use the booking button once booking is switched on for your site." }],
            },
          },
          { id: "hours", type: "stats", props: { heading: "Opening hours", items: [{ value: "Mon–Fri", label: "9:30 am – 7:30 pm" }, { value: "Saturday", label: "10 am – 2 pm" }] } },
        ],
      },
    },
  ],
};
