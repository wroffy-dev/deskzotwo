import { note, ol, p, perm, qa, runs, setting, task, ul } from "./_build";
import type { SeedGuide } from "./types";

/**
 * Reservations — written from src/app/(dashboard)/reservations (the day, the list, tables & pages),
 * src/components/reservations (the day view, the form, the setup screen, the public widget and the guest's own
 * link), src/actions/reservations.ts (who may see, take and set up reservations), src/actions/reservations-public.ts
 * and src/lib/reservations (the times offered, the waitlist, reminders and covers).
 */
export const guide: SeedGuide = {
  slug: "help/reservations",
  title: "Reservations",
  seo: {
    title: "Reservations: table and room bookings, walk-ins and covers",
    description: "How to set up your tables, take bookings on your own reservation page, seat walk-ins, keep a waitlist, mark no-shows and count covers in {siteName}.",
    keywords: ["table reservations", "restaurant booking", "covers", "waitlist"],
  },
  guide: {
    module: "reservations",
    heading: "Reservations",
    summary: "Your tables or rooms, a page guests reserve them on, the day at a glance for the desk — seat, finish, no-show — a waitlist, and the covers you served.",
    purpose: [
      p("Reservations is for a restaurant, café or anywhere guests book a table, a room, a court or a seat. You add what can be reserved, make a page for guests to book on, and the desk works the day from one screen."),
      p("A guest chooses how many are coming, a day and a time that has room for them, and gives their name and mobile number. They get a link to change or cancel it themselves. When nothing is free, they can join the waitlist and you are told if a table comes free."),
      p(runs("The ", { b: "Reservations" }, " page is the day: every table down the side, the hours across, who is booked where, the waitlist, and the covers — the people you have seated.")),
    ],
    access: [
      ul(
        runs({ b: "The desk" }, " — people allowed to see reservations — see the day and every reservation."),
        runs({ b: "Hosts and managers" }, " — people allowed to take reservations — book guests, seat walk-ins, mark people seated, finished or no-show, and cancel."),
        runs({ b: "Whoever sets up reservations" }, " adds the tables and rooms and makes the pages guests book on."),
      ),
      p("A guest booking on your page doesn't sign in. Their own link is the key to their reservation, so it is sent only to them."),
    ],
    permissions: [
      perm("section.reservations", "Shows Reservations in the menu once it is installed, and lets people open its pages. Every role has it until an admin unticks it for one."),
      perm("reservations.view", "Shows Reservations and All reservations: the day, the waitlist, the covers and every reservation. Management and Support have it by default."),
      perm("reservations.manage", "Take reservations, seat walk-ins, mark guests seated, finished or no-show, move them and cancel. People with it are told when a guest books, changes or cancels online. Management and Support have it by default."),
      perm("reservations.setup", "Add and change tables, rooms and other things guests reserve, and make the reservation pages. Management has it by default."),
    ],
    setup: [
      p(runs("Reservations is installed from ", { b: "Settings › Marketplace" }, ". Then someone allowed to set up reservations does this once:")),
      ol(
        runs("Open ", { b: "Settings › Tables & reservation pages" }, " (or ", { b: "Tables & pages" }, " on the Reservations page)."),
        runs("Select ", { b: "Add" }, ". To add ten tables of four at once, set ", { b: "How many" }, " to 10, ", { b: "Names start with" }, " T and ", { b: "Seats" }, " 4 — you get T1 to T10. Give them an ", { b: "Area" }, ", such as Terrace, to group them."),
        runs("Select ", { b: "New page" }, ", give it an address — guests book at /reserve/ and that address — and set your hours. A restaurant can open for two sittings a day: lunch and dinner."),
        runs("Choose how long a booking holds a table, how often bookings may start, the largest party you take online, and whether to keep a waitlist."),
        runs("Copy the page's link and share it — on your website, your Google profile, or in a message."),
      ),
      note("A table is never deleted. Take it out of use instead: its past reservations stay, and it stops being offered.", "info"),
    ],
    tasks: [
      task(
        "Take a reservation on the phone",
        ol(
          runs("Open ", { b: "Front desk › Reservations" }, " and select ", { b: "New reservation" }, " — or click an empty part of a table's row at the time they want."),
          runs("Fill in ", { b: "Guests" }, ", ", { b: "When" }, " and the guest's name and mobile number. Leave ", { b: "Table" }, " on any free table that fits, or choose one."),
          runs("If you asked them, tick what they agreed to: the confirmation and a reminder on WhatsApp, and offers and news."),
          runs("Select ", { b: "Reserve" }, "."),
        ),
      ),
      task(
        "Seat a walk-in",
        ol(
          runs("On today's ", { b: "Reservations" }, " page, select ", { b: "Walk-in" }, "."),
          "Enter how many and a name. A phone number is optional.",
          runs("Select ", { b: "Seat them" }, ". They are seated now on the smallest free table that fits, or the one you chose."),
        ),
      ),
      task(
        "Seat, finish or mark a no-show",
        ol(
          "Select the reservation on the day — on its table's row, or in the list below.",
          runs("Select ", { b: "Seat" }, " when they arrive, and ", { b: "Finish" }, " when they leave. A booking a quarter of an hour late is marked ", { b: "Late" }, "."),
          runs("If they never came, select ", { b: "No-show" }, ". ", { b: "Back to booked" }, " undoes a mistake."),
        ),
      ),
      task(
        "Offer a table to the waitlist",
        ol(
          "When a table comes free, people allowed to take reservations are told if anybody is waiting for that day.",
          runs("Select the guest under ", { b: "Waitlist" }, ", call them, then ", { b: "Book a table" }, " or ", { b: "Seat" }, " and choose the table."),
        ),
      ),
      task(
        "Find a reservation and see your covers",
        ol(
          runs("Open ", { b: "Front desk › All reservations" }, "."),
          "Search by the guest's name, the last digits of their phone, or the reference (R-12), and narrow by days and status.",
          runs("The covers at the top count the people seated over those days. For covers by week or month, use ", { b: "Reports" }, " and choose Reservations."),
        ),
      ),
    ],
    settings: [
      setting(
        "Tables & reservation pages",
        "Settings › Tables & reservation pages",
        p(runs("What guests reserve — each with its seats, its area and whether it can be booked online — and the pages they book on, each with its own address, hours, how long a booking holds a table, the largest party, and a waitlist. ", { b: "Close" }, " stops a page taking bookings; reservations already made stay.")),
        note("A deposit per guest can be set on a page. It is asked only once deposits are available in your workspace; until then the page takes the booking without one.", "info"),
      ),
    ],
    faq: [
      qa("I can't see Reservations in the menu.", p("It is installed from Settings › Marketplace. If it is installed, your role may have had the section hidden in Settings › Roles & Permissions, or you aren't allowed to see reservations.")),
      qa("A guest says there were no times for their party.", p("Every table that holds their party was booked then, or the page's largest party is smaller than theirs. With the waitlist on, they could join it; or take the booking yourself — staff may give a guest any free table.")),
      qa("How does a guest change or cancel?", p("With the link on their confirmation. They can move it to another free time, change how many are coming, or cancel, until it starts. You are told each time.")),
      qa("Are reminders sent?", p("Before the booking, to guests who agreed to messages, once your workspace's message templates for reservations are set up.")),
      qa("What are covers?", p("The people seated: every party marked seated or finished, counted by how many were in it. A no-show or a cancellation isn't a cover.")),
    ],
    related: ["booking", "automate", "companies"],
  },
};
