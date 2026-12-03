/**
 * A ticket's parts on a phone (owner, 29 Nov 2026): the conversation, its tasks, its meetings and its details, a tab
 * each (TicketPanes, src/components/tickets/ticket-phone.tsx). A plain module, not a client one, so the server-drawn
 * ticket page reads these classes as the strings they are.
 */
export type TicketPane = "conversation" | "tasks" | "meetings" | "details";

/**
 * Which part a section belongs to on a phone. Literal class names, so Tailwind finds them: hidden on a phone unless its
 * tab is the open one (TicketPanes sets data-pane), untouched from md up.
 */
export const PANE_CLASS: Record<TicketPane, string> = {
  conversation: "max-md:hidden max-md:group-data-[pane=conversation]/pane:block",
  tasks: "max-md:hidden max-md:group-data-[pane=tasks]/pane:block",
  meetings: "max-md:hidden max-md:group-data-[pane=meetings]/pane:block",
  details: "max-md:hidden max-md:group-data-[pane=details]/pane:block",
};
