/**
 * check:web-push — Deskzo's notifications in a browser with Deskzo closed (src/lib/notifications/web-push.ts, owner
 * 4 Dec 2026), sent to a push service on this computer that decrypts each message as a browser does.
 *
 *   · The message: title, tag and link as the service worker reads them (public/sw.js), encrypted (RFC 8291) and
 *     signed with the server's VAPID key; a link off the workspace becomes /notifications.
 *   · By the person's desktop choices: a group turned off, or chat turned off, sends nothing; their sound choice rides
 *     along; a chat message's text only for whoever turned message previews on.
 *   · Only while the browser's sign-in is live: signed out, nothing; a switched-off person, nothing. The same browser
 *     signed in as somebody else belongs to them.
 *   · The push service's answers: 410 forgets the subscription, 500 keeps it.
 *   · What a browser may hand over: only a push service's own HTTPS address, never this network.
 *
 * Everything is named ZZWEBPUSH and removed at the end.
 *
 *   npm run check:web-push
 */
import "dotenv/config";
import https from "node:https";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import webpush from "web-push";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const ece = require("http_ece");

process.env.DESKZO_TENANCY_FALLBACK = "legacy";
const vapid = webpush.generateVAPIDKeys();
process.env.DESKZO_WEB_PUSH_PUBLIC_KEY = vapid.publicKey;
process.env.DESKZO_WEB_PUSH_PRIVATE_KEY = vapid.privateKey;

// The local push service's certificate, made for this run and trusted only by this process.
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), "zzwebpush-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-keyout", path.join(DIR, "key.pem"), "-out", path.join(DIR, "cert.pem"), "-days", "1", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1"], { stdio: "ignore" });
https.globalAgent.options.ca = fs.readFileSync(path.join(DIR, "cert.pem"));
let failures = 0;
const ok = (what: string, cond: boolean, detail?: unknown) => {
  if (!cond) failures++;
  console.log(`${cond ? "ok  " : "FAIL"} ${what}${cond ? "" : `  — ${JSON.stringify(detail)}`}`);
};

// The "browser": its keys, and what reached its push service.
const browser = crypto.createECDH("prime256v1");
browser.generateKeys();
const authSecret = crypto.randomBytes(16);
const b64u = (b: Buffer) => b.toString("base64url");
type Got = { path: string; headers: Record<string, unknown>; payload: unknown };
const got: Got[] = [];
let answer = 201;
const server = https.createServer({ key: fs.readFileSync(path.join(DIR, "key.pem")), cert: fs.readFileSync(path.join(DIR, "cert.pem")) }, (req, res) => {
  const chunks: Buffer[] = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks);
    let payload: unknown = null;
    try {
      payload = JSON.parse(ece.decrypt(body, { version: "aes128gcm", privateKey: browser, authSecret: b64u(authSecret) }).toString("utf8"));
    } catch (e) {
      payload = { undecryptable: String(e) };
    }
    got.push({ path: req.url ?? "", headers: req.headers, payload });
    res.statusCode = answer;
    res.end();
  });
});

