/**
 * "Chat on WhatsApp" and sharing a number (owner's inbox plan, Phase 1 — "Website WhatsApp button, links and QR
 * code"; src/lib/inbox/whatsapp-button.ts):
 *
 *   A. A website bubble's WhatsApp button saves and reads back; a long message, a missing or malformed number is
 *      refused; what's stored badly is read as off; a WhatsApp number never has one.
 *   B. Which number: a WhatsApp number the whole team answers, switched on, with its country code — another bubble,
 *      a number that's gone, a rep's own, a switched-off one or one without a code is refused.
 *   C. What the website is told: the number's digits and the message, and nothing else of the channel.
 *   D. The link: wa.me with the digits, and the message encoded.
 *   E. Static: the save checks the number, the bubble's config goes through publicWhatsAppButton, the widget builds
 *      the link from the digits alone, and the share card draws its QR code in the browser.
 *
 *   npm run check:inbox-whatsapp-button
 *
 * Pure: no database, nothing sent.
 */
import { readFileSync } from "node:fs";
import { DEFAULT_WHATSAPP_TEXT, INBOX_LIMITS, channelSettings, checkChannelSettings, defaultChannelSettings } from "@/lib/inbox/settings";
import { buttonNumberRefusal, publicWhatsAppButton, waDigits, waLink, type ButtonNumber } from "@/lib/inbox/whatsapp-button";
import { WIDGET_SCRIPT } from "@/lib/inbox/widget-script";

