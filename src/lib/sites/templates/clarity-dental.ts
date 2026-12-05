import { act, art, inr, sec, type StudioTemplate } from "@/lib/sites/templates/studio-kit";

/**
 * "Clarity", a dental clinic (Deskzo Sites, version 2). Its job: help a patient book with confidence.
 *
 * Art direction: calm and credible. Pale mint and white, a deep teal ink, one clear sans (Plus Jakarta Sans), soft
 * rounded corners and pill buttons, drawings of a light-filled clinic rather than smiles on stock models. The header
 * keeps "Book an appointment" in view on every page; on a phone a bar along the bottom offers Call and Book, so the two
 * things a patient came for are always one tap away. Pages: home, treatments with durations and starting prices, the
 * dentists, clinic and hours, and a booking journey that ends in a sample confirmation.
 *
 * Sample business: "Sahaj Dental Care", made up, with a placeholder phone number and an example.com address. No
 * reviews, ratings, patient counts or certifications: a clinic adds its own registration details itself.
 */

const BOOK = act("Book an appointment", "/book");
const CALL = act("Call the clinic", "tel:+910000000000");

export const CLARITY_DENTAL: StudioTemplate = {
  key: "clarity-dental",
  name: "Clarity",
  summary: "A calm dental clinic: treatments with prices, the dentists, clinic hours and an appointment journey.",
  category: { key: "dental", name: "Dental clinics" },
  tier: "PREMIUM",
  doc: {
    v: 2,
    name: "Sahaj Dental Care",
    vertical: "clinic",
    tokens: {
      colors: { bg: "#f7faf9", surface: "#e7f1ee", text: "#12302c", muted: "#476560", accent: "#0d6b61", onAccent: "#ffffff", line: "#cfe0db" },
      fonts: { heading: "jakarta", body: "jakarta" },
      radius: "round",
      buttons: "pill",
      scale: "m",
      eyebrowCase: "normal",
    },
    chrome: {
      header: { style: "clinic", announcement: "Tooth pain? Call us — we keep time for urgent visits every day we're open.", showAnnouncement: true, action: BOOK, sticky: true },
      footer: { blurb: "A family dental clinic in Indiranagar, Bengaluru. Costs explained before any treatment begins.", note: "Sample clinic, for this design's preview.", showHours: true },
    },
    pages: [
      {
        id: "home",
        slug: "home",
        title: "Home",
        inNav: true,
        kind: "standard",
        seo: { title: "Family dentist in Indiranagar", description: "Check-ups, fillings, aligners and children's dentistry. Costs explained before treatment. Book online." },
        sections: [
          sec("hero", "hero", {
            eyebrow: "Family dental clinic · Indiranagar",
            heading: "Unhurried dental care, explained before it begins",
            body: "Check-ups, fillings, aligners and children's visits. We talk you through every step, and its cost, before we start.",
            primary: BOOK,
            secondary: CALL,
            image: art("dental.reception", "A bright clinic reception with plants and a window seat"),
            note: "Open Monday to Saturday, 10 am to 7:30 pm",
          }, { layout: "split", padTop: "l", padBottom: "l", headingSize: "l" }),
          sec("expect", "features", {
            eyebrow: "",
            heading: "",
            intro: "",
            items: [
              { icon: "wallet", title: "Costs first", text: "A written estimate before any treatment.", href: "" },
              { icon: "shield", title: "Sterilised instruments", text: "Sealed and opened in front of you.", href: "" },
              { icon: "baby", title: "Children welcome", text: "Unhurried first visits for little ones.", href: "" },
              { icon: "accessibility", title: "Step-free access", text: "A lift to the first floor.", href: "" },
            ],
            columns: "4",
          }, { layout: "list", tone: "surface", padTop: "m", padBottom: "m" }),
          sec("treatments", "features", {
            eyebrow: "Treatments",
            heading: "Care for every age",
            intro: "From a child's first check-up to braces and root canals, in one clinic with the same dentists each visit.",
            items: [
              { icon: "smile", title: "Check-ups and cleaning", text: "A full check and a gentle clean, every six months.", href: "/treatments" },
              { icon: "shield", title: "Fillings and root canals", text: "Tooth-coloured fillings, and root canals done in as few sittings as possible.", href: "/treatments" },
              { icon: "sparkles", title: "Braces and clear aligners", text: "Planned with you, with the cost and time set out at the start.", href: "/treatments" },
              { icon: "sun", title: "Whitening", text: "In-clinic whitening, after a check that it suits your teeth.", href: "/treatments" },
              { icon: "baby", title: "Children's dentistry", text: "Short, friendly visits that build good habits.", href: "/treatments" },
              { icon: "clock", title: "Tooth pain, today", text: "Call us and we'll find you a time the same day we're open.", href: "/book" },
            ],
            columns: "3",
          }, { layout: "cards" }),
          sec("team", "team", { eyebrow: "Your dentists", heading: "The same faces, every visit", intro: "", people: [], showBio: false }, { layout: "cards", tone: "surface" }),
          sec("first-visit", "steps", {
            eyebrow: "Your first visit",
            heading: "What happens when you come in",
            intro: "",
            items: [
              { title: "Choose a time", text: "Online, by phone or on WhatsApp. You'll get a reminder the day before." },
              { title: "A full check-up", text: "Your dentist looks, explains what they see, and takes an X-ray only if it's needed." },
              { title: "A written plan", text: "Treatment options with costs. Take it home and decide when you're ready." },
            ],
          }, { layout: "row" }),
          sec("visit", "visit", { eyebrow: "", heading: "Find the clinic", intro: "First floor, above the pharmacy. A lift is on the left as you enter.", showMap: true, action: act("Get directions", "/visit") }, { layout: "split", tone: "surface" }),
          sec("faq", "faq", {
            eyebrow: "",
            heading: "Common questions",
            intro: "",
            items: [
              { q: "Do you see children?", a: "Yes. We see children from their first tooth. A first visit is short and mostly about getting comfortable." },
              { q: "I'm in pain. Can I come in today?", a: "Call the clinic. We keep time for urgent visits every day we're open and will tell you when we can see you." },
              { q: "Will I know the cost before treatment?", a: "Yes. You get a written estimate before any treatment, and we tell you if anything changes along the way." },
              { q: "Is there parking?", a: "There's paid parking in the lane behind the building, and the metro station is a seven-minute walk." },
            ],
          }, { layout: "accordion" }),
          sec("book-cta", "cta", { heading: "Choose a time that suits you", body: "Pick a treatment, a dentist if you have one in mind, and a time. We'll confirm by phone.", primary: BOOK, secondary: CALL, image: null }, { layout: "band" }),
        ],
      },
      {
        id: "treatments",
        slug: "treatments",
        title: "Treatments",
        inNav: true,
        kind: "standard",
        seo: { title: "Treatments and prices", description: "Every treatment we offer, how long it takes and what it starts at." },
        sections: [
          sec("t-intro", "pageIntro", { eyebrow: "Treatments", heading: "Treatments and starting prices", intro: "What each visit involves, how long it usually takes, and the price it starts at. Your dentist gives you a written estimate before any treatment.", image: null }, { layout: "plain", padBottom: "s" }),
          sec("t-list", "services", { eyebrow: "", heading: "", intro: "", services: [], showPrices: true, action: BOOK }, { layout: "list" }),
          sec("t-faq", "faq", {
            eyebrow: "",
            heading: "About costs",
            intro: "",
            items: [
              { q: "Why is it a starting price?", a: "The final cost depends on what your dentist finds — the number of teeth, the material, the number of sittings. You'll have it in writing before we start." },
              { q: "How can I pay?", a: "By UPI, card or cash at the clinic. For longer treatments such as braces, you can pay in parts as the treatment goes on." },
              { q: "Do you accept dental insurance?", a: "We give you an itemised bill to claim with your insurer. Ask us before treatment and we'll help with the paperwork." },
            ],
          }, { layout: "twoColumn", tone: "surface" }),
        ],
      },
      {
        id: "dentists",
        slug: "dentists",
        title: "Dentists",
        inNav: true,
        kind: "standard",
        seo: { title: "Our dentists", description: "Meet the dentists who'll look after you and your family." },
        sections: [
          sec("d-intro", "pageIntro", { eyebrow: "Dentists", heading: "Meet the people who'll look after you", intro: "You'll see the same dentist at each visit, unless you ask to change.", image: null }, { layout: "plain", padBottom: "s" }),
          sec("d-team", "team", { eyebrow: "", heading: "", intro: "", people: [], showBio: true }, { layout: "row" }),
          sec("d-approach", "story", {
            eyebrow: "How we work",
            heading: "Explain first, then treat",
            body: [
              "Every treatment starts with a conversation: what we see, the options, what each costs and how long it takes.",
              "If you're nervous, tell us. We'll go slowly, stop whenever you raise a hand, and never rush a decision.",
            ],
            image: art("dental.chair", "A treatment room with a dental chair by a large window"),
            action: BOOK,
          }, { layout: "imageRight", tone: "surface" }),
        ],
      },
      {
        id: "visit",
        slug: "visit",
        title: "Clinic & hours",
        inNav: true,
        kind: "standard",
        seo: { title: "Clinic address and hours", description: "Where we are, when we're open, parking and access." },
        sections: [
          sec("v-intro", "pageIntro", { eyebrow: "Visit", heading: "Clinic and hours", intro: "", image: art("dental.street", "A tree-lined street with the clinic on the first floor") }, { layout: "image" }),
          sec("v-info", "visit", { eyebrow: "", heading: "", intro: "", showMap: true, action: BOOK }, { layout: "cards" }),
          sec("v-gallery", "gallery", {
            eyebrow: "",
            heading: "Inside the clinic",
            images: [
              { image: art("dental.reception", "The reception and waiting area"), caption: "Reception" },
              { image: art("dental.chair", "A treatment room"), caption: "Treatment room" },
              { image: art("dental.kids", "A children's corner with books and blocks"), caption: "Children's corner" },
            ],
          }, { layout: "row" }),
        ],
      },
      {
        id: "book",
        slug: "book",
        title: "Book",
        inNav: false,
        kind: "standard",
        seo: { title: "Book an appointment", description: "Choose a treatment, a dentist and a time." },
        sections: [sec("booking", "bookingFlow", { heading: "Book an appointment", intro: "It takes about a minute. We'll call to confirm.", note: "We'll call you to confirm. If you need to change the time, call or reply to the confirmation." }, { layout: "default", padTop: "m" })],
      },
    ],
  },
  data: {
    v: 1,
    sample: true,
    currency: "INR",
    business: {
      phone: "+91 00000 00000",
      email: "hello@example.com",
      address: ["First floor, 21 Banyan Street", "HAL 2nd Stage"],
      area: "Indiranagar",
      city: "Bengaluru 560038",
      directions: "Seven minutes' walk from the metro station. The entrance is beside the pharmacy.",
      parking: "Paid parking in the lane behind the building.",
      access: "Step-free entrance and a lift to the first floor.",
      whatsapp: "",
    },
    hours: [1, 2, 3, 4, 5, 6].map((day) => ({ day, open: "10:00", close: "19:30" })),
    collections: [],
    products: [],
    services: [
      { id: "checkup", name: "Consultation and check-up", summary: "A full check of teeth and gums, with advice on what, if anything, needs doing.", category: "General", durationMin: 30, priceFrom: inr(500) },
      { id: "cleaning", name: "Scaling and polishing", summary: "Removes hardened plaque and surface stains. Recommended every six months.", category: "General", durationMin: 45, priceFrom: inr(1500) },
      { id: "filling", name: "Tooth-coloured filling", summary: "Repairs a cavity with a filling matched to your tooth.", category: "Restorative", durationMin: 45, priceFrom: inr(1200) },
      { id: "root-canal", name: "Root canal treatment", summary: "Saves an infected tooth. Usually one to three sittings.", category: "Restorative", durationMin: 60, priceFrom: inr(6500) },
      { id: "crown", name: "Crowns and bridges", summary: "Covers a weak tooth or replaces a missing one.", category: "Restorative", durationMin: 60, priceFrom: inr(8000) },
      { id: "aligners", name: "Clear aligners", summary: "Removable aligners. The first visit is an assessment; the price follows it.", category: "Orthodontics", durationMin: 45, priceFrom: null },
      { id: "braces", name: "Braces", summary: "Metal or ceramic braces, with monthly reviews.", category: "Orthodontics", durationMin: 45, priceFrom: inr(35000) },
      { id: "whitening", name: "In-clinic whitening", summary: "After a check-up, to make sure it suits your teeth.", category: "Cosmetic", durationMin: 90, priceFrom: inr(9000) },
      { id: "kids", name: "Children's check-up", summary: "A short, friendly visit for children, with tips for brushing at home.", category: "Children", durationMin: 30, priceFrom: inr(500) },
      { id: "extraction", name: "Tooth extraction", summary: "Simple and wisdom-tooth extractions, with aftercare explained.", category: "Surgery", durationMin: 45, priceFrom: inr(1500) },
      { id: "urgent", name: "Urgent visit for tooth pain", summary: "Relief first, then a plan. Call ahead if you can.", category: "Urgent care", durationMin: 30, priceFrom: inr(800) },
    ],
    people: [
      {
        id: "ananya",
        name: "Dr Ananya Rao",
        role: "Dentist · family and preventive care",
        bio: "Sees most of our families for check-ups, fillings and root canals. Known for explaining things twice if you need it.",
        languages: ["English", "Hindi", "Kannada"],
        qualifications: "",
        image: art("dental.dr-ananya", "Illustrated portrait of Dr Ananya Rao"),
        services: ["checkup", "cleaning", "filling", "root-canal", "crown", "whitening", "extraction", "urgent"],
        days: [1, 2, 3, 4, 5, 6],
      },
      {
        id: "vikram",
        name: "Dr Vikram Mehta",
        role: "Orthodontist · braces and aligners",
        bio: "Plans braces and aligner treatment for teenagers and adults, with the whole timeline set out at the first visit.",
        languages: ["English", "Hindi", "Gujarati"],
        qualifications: "",
        image: art("dental.dr-vikram", "Illustrated portrait of Dr Vikram Mehta"),
        services: ["checkup", "aligners", "braces"],
        days: [2, 4, 6],
      },
      {
        id: "farah",
        name: "Dr Farah Siddiqui",
        role: "Children's dentist",
        bio: "Makes first visits fun. Sees children from their first tooth, and nervous adults too.",
        languages: ["English", "Hindi", "Urdu"],
        qualifications: "",
        image: art("dental.dr-farah", "Illustrated portrait of Dr Farah Siddiqui"),
        services: ["kids", "checkup", "cleaning", "filling", "urgent"],
        days: [1, 3, 5, 6],
      },
    ],
    booking: { slotMinutes: 30, leadHours: 2, daysAhead: 21 },
    pickup: { slotMinutes: 60, leadHours: 4, daysAhead: 14 },
    shipping: { methods: [], freeOver: null },
  },
};