async function main() {
  await new Promise<void>((r) => server.listen(8443, "127.0.0.1", r));
  const { db } = await import("../src/lib/db");
  const wp = await import("../src/lib/notifications/web-push");
  const desktop = await import("../src/lib/notifications/desktop");

  ok("public key handed to browsers", wp.webPushPublicKey() === vapid.publicKey);

  // parseSubscription: a real one passes; nothing on this network, no plain HTTP, no bad keys.
  const keys = { p256dh: b64u(browser.getPublicKey()), auth: b64u(authSecret) };
  ok("parse: a push service's address", !!wp.parseSubscription({ endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys }));
  ok("parse: refuses an IP address", wp.parseSubscription({ endpoint: "https://127.0.0.1:8443/x", keys }) === null);
  ok("parse: refuses localhost", wp.parseSubscription({ endpoint: "https://localhost/x", keys }) === null);
  ok("parse: refuses plain http", wp.parseSubscription({ endpoint: "http://push.example.com/x", keys }) === null);
  ok("parse: refuses a port", wp.parseSubscription({ endpoint: "https://push.example.com:8443/x", keys }) === null);
  ok("parse: refuses bad keys", wp.parseSubscription({ endpoint: "https://push.example.com/x", keys: { p256dh: "<script>", auth: "x" } }) === null);

  const email = `zzwebpush-${Date.now()}@zzwebpush.invalid`;
  const user = await db.user.create({ data: { name: "ZZWEBPUSH Asha", email, passwordHash: "x", role: "ADMIN" } });
  const sid = `sid-${Date.now()}`;
  await db.signIn.create({ data: { sid, userId: user.id, provider: "credentials" } });
  // Saved directly: the local service is on 127.0.0.1, which parseSubscription rightly refuses.
  await wp.saveSubscription(user.id, sid, { endpoint: "https://127.0.0.1:8443/push/one", ...keys }, "test-agent");

  const n1 = await wp.pushNoticeToBrowsers(user.id, { id: "n1", type: "LEAD_ASSIGNED", title: "Lead LEAD-7 is yours", link: "/leads/LEAD-7" });
  const p1 = got.at(-1);
  ok("notice: sent", n1 === 1 && got.length === 1, { n1, got: got.length });
  ok("notice: decrypts in the browser, with title, tag and link", JSON.stringify(p1?.payload) === JSON.stringify({ title: "Lead LEAD-7 is yours", tag: "deskzo-notice-n1", link: "/leads/LEAD-7", silent: false }), p1?.payload);
  ok("notice: VAPID authorization, TTL 6h, high urgency", String(p1?.headers.authorization).startsWith("vapid t=") && p1?.headers.ttl === "21600" && p1?.headers.urgency === "high", p1?.headers);

  const n2 = await wp.pushNoticeToBrowsers(user.id, { id: "n2", type: "LEAD_ASSIGNED", title: "x", link: "https://evil.example/x" });
  ok("notice: a link off this workspace becomes /notifications", n2 === 1 && (got.at(-1)?.payload as { link?: string }).link === "/notifications", got.at(-1)?.payload);

  await desktop.saveDesktopChoices(user.id, { off: ["sales"], sound: false, officeHoursOnly: false });
  const before = got.length;
  ok("notice: a group they turned off isn't pushed", (await wp.pushNoticeToBrowsers(user.id, { id: "n3", type: "LEAD_ASSIGNED", title: "x", link: null })) === 0 && got.length === before);
  ok("notice: the morning summary is never pushed", (await wp.pushNoticeToBrowsers(user.id, { id: "n4", type: "NOTIFICATION_DIGEST", title: "x", link: null })) === 0);
  await desktop.saveDesktopChoices(user.id, { off: [], sound: false, officeHoursOnly: false });

  // Chat: who and where; the message only with previews on.
  const c1 = await wp.pushChatToBrowsers([user.id], { id: "chat1", title: "New message from Bilal", body: "the quote is ready", fileCount: 0 });
  const pc = got.at(-1)?.payload as Record<string, unknown>;
  ok("chat: sent, no text without previews, silent by their choice", c1 === 1 && pc.title === "New message from Bilal" && pc.body === undefined && pc.tag === "deskzo-chat-chat1" && pc.link === "/chat?c=chat1" && pc.silent === true && pc.renotify === true, pc);
  await db.user.update({ where: { id: user.id }, data: { reminderSounds: { chatPreview: true } } });
  await wp.pushChatToBrowsers([user.id], { id: "chat1", title: "New message from Bilal", body: "the quote is ready", fileCount: 0 });
  ok("chat: with previews on, the start of the message", (got.at(-1)?.payload as { body?: string }).body === "the quote is ready", got.at(-1)?.payload);
  await desktop.saveDesktopChoices(user.id, { off: ["chat"], sound: true, officeHoursOnly: false });
  ok("chat: chat turned off isn't pushed", (await wp.pushChatToBrowsers([user.id], { id: "chat1", title: "x", body: "y", fileCount: 0 })) === 0);
  await desktop.saveDesktopChoices(user.id, { off: [], sound: true, officeHoursOnly: false });

  // A failing push service: logged, the subscription kept.
  answer = 500;
  ok("a 500 from the push service: not sent, subscription kept", (await wp.pushNoticeToBrowsers(user.id, { id: "n5", type: "LEAD_ASSIGNED", title: "x", link: null })) === 0 && (await db.webPushSubscription.count({ where: { userId: user.id } })) === 1);
  answer = 201;

  // The test button's push: shown even with the page in front.
  ok("test push: sent, marked always", (await wp.pushTestToBrowser(user.id, "https://127.0.0.1:8443/push/one")) === "sent" && (got.at(-1)?.payload as { always?: boolean }).always === true);
  ok("test push: not to another's endpoint", (await wp.pushTestToBrowser(user.id, "https://127.0.0.1:8443/push/other")) === "none");

  // Signed out there: nothing more reaches that browser.
  await db.signIn.update({ where: { sid }, data: { endedAt: new Date() } });
  const beforeEnd = got.length;
  ok("signed out: nothing pushed", (await wp.pushNoticeToBrowsers(user.id, { id: "n6", type: "LEAD_ASSIGNED", title: "x", link: null })) === 0 && got.length === beforeEnd);

  // Signed in again in the same browser, as somebody else: the subscription moves to them.
  const other = await db.user.create({ data: { name: "ZZWEBPUSH Bilal", email: `b-${email}`, passwordHash: "x", role: "ADMIN" } });
  const sid2 = `${sid}-2`;
  await db.signIn.create({ data: { sid: sid2, userId: other.id, provider: "credentials" } });
  await wp.saveSubscription(other.id, sid2, { endpoint: "https://127.0.0.1:8443/push/one", ...keys }, null);
  ok("same browser, new person: the subscription is theirs, not the first person's", (await db.webPushSubscription.count({ where: { userId: user.id } })) === 0 && (await wp.pushNoticeToBrowsers(other.id, { id: "n7", type: "LEAD_ASSIGNED", title: "x", link: null })) === 1);

  // A switched-off person gets nothing.
  await db.user.update({ where: { id: other.id }, data: { active: false } });
  ok("switched-off person: nothing pushed", (await wp.pushNoticeToBrowsers(other.id, { id: "n8", type: "LEAD_ASSIGNED", title: "x", link: null })) === 0);
  await db.user.update({ where: { id: other.id }, data: { active: true } });

  // Gone at the push service: forgotten.
  answer = 410;
  await wp.pushNoticeToBrowsers(other.id, { id: "n9", type: "LEAD_ASSIGNED", title: "x", link: null });
  ok("410 from the push service: subscription forgotten", (await db.webPushSubscription.count({ where: { userId: other.id } })) === 0);

  // Not set up: nothing at all.
  delete process.env.DESKZO_WEB_PUSH_PRIVATE_KEY;
  ok("no keys: no public key, nothing pushed", wp.webPushPublicKey() === null && (await wp.pushNoticeToBrowsers(other.id, { id: "n10", type: "LEAD_ASSIGNED", title: "x", link: null })) === 0);

  await db.user.deleteMany({ where: { email: { in: [email, `b-${email}`] } } });
  server.close();
  fs.rmSync(DIR, { recursive: true, force: true });
  console.log(failures ? `\n${failures} FAILED` : "\nall passed");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