let failed = 0;
let passed = 0;
function ok(name: string, cond: boolean, detail?: unknown) {
  if (cond) {
    passed++;
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.log(` FAIL  ${name}${detail === undefined ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
  }
}
const read = (path: string) => readFileSync(path, "utf8");

const NUMBER_ID = "cm0wanumber000000001";
const team: ButtonNumber = { id: NUMBER_ID, kind: "WHATSAPP", active: true, ownerUserId: null, displayPhone: "+91 98765 43210" };

console.log("\nA. Saving and reading the option");
const web = defaultChannelSettings("WEB");
ok("off by default, with the default message", !web.whatsappButton.on && web.whatsappButton.channelId === null && web.whatsappButton.text === DEFAULT_WHATSAPP_TEXT);
const saved = checkChannelSettings({ ...web, whatsappButton: { on: true, channelId: ` ${NUMBER_ID} `, text: "  Hi,   I saw your pricing page  " } }, "WEB");
ok("a button with a number saves", saved.ok, saved);
if (saved.ok) {
  ok("the number's id is trimmed and kept", saved.settings.whatsappButton.channelId === NUMBER_ID, saved.settings.whatsappButton);
  ok("the message is trimmed, its spaces folded", saved.settings.whatsappButton.text === "Hi, I saw your pricing page", saved.settings.whatsappButton);
  const back = channelSettings(JSON.parse(JSON.stringify(saved.settings)), "WEB");
  ok("what was saved reads back the same", JSON.stringify(back.whatsappButton) === JSON.stringify(saved.settings.whatsappButton), back.whatsappButton);
}
const long = checkChannelSettings({ ...web, whatsappButton: { on: true, channelId: NUMBER_ID, text: "x".repeat(INBOX_LIMITS.whatsappText + 1) } }, "WEB");
ok("a message over 200 characters is refused", !long.ok && /under 200 characters/.test(long.error), long);
const exact = checkChannelSettings({ ...web, whatsappButton: { on: true, channelId: NUMBER_ID, text: "x".repeat(INBOX_LIMITS.whatsappText) } }, "WEB");
ok("a message of exactly 200 characters saves", exact.ok, exact);
const noNumber = checkChannelSettings({ ...web, whatsappButton: { on: true, channelId: "", text: "Hi" } }, "WEB");
ok("switched on without a number is refused", !noNumber.ok && /Choose which WhatsApp number/.test(noNumber.error), noNumber);
const badId = checkChannelSettings({ ...web, whatsappButton: { on: true, channelId: "<script>", text: "Hi" } }, "WEB");
ok("a malformed number id is refused", !badId.ok && /isn't in the inbox/.test(badId.error), badId);
const notWords = checkChannelSettings({ ...web, whatsappButton: { on: false, channelId: null, text: 42 } }, "WEB");
ok("a message that isn't words is refused", !notWords.ok && /wasn't sent as words/.test(notWords.error), notWords);
const offNoNumber = checkChannelSettings({ ...web, whatsappButton: { on: false, channelId: null, text: "" } }, "WEB");
ok("switched off with no number saves, with the default message", offNoNumber.ok && !offNoNumber.settings.whatsappButton.on && offNoNumber.settings.whatsappButton.text === DEFAULT_WHATSAPP_TEXT, offNoNumber);
ok("a channel saved before the option existed reads as off", JSON.stringify(channelSettings({ greeting: "Hello" }, "WEB").whatsappButton) === JSON.stringify(web.whatsappButton));
ok("stored nonsense reads as off", !channelSettings({ whatsappButton: { on: true, channelId: 7 } }, "WEB").whatsappButton.on);
ok("stored on without a number reads as off", !channelSettings({ whatsappButton: { on: "yes", channelId: NUMBER_ID } }, "WEB").whatsappButton.on && !channelSettings({ whatsappButton: { on: true } }, "WEB").whatsappButton.on);
ok("a stored message too long is cut to 200", channelSettings({ whatsappButton: { on: true, channelId: NUMBER_ID, text: "y".repeat(500) } }, "WEB").whatsappButton.text.length === INBOX_LIMITS.whatsappText);
const wa = checkChannelSettings({ ...defaultChannelSettings("WHATSAPP"), whatsappButton: { on: true, channelId: NUMBER_ID, text: "Hi" } }, "WHATSAPP");
ok("a WhatsApp number never has a button of its own", wa.ok && !wa.settings.whatsappButton.on && wa.settings.whatsappButton.channelId === null, wa);

console.log("\nB. Which number the button may open");
ok("a team number, switched on, with its code, is accepted", buttonNumberRefusal(team) === null);
ok("a number that's gone is refused", /isn't in the inbox any more/.test(buttonNumberRefusal(null) ?? ""));
ok("a website bubble's id is refused", /isn't in the inbox any more/.test(buttonNumberRefusal({ ...team, kind: "WEB", displayPhone: null }) ?? ""));
ok("a switched-off number is refused", /switched off/.test(buttonNumberRefusal({ ...team, active: false }) ?? ""));
ok("a rep's own number is refused", /rep's own number/.test(buttonNumberRefusal({ ...team, ownerUserId: "cm0rep0000000001" }) ?? ""));
ok("a number without its country code is refused", /country code/.test(buttonNumberRefusal({ ...team, displayPhone: "98765 43210" }) ?? ""));
ok("a number with none to show is refused", /country code/.test(buttonNumberRefusal({ ...team, displayPhone: null }) ?? ""));

console.log("\nC. What the website is told");
const on = { ...web, whatsappButton: { on: true, channelId: NUMBER_ID, text: "Hi there" } };
const told = publicWhatsAppButton(on, { ...team, phoneNumberId: "109876543210987", ownerUserId: null } as ButtonNumber);
ok("the digits and the message", JSON.stringify(told) === JSON.stringify({ digits: "919876543210", text: "Hi there" }), told);
ok("only those two keys — no ids, no phone number ID", told !== null && Object.keys(told).sort().join(",") === "digits,text", told);
ok("nothing while it's off", publicWhatsAppButton({ ...on, whatsappButton: { ...on.whatsappButton, on: false } }, team) === null);
ok("nothing for another number than the one chosen", publicWhatsAppButton(on, { ...team, id: "cm0another0000000002" }) === null);
ok("nothing when the number is gone", publicWhatsAppButton(on, null) === null);
ok("nothing for a rep's own number", publicWhatsAppButton(on, { ...team, ownerUserId: "cm0rep0000000001" }) === null);
ok("nothing for a switched-off number", publicWhatsAppButton(on, { ...team, active: false }) === null);

console.log("\nD. The link");
ok("+91 98765 43210 is 919876543210", waDigits("+91 98765 43210") === "919876543210");
ok("0091 98765 43210 is 919876543210", waDigits("0091 98765 43210") === "919876543210");
ok("Meta's 15550783881 is kept as it is", waDigits("15550783881") === "15550783881");
ok("+1 (555) 078-3881 is 15550783881", waDigits("+1 (555) 078-3881") === "15550783881");
ok("98765 43210, with no code, can't be told", waDigits("98765 43210") === null);
ok("blank, short and long numbers can't be", waDigits("") === null && waDigits(null) === null && waDigits("+91 123") === null && waDigits("+1234567890123456") === null);
ok("the bare link", waLink("919876543210") === "https://wa.me/919876543210");
ok("a blank message is left off", waLink("919876543210", "   ") === "https://wa.me/919876543210");
ok("the message is encoded", waLink("919876543210", "Hi, I came from your website & want a demo?") === "https://wa.me/919876543210?text=Hi%2C%20I%20came%20from%20your%20website%20%26%20want%20a%20demo%3F");
ok("Hindi survives the trip", decodeURIComponent(new URL(waLink("919876543210", "नमस्ते")).searchParams.get("text") ?? "") === "नमस्ते");

console.log("\nE. Static");
const action = read("src/actions/inbox-admin.ts");
ok("the save checks the chosen number against the workspace's", /kind === "WEB" && settings\.whatsappButton\.channelId/.test(action) && /buttonNumberRefusal\(number\)/.test(action));
ok("the save refuses only while the button is on, and forgets a gone number otherwise", /if \(refused && settings\.whatsappButton\.on\) return \{ ok: false, error: refused \}/.test(action) && /settings\.whatsappButton\.channelId = null/.test(action));
const route = read("src/app/api/inbox/public/web/[key]/route.ts");
ok("the bubble's config gives the button through publicWhatsAppButton", /whatsapp: publicWhatsAppButton\(settings, number\)/.test(route));
ok("the config's lookup asks for a team number that's switched on", /kind: "WHATSAPP", active: true, ownerUserId: null/.test(route));
ok("the config's lookup never selects the phone number ID or settings", (() => {
  const m = /findFirst\(\{ where: \{ id: button\.channelId[^}]*\}, select: \{([^}]*)\}/.exec(route);
  return !!m && !/phoneNumberId|settings|publicKey/.test(m[1]!);
})());
ok("the widget builds wa.me from the digits alone", WIDGET_SCRIPT.includes('"https://wa.me/" + r.whatsapp.digits') && WIDGET_SCRIPT.includes("/^\\d{8,15}$/.test(String(r.whatsapp.digits))"));
ok("the widget opens it in a new tab without the opener", WIDGET_SCRIPT.includes('waLink.rel = "noopener noreferrer"') && WIDGET_SCRIPT.includes('waLink.target = "_blank"'));
ok("the widget script stays free of backticks and dollar-brace", !WIDGET_SCRIPT.includes("`") && !WIDGET_SCRIPT.includes("${"));
const share = read("src/components/inbox/whatsapp-share.tsx");
ok("the share card draws its QR code in the browser", share.startsWith('"use client"') && /QRCode\.toDataURL\(link/.test(share) && /QRCode\.toString\(link, \{ type: "svg"/.test(share));
ok("the share card keeps nothing", !/from "@\/actions\//.test(share) && !/fetch\(/.test(share));
const ui = read("src/components/inbox/inbox-settings.tsx");
ok("the bubble's form offers only the team's numbers", /c\.kind === "WHATSAPP" && !c\.ownerUserId/.test(ui) && ui.includes("<WhatsAppShare"));

console.log(`\n${passed} passed, ${failed} failed.`);
process.exit(failed ? 1 : 0);
