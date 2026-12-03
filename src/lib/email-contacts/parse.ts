/* eslint-disable @typescript-eslint/no-unused-vars */
/**
 * The email signature reader, ported unchanged from the Office Script "EmailContactUpsert" (owner, 27 Nov 2026 — the
 * nightly Power Automate flow that keeps an Excel sheet of contacts from email), where it was checked on real mail.
 * Pure: no database, no Excel. Non-ASCII is written as escapes, as the script had it.
 *
 * Used by src/lib/email-contacts/server.ts: `automatedReason` (no-reply, notifications, bulk senders), `skipMatch` (the
 * Skip List), `parseSignature` (name, company, designation, phones, website, LinkedIn, address), and `scoreEmail` with
 * `guessFromScores` (customer or vendor, summed per company by `typeKey`).
 */
export interface ContactInfo {
  fullName: string;
  company: string;
  designation: string;
  mobile: string;
  officePhone: string;
  alternateEmail: string;
  website: string;
  linkedIn: string;
  address: string;
}

export interface ParsedSignature {
  info: ContactInfo;
  strong: boolean;
}

interface Segment {
  text: string;
  line: number;
}

interface TypeEntry {
  key: string;
  type: string;
}

interface ScoreRule {
  re: RegExp;
  points: number;
}



// ---------- customer / vendor signals ----------
// Subject: they ask you for a quote / have a requirement.
const CUST_SUBJECT_RE = /\b(?:required|requirements?|rfq|enquiry|inquiry|request for (?:quote|quotation|proposal|price|pricing))\b|\b(?:quot(?:e|ation)s?|price|pricing)\s+(?:request|needed)\b/i;
// Subject mentions a quote / proposal: a reply means you sent it (customer), otherwise they sent it (vendor).
const QUOTE_SUBJECT_RE = /\b(?:quot(?:e|ation)s?|proposal|offer|proforma|pi|estimate|commercials?)\b/i;
// Subject of a new (non-reply) mail that bills you or confirms your order.
const VEND_SUBJECT_RE = /\b(?:invoice|proforma|price ?list|statement of account|soa|credit note|debit note|order confirmation|payment (?:reminder|due|overdue|advice))\b/i;
const CUSTOMER_BODY_RULES: ScoreRule[] = [
  { re: /\b(?:please|kindly|pls|plz|request you to|can you|could you)\s+(?:share|send|provide|give|quote)\s+(?:us\s+|me\s+)?(?:the\s+|your\s+|a\s+|an\s+)?(?:best\s+|revised\s+|updated\s+)?(?:quot(?:e|ation)|price|pricing|rates?|proposal|offer|commercials?|invoice|pi|proforma|estimate)\b/i, points: 2 },
  { re: /\bwe\s+(?:would like|want|wish|are planning|plan|are looking|intend)\s+to\s+(?:buy|purchase|order|procure|renew|upgrade|subscribe)\b/i, points: 2 },
  { re: /\b(?:po|purchase order|work order)\b[^.\n]{0,40}\b(?:attached|enclosed|released|issued|raised)\b|\b(?:please|kindly)\s+find\s+(?:the\s+)?(?:attached\s+)?(?:po|purchase order|work order)\b/i, points: 2 },
  { re: /\b(?:we|i)\s+(?:need|require|are looking for)\b/i, points: 1 },
  { re: /\bpayment\s+(?:has been\s+|is\s+)?(?:made|done|released|processed|transferred|initiated)\b|\butr\b/i, points: 1 },
  { re: /\b(?:licen[cs]e|subscription|activation|installation|renewal)\b[^.\n]{0,40}\b(?:issue|problem|not working|expired|error|help|support)\b/i, points: 1 },
  { re: /\b(?:go ahead|please proceed|kindly proceed|process the order|confirm the order)\b/i, points: 1 }
];
const VENDOR_BODY_RULES: ScoreRule[] = [
  { re: /\b(?:please|kindly)\s+find\s+(?:herewith\s+|below\s+|attached\s+|enclosed\s+)*(?:our|the)?\s*(?:revised\s+|updated\s+)?(?:quot(?:e|ation)|offer|proposal|proforma|pi|invoice|tax invoice|price ?list|statement|bill)\b/i, points: 2 },
  { re: /\bwe\s+are\s+(?:pleased|happy|glad|delighted)\s+to\s+(?:quote|offer|share|submit|inform)\b|\bour\s+(?:best\s+)?(?:price|quote|quotation|offer|proposal|commercials?)\b/i, points: 2 },
  { re: /\bpayment\s+(?:is\s+)?(?:due|pending|overdue|outstanding)\b|\b(?:release|clear)\s+(?:the\s+|our\s+)?(?:pending\s+|outstanding\s+)?payment\b|\boutstanding\s+(?:amount|balance|dues?)\b|\bpayment\s+reminder\b/i, points: 2 },
  { re: /\b(?:dispatched|shipped|order\s+(?:has been\s+)?(?:confirmed|processed|booked))\b|\bdelivery\s+challan\b|\btracking\s+(?:number|id)\b/i, points: 1 },
  { re: /\b(?:our|the)\s+bank\s+(?:account\s+)?details\b/i, points: 1 }
];

// ---------- automated-sender rules ----------
const AUTO_LOCAL_RE = /(?:^|[._+-])(?:no-?reply|no_reply|noreply|do-?not-?reply|do_not_reply|donotreply|notifications?|notify|notifier|alerts?|alerting|mailer-?daemon|postmaster|bounces?|automated|auto-?(?:reply|responder|confirm|mailer|notify|mail)|system|sysadmin|daemon|newsletters?|digest|updates?|news|marketing|mailer|reminders?|calendar|calendar-notification|invitations?|invites?|notices?|receipts?|statements?|e-?statements?|e-?bills?|reports?|billing|invoices?|payments?|transactions?|txn|monitoring|cron|jenkins|workflow|msonlineservicesteam|maccount|account-?security|security-?alerts?|feedback|surveys?|promotions?|offers|deals|unsubscribe)(?:$|[._+-])/i;
const AUTO_LOCAL_ANYWHERE_RE = /no-?reply|do-?not-?reply|mailer-?daemon|postmaster|notification|bounce|alert/i;
// Alt text of images / banners that Html-to-text leaves behind.
const IMAGE_TEXT_RE = /\b(?:banner|logo|icon|signature|image\d*|\.png|\.jpe?g|\.gif)\b|\[?object (?:promise|object)\]?/i;
// Lines written as sentences ("Please note: if you can't reach me, contact my manager ...") are not contact data.
const SENTENCE_RE = /\b(?:please|note|if|you|your|feel|free|reach|my|me|we|our|kindly|can'?t|cannot|won'?t|will|would|should|could|shall|don'?t|available|absence|leave|regarding|hello|hi|dear)\b/i;
// A sub-domain label (before the organisation domain) that marks bulk / system mail, e.g. automail.redingtongroup.com
const AUTO_SUBDOMAIN_RE = /^(?:auto-?mail|auto-?email|auto-?mailer|auto|bounces?|mailer\d*|e|em|email|emails|mail\d*|news|newsletters?|notify|notifications?|alerts?|marketing|mktg|campaigns?|bulk|send|sender|reply|replies|updates|mailing|lists?|no-?reply|system|smtp|mta|relay|outbound|delivery|notices?)$/i;
const AUTO_DOMAINS: string[] = [
  "facebookmail.com", "linkedin.com", "twitter.com", "x.com", "instagram.com", "quora.com", "medium.com",
  "pinterest.com", "youtube.com", "github.com", "gitlab.com", "atlassian.net", "slack.com", "zoom.us",
  "calendly.com", "docusign.net", "amazonses.com", "sendgrid.net", "mailchimp.com", "mcsv.net",
  "mandrillapp.com", "hubspotemail.net", "zendesk.com", "freshdesk.com", "freshservice.com",
  "sharepointonline.com", "yammer.com", "naukri.com", "indeed.com", "glassdoor.com", "mailgun.org"
];
const AUTO_SUBJECT_RE = /^(?:automatic reply|auto(?:matic)?[- ]?(?:reply|response)|out of (?:the )?office|undeliverable|undelivered|delivery (?:status )?notification|delivery has failed|mail delivery (?:failed|subsystem)|returned mail|failure notice|read:|not read:|read receipt|accepted:|declined:|tentative(?:ly accepted)?:|canceled:|cancelled:|new time proposed:)/i;
const AUTO_BODY_RE = /\bunsubscribe\b|\b(?:auto(?:matic(?:ally)?|mated)?|system)[- ]generated\b|\bdo not reply\b|\bdon'?t reply to this\b|\bnot monitored\b|you (?:are )?receiv(?:ed|ing) this (?:e-?mail|message|notification)|view (?:this )?(?:e-?mail )?in (?:your |a )?(?:web )?browser|manage (?:your )?(?:e-?mail |notification |subscription )?(?:preferences|settings|subscriptions)|update your (?:e-?mail )?preferences/i;

// ---------- text structure ----------
const QUOTE_MARKERS: RegExp[] = [
  /^[ \t>]*-{2,}\s*Original Message\s*-{2,}/im,
  /^[ \t>]*-{2,}\s*Forwarded message\s*-{2,}/im,
  /^[ \t]*Begin forwarded message:/im,
  /^[ \t]*_{8,}[ \t]*$/m,
  /^[ \t]*\*?From:\*?[ \t]+[^\n]*\n(?:[ \t]*\n)*[ \t]*\*?(?:Sent|Date):\*?[ \t]/im,
  /^[ \t]*\*?From:\*?[ \t]+[^\n]*@[^\n]*$/im,
  /^[ \t]*On [^\n]{4,250}?wrote:[ \t]*$/im,
  /^[ \t]*On [^\n]{4,200}\n[^\n]{0,200}wrote:[ \t]*$/im,
  /^[ \t]*>/m
];
const HTML_CUT_RE = /<div[^>]+id=["']?(?:divRplyFwdMsg|appendonsend|mail-editor-reference-message-container)|<div[^>]+class=["']?[^"'>]*gmail_quote|<blockquote|-{2,}\s*Original Message|border-top:\s*solid\s*#(?:E1E1E1|B5C4DF)/i;
const NOISE_LINE_RE = /^(?:sent from my|sent from outlook|sent from mail for|get outlook for|sent via|sent using|download outlook|external email|\[?external\]?|caution: this email originated|this email originated from outside|\[?image\]?$|\[?logo\]?$|description:)/i;
const DISCLAIMER_RE = /^(?:disclaimer|confidentiality|confidential|notice:|important notice|legal notice|privacy notice|this (?:e-?mail|message|communication|electronic)|the information (?:contained|in this|transmitted)|caution:|warning:|please consider the environment|please don'?t print|think before you print|save paper|the content of this|any views or opinions|if you (?:are not|have received)|e-?mail disclaimer)/i;
const SIGNOFF_RE = /^(?:(?:thanks|thank you|thanx|thx|tnx|many thanks|thanks again|thanks a lot|thank you so much|thanks so much|thanking you)(?:\s*(?:&|and|n|\+)\s*(?:best |warm |kind |with )?regards)?|(?:best|kind|warm|warmest|with best|with kind|with warm|with|warm and kind)\s+(?:regards|wishes)|best|regards|rgds|br|sincerely|yours (?:sincerely|truly|faithfully)|sincerely yours|cheers|cordially|respectfully|with thanks|have a (?:great|good|nice) (?:day|week|weekend))\b[\s,.!:;-]*/i;

// ---------- field rules ----------
const EMAIL_RE = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const URL_RE = /\b(?:https?:\/\/)?(?:www\.)?[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,24}(?::\d+)?(?:\/[^\s<>()\[\]"'|,;]*)?/gi;
const LINKEDIN_RE = /(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/(?:in|company|pub|school|showcase)\/[A-Za-z0-9\-_%.~]+/i;
const PHONE_RE = /\+?\(?\d[\d \t().-]{6,}\d/g;
const COMMON_TLDS = /^(?:com|in|co\.in|net|org|io|ai|co|biz|info|us|uk|co\.uk|ae|sg|au|com\.au|ca|de|fr|nl|jp|tech|app|dev|online|site|store|cloud|solutions|services|global|digital|agency|consulting|xyz|me|asia|eu|org\.in|net\.in|edu|gov|gov\.in|ac\.in|edu\.in|nic\.in)$/i;
const SOCIAL_HOST_RE = /(?:^|\.)(?:linkedin\.com|facebook\.com|fb\.com|twitter\.com|x\.com|instagram\.com|youtube\.com|youtu\.be|wa\.me|whatsapp\.com|t\.me|goo\.gl|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|bit\.ly|aka\.ms|safelinks\.protection\.outlook\.com|outlook\.com|office\.com|microsoft\.com|teams\.microsoft\.com|zoom\.us|calendly\.com|gstatic\.com|googleusercontent\.com)$/i;
const TRACKING_HOST_RE = /^(?:delivery|click|clicks|track|tracking|trk|links?|lnk|email|emails|e|em|mail|mailer|auto-?mail|go|t|r|url|urls|mkt|news|newsletter|cdn|static|img|images|assets|content|res|login|accounts?|unsubscribe)\./i;
const FREE_MAIL_RE =/^(?:gmail\.com|googlemail\.com|yahoo\.[a-z.]+|ymail\.com|rediffmail\.com|rediff\.com|outlook\.[a-z.]+|hotmail\.[a-z.]+|live\.[a-z.]+|msn\.com|icloud\.com|me\.com|mac\.com|aol\.com|protonmail\.com|proton\.me|zoho\.com|zohomail\.in|gmx\.[a-z.]+|mail\.com|yandex\.[a-z.]+)$/i;

const MOBILE_LABEL_RE = /(?:^|[^a-z])(?:m|mob|mobile|mobile no|mobile number|cell|cellphone|cell phone|handphone|hp|whatsapp|whats app|wa|c)[\s.:#-]*(?:no\.?|number)?[\s.:#-]*$/i;
const OFFICE_LABEL_RE = /(?:^|[^a-z])(?:o|off|office|ofc|t|tel|telephone|landline|l|board|direct|d|dir|desk|work|w|hq|main|switchboard|reception|ext|extn)[\s.:#-]*(?:no\.?|number|line)?[\s.:#-]*$/i;
const FAX_LABEL_RE = /(?:^|[^a-z])(?:f|fax|facsimile)[\s.:#-]*(?:no\.?)?[\s.:#-]*$/i;
const AFTER_LABEL_RE = /^\s*\(\s*(m|mob|mobile|cell|o|off|office|w|work|d|direct|f|fax|r|res)\s*\)/i;
const LABEL_REMNANT_RE = /(?:^|[\s|\u2022\u00B7,;])(?:mob|mobile|mobile no|cell|tel|telephone|ph|phone|office|direct|fax|email|e-mail|mail|web|website|url|linkedin|whatsapp|contact|call)\s*[:.#-]?\s*(?=$|[|\u2022\u00B7,;])/gi;
const SINGLE_LABEL_REMNANT_RE = /(?:^|[\s|\u2022\u00B7,;])[mtpodfewc]\s*[:.]\s*(?=$|[|\u2022\u00B7,;])/gi;

const TITLE_RE = /\b(?:founder|co-?founder|ceo|cto|cfo|coo|cmo|cio|ciso|cso|cro|md|managing director|director|president|vice president|vp|svp|avp|evp|gm|agm|dgm|head|chief|manager|mgr|lead|leader|engineer|developer|architect|consultant|analyst|specialist|executive|officer|associate|partner|owner|proprietor|chairman|chairperson|administrator|admin|coordinator|co-ordinator|assistant|secretary|accountant|advisor|adviser|strategist|designer|representative|supervisor|principal|intern|trainee|technician|sales|marketing|business development|recruiter|talent acquisition|procurement|purchase|operations|scientist|researcher|professor|attorney|lawyer|advocate|auditor|controller|treasurer|editor|producer|evangelist|programmer|administration|hr|human resources|ops|presales|pre-sales|key account|account management|customer success|support)\b/i;
const COMPANY_STRONG_RE = /\b(?:pvt|private|ltd|limited|llp|llc|inc|incorporated|corp|corporation|gmbh|plc|pte|pty|company)\b|\bco\.(?:\s|$)/i;
const COMPANY_WEAK_RE = /\b(?:technologies|technology|tech|solutions|systems|services|software|infotech|infosystems|infoway|consulting|consultants|consultancy|group|industries|enterprises|labs|global|international|ventures|associates|networks|digital|media|logistics|exports|imports|traders|trading|manufacturing|engineering|automation|electronics|pharma|pharmaceuticals|healthcare|hospitals?|bank|university|institute|college|school|foundation|agency|studios?|holdings|capital|realty|infra|infrastructure|constructions?|builders|motors|foods|textiles|chemicals|steels?|energy|telecom|communications|innovations|computers|computing|analytics)\b/i;
const ADDRESS_LABEL_RE = /^(?:address|addr|add|office address|regd\.?\s*office|registered office|corp(?:orate)?\.?\s*office|head office|branch office|location)\s*[:\-\u2013]\s*/i;
const ADDRESS_WORD_RE = /\b(?:road|rd|street|st|lane|ln|marg|nagar|sector|sec|block|blk|phase|floor|flr|tower|building|bldg|plot|suite|ste|avenue|ave|park|plaza|complex|chowk|colony|enclave|estate|area|near|opp|opposite|behind|p\.?\s?o\.?\s?box|po box|highway|hwy|boulevard|blvd|square|district|dist|tehsil|village|vihar|bagh|puram|mall|centre|center|house|wing|unit|cross|layout|stage|extension|okhla|udyog|cyber city|sez|gali|sadan|bhawan|bhavan|no\.)\b/i;
const CITY_RE = /\b(?:new delhi|delhi|noida|greater noida|gurgaon|gurugram|faridabad|ghaziabad|mumbai|navi mumbai|thane|pune|bangalore|bengaluru|chennai|hyderabad|secunderabad|kolkata|ahmedabad|jaipur|chandigarh|mohali|lucknow|kanpur|indore|bhopal|nagpur|kochi|cochin|coimbatore|trivandrum|thiruvananthapuram|visakhapatnam|surat|vadodara|patna|bhubaneswar|guwahati|dehradun|ludhiana|amritsar|goa|mysore|mysuru|india|usa|u\.s\.a|united states|uk|united kingdom|uae|dubai|abu dhabi|singapore|london|new york|california|texas|sydney|melbourne|toronto|germany|canada|australia|saudi arabia|riyadh|qatar|doha|oman|muscat|bahrain|kuwait|nepal|sri lanka|bangladesh|dhaka)\b/i;
const PIN_RE = /\b\d{3}\s?\d{3}\b|\b\d{5}(?:-\d{4})?\b/;
const NAME_STOP_RE = /\b(?:team|regards|thanks|thank|hello|hi|dear|please|kindly|best|sent|from|to|subject|mobile|phone|email|mail|office|address|website|web|tel|fax|confidential|disclaimer|support|info|accounts|customer|care|service|desk|helpdesk|india|cc|attachment|attached|note|warm|kind|sincerely|cheers|yours|faithfully|truly|the|and|for|of|with|your|our|we|you|this|that|meeting|call|today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|june|july|august|september|october|november|december|click|here|link|view|download|image|logo|linkedin|facebook|twitter|instagram|youtube|whatsapp|follow|us|visit|connect)\b/i;
const NAME_PREFIX_RE = /^(?:mr|mrs|ms|miss|dr|er|prof|ca|cs|adv|capt|col|shri|smt)\.?\s+/i;


// Contacts at the same company share one score; personal mailboxes (gmail etc.) are scored on their own.
export function typeKey(email: string): string {
  const domain = email.slice(email.lastIndexOf("@") + 1);
  return FREE_MAIL_RE.test(domain) ? email : orgDomain(domain);
}
// Returns [customerPoints, vendorPoints] for one email (subject + the sender's own words).
export function scoreEmail(subject: string, text: string): number[] {
  let customer = 0;
  let vendor = 0;
  const isReply = /^\s*(?:(?:re|aw|sv|antw)\s*:\s*)/i.test(subject);
  // "Proposal_Trellix_Macro" -> "Proposal Trellix Macro" so word matching works.
  const base = subject.replace(/^\s*(?:(?:re|aw|sv|antw|fw|fwd|wg)\s*:\s*)+/i, "").replace(/[_]+/g, " ");
  if (CUST_SUBJECT_RE.test(base)) {
    customer += 2; // "... Quotation Required", "Slack license required", RFQ
  } else if (QUOTE_SUBJECT_RE.test(base)) {
    if (isReply) {
      customer += 2; // replying to a quote / proposal you sent
    } else {
      vendor += 2; // they are sending you a quote / offer
    }
  }
  if (!isReply && VEND_SUBJECT_RE.test(base)) {
    vendor += 2;
  }
  if (isReply && /\brenewal\b/i.test(base)) {
    customer += 1;
  }
  for (let i = 0; i < CUSTOMER_BODY_RULES.length; i++) {
    if (CUSTOMER_BODY_RULES[i].re.test(text)) {
      customer += CUSTOMER_BODY_RULES[i].points;
    }
  }
  for (let i = 0; i < VENDOR_BODY_RULES.length; i++) {
    if (VENDOR_BODY_RULES[i].re.test(text)) {
      vendor += VENDOR_BODY_RULES[i].points;
    }
  }
  return [customer, vendor];
}
export function guessFromScores(customer: number, vendor: number): string {
  if (customer >= 2 && customer > vendor) {
    return "Customer?";
  }
  if (vendor >= 2 && vendor > customer) {
    return "Vendor?";
  }
  return "";
}
export function normalizeKey(v: string | number | boolean): string {
  return String(v)
    .trim()
    .toLowerCase()
    .replace(/^mailto:/, "")
    .replace(/^[*@.\s]+/, "")
    .replace(/[\s,;]+$/, "");
}
export function skipMatch(sender: string, entries: string[]): string {
  const domain = sender.slice(sender.lastIndexOf("@") + 1);
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e.indexOf("@") >= 0) {
      if (sender === e) {
        return e;
      }
    } else if (e.indexOf(".") >= 0) {
      if (domain === e || domain.endsWith("." + e)) {
        return e;
      }
    } else if (e.length >= 3 && sender.indexOf(e) >= 0) {
      return e;
    }
  }
  return "";
}
export function extractSender(s: string): string {
  const m = s.match(/[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  return m ? m[0].toLowerCase() : "";
}
export function normalizeText(s: string): string {
  return s
    .replace(/\r\n?/g, "\n")
    .replace(/[\u00A0\u2007\u202F\t]/g, " ")
    .replace(/[\u200B-\u200D\uFEFF]/g, "");
}
export function topMessage(text: string): string {
  let cut = text.length;
  for (let i = 0; i < QUOTE_MARKERS.length; i++) {
    const m = QUOTE_MARKERS[i].exec(text);
    if (m && m.index < cut) {
      cut = m.index;
    }
  }
  return text.slice(0, cut);
}
export function automatedReason(sender: string, subject: string, top: string): string {
  const at = sender.lastIndexOf("@");
  const local = sender.slice(0, at);
  const domain = sender.slice(at + 1);
  if (AUTO_LOCAL_RE.test(local) || AUTO_LOCAL_ANYWHERE_RE.test(local)) {
    return "Automated sender address";
  }
  for (let i = 0; i < AUTO_DOMAINS.length; i++) {
    const d = AUTO_DOMAINS[i];
    if (domain === d || domain.endsWith("." + d)) {
      return "Automated sender domain";
    }
  }
  const org = orgDomain(domain);
  if (domain !== org) {
    const subLabels = domain.slice(0, domain.length - org.length - 1).split(".");
    for (let i = 0; i < subLabels.length; i++) {
      if (AUTO_SUBDOMAIN_RE.test(subLabels[i])) {
        return "Bulk-mail sender domain";
      }
    }
  }
  if (AUTO_SUBJECT_RE.test(subject)) {
    return "System-generated message";
  }
  if (AUTO_BODY_RE.test(top)) {
    return "Automated or bulk email content";
  }
  return "";
}
function cleanLine(l: string): string {
  return l
    .replace(/<mailto:[^>]*>/gi, "")
    .replace(/\[mailto:[^\]]*\]/gi, "")
    .replace(/\[(?:cid|image)[^\]]*\]/gi, "")
    .replace(/<cid:[^>]*>/gi, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s|\u2022\u00B7*>_=~\-\u2013\u2014]+/, "")
    .replace(/[\s|\u2022\u00B7*_=~]+$/, "")
    .trim();
}
function unwrapSafeLink(u: string): string {
  if (!/safelinks\.protection\.outlook\.com/i.test(u)) {
    return u;
  }
  const m = u.match(/[?&]url=([^&]+)/i);
  if (!m) {
    return u;
  }
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return u;
  }
}
function hostOf(u: string): string {
  return u.replace(/^https?:\/\//i, "").split(/[\/:?#]/)[0].toLowerCase();
}
export function orgDomain(domain: string): string {
  // "mail.wroffy.com" -> "wroffy.com", "abc.co.in" -> "abc.co.in"
  const parts = domain.toLowerCase().split(".");
  if (parts.length <= 2) {
    return domain.toLowerCase();
  }
  const last2 = parts.slice(-2).join(".");
  if (/^(?:co|com|org|net|gov|ac|edu|nic)\.[a-z]{2}$/.test(last2)) {
    return parts.slice(-3).join(".");
  }
  return last2;
}
function titleCase(s: string): string {
  return s.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (_m: string, p: string, c: string) => p + c.toUpperCase());
}
function digitsOf(s: string): string {
  return s.replace(/\D/g, "");
}
function isIndianMobile(digits: string, formatted: string): boolean {
  let d = digits;
  if (d.length === 12 && d.startsWith("91")) {
    d = d.slice(2);
  } else if (d.length === 11 && d.startsWith("0")) {
    d = d.slice(1);
  }
  if (!/^[6-9]\d{9}$/.test(d)) {
    return false;
  }
  if (d.charAt(0) === "9" || !formatted) {
    return true;
  }
  // 6/7/8 can also start a landline area code (e.g. 80 Bengaluru, 79 Ahmedabad):
  // "80 4010 3000"-style grouping means landline, "70420 12345" means mobile.
  const groups = formatted
    .replace(/^\s*(?:\+?\s*91|0)[\s().-]*/, "")
    .split(/[\s().-]+/)
    .filter((g) => g.length > 0);
  return !(groups.length >= 2 && groups[0].length >= 2 && groups[0].length <= 4);
}
export function parseSignature(top: string, sender: string, html: string): ParsedSignature {
  const rawLines = top.split("\n");
  const lines: string[] = [];
  let delimIdx = -1;
  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i];
    if (/^\s*(?:--|\u2014|__)\s*$/.test(raw)) {
      delimIdx = lines.length;
      continue;
    }
    const c = cleanLine(raw);
    if (!c || NOISE_LINE_RE.test(c)) {
      continue;
    }
    lines.push(c);
  }

  // Locate the signature block.
  let sig: string[] = [];
  let strong = false;
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (l.length > 70) {
      continue;
    }
    const m = l.match(SIGNOFF_RE);
    if (!m) {
      continue;
    }
    const rest = l.slice(m[0].length).trim();
    if (rest && !isNameLike(rest, sender)) {
      continue;
    }
    sig = (rest ? [rest] : []).concat(lines.slice(i + 1));
    strong = true;
    break;
  }
  if (!strong && delimIdx >= 0 && delimIdx < lines.length) {
    sig = lines.slice(delimIdx);
    strong = true;
  }
  if (!strong) {
    sig = lines.slice(Math.max(0, lines.length - 8));
  }
  for (let i = 0; i < sig.length; i++) {
    if (DISCLAIMER_RE.test(sig[i])) {
      sig = sig.slice(0, i);
      break;
    }
  }
  sig = sig.slice(0, 15);

  const senderDomain = sender.slice(sender.lastIndexOf("@") + 1);
  const senderOrg = FREE_MAIL_RE.test(senderDomain) ? "" : orgDomain(senderDomain);

  const info: ContactInfo = {
    fullName: "", company: "", designation: "", mobile: "", officePhone: "",
    alternateEmail: "", website: "", linkedIn: "", address: ""
  };

  // ---- emails, links, websites, phones (line by line) ----
  const segments: Segment[] = [];
  const websites: string[] = [];
  for (let li = 0; li < sig.length; li++) {
    let line = stripSentences(sig[li]);
    if (!line) {
      continue;
    }

    // LinkedIn
    const liMatch = line.match(LINKEDIN_RE);
    if (liMatch && !info.linkedIn) {
      info.linkedIn = normalizeLinkedIn(liMatch[0]);
    }

    // Emails
    const emails = line.match(EMAIL_RE) || [];
    for (let e = 0; e < emails.length; e++) {
      const em = emails[e].toLowerCase().replace(/^[.']+|[.']+$/g, "");
      // Skip image names such as "logo@2x.png" and automated mailboxes.
      const isFileName = /\.(?:png|jpe?g|gif|bmp|svg|webp|pdf|docx?|xlsx?|pptx?|zip)$/i.test(em) || /@\d/.test(em);
      const isAutoBox = AUTO_LOCAL_ANYWHERE_RE.test(em.split("@")[0]);
      if (em !== sender && !info.alternateEmail && !isFileName && !isAutoBox) {
        info.alternateEmail = em;
      }
    }
    line = line.replace(EMAIL_RE, " ");

    // URLs (collect websites, then remove from the line)
    const urls = line.match(URL_RE) || [];
    for (let u = 0; u < urls.length; u++) {
      const url = unwrapSafeLink(urls[u]).replace(/[.\/]+$/, "");
      if (isWebsite(url)) {
        websites.push(url);
      }
    }
    // Remove real links only, so text such as "Pvt.Ltd" or "Sr.Manager" survives.
    line = line.replace(URL_RE, (m: string) =>
      isWebsite(unwrapSafeLink(m)) || LINKEDIN_RE.test(m) || /^(?:https?:|www\.)/i.test(m) ? " " : m
    );

    // Phones
    line = extractPhones(line, info);

    // Remaining text becomes segments for name/designation/company/address.
    const plain = line
      .replace(LABEL_REMNANT_RE, " ")
      .replace(SINGLE_LABEL_REMNANT_RE, " ")
      .replace(/[<>\[\]()]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const parts = plain.split(/\s*[|\u2022\u00B7]\s*|\s{3,}/);
    for (let p = 0; p < parts.length; p++) {
      const t = parts[p].replace(/^[\s,;:\-\u2013]+|[\s,;:\-\u2013]+$/g, "").trim();
      if (t.length >= 2 && /[A-Za-z]/.test(t) && !IMAGE_TEXT_RE.test(t)) {
        segments.push({ text: t, line: li });
      }
    }
  }

  // HTML fallback for links hidden behind icons/text.
  if (html && (!info.linkedIn || !info.website)) {
    const hrefs = extractHrefs(html);
    for (let h = 0; h < hrefs.length; h++) {
      const u = hrefs[h];
      if (!info.linkedIn) {
        const lm = u.match(LINKEDIN_RE);
        if (lm) {
          info.linkedIn = normalizeLinkedIn(lm[0]);
        }
      }
      if (senderOrg && /^https?:\/\//i.test(u)) {
        const host = hostOf(u);
        if (host === senderOrg || host.endsWith("." + senderOrg)) {
          websites.push(u.replace(/[?#].*$/, "").replace(/\/+$/, ""));
        }
      }
    }
  }
  info.website = pickWebsite(websites, senderOrg);

  // ---- name / designation / company ----
  const headLimit = Math.min(segments.length, 8);
  let nameIdx = -1;
  for (let s = 0; s < headLimit; s++) {
    if (strong && s > 2) {
      break;
    }
    if (!isNameLike(segments[s].text, sender)) {
      continue;
    }
    if (!strong) {
      const next = s + 1 < segments.length ? segments[s + 1].text : "";
      if (!next || !(isTitleLike(next) || isCompanyLike(next))) {
        continue;
      }
    }
    nameIdx = s;
    break;
  }
  if (nameIdx >= 0) {
    info.fullName = cleanName(segments[nameIdx].text);
  }
  info.fullName = completeName(info.fullName, sender);

  const searchFrom = nameIdx >= 0 ? nameIdx + 1 : 0;
  const searchTo = Math.min(segments.length, searchFrom + 6);
  let lastRoleIdx = nameIdx;
  for (let s = searchFrom; s < searchTo; s++) {
    const t = segments[s].text;
    if (isAddressLike(t)) {
      continue;
    }
    // "Designation, Company" / "Designation at Company" / "Designation - Company"
    const split = t.match(/^(.+?)\s*(?:,|\bat\b|@|\s[-\u2013\u2014]\s)\s*(.+)$/i);
    if (split && isTitleLike(split[1]) && isCompanyLike(split[2])) {
      if (!info.designation) {
        info.designation = tidy(split[1]);
      }
      if (!info.company) {
        info.company = tidy(split[2]);
      }
      lastRoleIdx = s;
      continue;
    }
    if (!info.designation && isTitleLike(t) && !COMPANY_STRONG_RE.test(t)) {
      info.designation = tidy(t);
      lastRoleIdx = s;
      continue;
    }
    if (!info.company && isCompanyLike(t)) {
      info.company = tidy(t);
      lastRoleIdx = s;
      continue;
    }
  }
  // Positional fallback: a short Title-Case line right after the designation is usually the company.
  if (strong && !info.company && info.designation && lastRoleIdx + 1 < segments.length) {
    const t = segments[lastRoleIdx + 1].text;
    if (
      t.length <= 60 && !/\d/.test(t) && !isAddressLike(t) && !isTitleLike(t) && !SIGNOFF_RE.test(t) &&
      !/\b(?:mobile|phone|email|e-mail|tel|fax|address|website|regards|thanks|confidential)\b/i.test(t) &&
      t.split(/\s+/).length <= 6 && /^[A-Z0-9]/.test(t)
    ) {
      info.company = tidy(t);
    }
  }

  // ---- address ----
  info.address = extractAddress(segments, nameIdx);

  return { info: info, strong: strong };
}
function extractPhones(line: string, info: ContactInfo): string {
  const re = new RegExp(PHONE_RE.source, "g");
  let out = line;
  let m: RegExpExecArray | null = re.exec(line);
  while (m) {
    const raw = m[0];
    const start = m.index;
    const end = start + raw.length;
    const candidates: string[] = [];
    const digits = digitsOf(raw);
    if (digits.length > 15) {
      const pieces = raw.split(/\s{2,}|\s+(?=\+)|\s*\/\s*/);
      for (let p = 0; p < pieces.length; p++) {
        candidates.push(pieces[p]);
      }
    } else {
      candidates.push(raw);
    }
    const before = line.slice(Math.max(0, start - 30), start).split(/[|\u2022\u00B7,;]/).pop() || "";
    const after = line.slice(end, end + 15);
    for (let c = 0; c < candidates.length; c++) {
      const num = candidates[c].trim().replace(/^[(\s]+(?=\+)|[\s(.-]+$/g, "");
      const d = digitsOf(num);
      if (d.length < 8 || d.length > 15) {
        continue;
      }
      if (/^\d{1,4}[\/.-]\d{1,2}[\/.-]\d{1,4}$/.test(num)) {
        continue; // a date, not a phone
      }
      const kind = phoneKind(before, after, d, num);
      const pretty = num.replace(/\s+/g, " ");
      if (kind === "fax") {
        continue;
      }
      if (kind === "mobile") {
        if (!info.mobile) {
          info.mobile = pretty;
        }
      } else if (!info.officePhone) {
        info.officePhone = pretty;
      } else if (!info.mobile && isIndianMobile(d, num)) {
        info.mobile = pretty;
      }
    }
    out = out.replace(raw, " ");
    m = re.exec(line);
  }
  return out;
}
function phoneKind(before: string, after: string, digits: string, formatted: string): string {
  const b = before.replace(/\s+$/, "");
  const afterLabel = after.match(AFTER_LABEL_RE);
  if (FAX_LABEL_RE.test(b) || (afterLabel && /^f/i.test(afterLabel[1]))) {
    return "fax";
  }
  if (/\uD83D\uDCF1/.test(before) || MOBILE_LABEL_RE.test(b) || (afterLabel && /^(?:m|c)/i.test(afterLabel[1]))) {
    return "mobile";
  }
  if (/\u260E/.test(before) || OFFICE_LABEL_RE.test(b) || (afterLabel && /^(?:o|w|d|r)/i.test(afterLabel[1]))) {
    return "office";
  }
  return isIndianMobile(digits, formatted) ? "mobile" : "office";
}
function normalizeLinkedIn(u: string): string {
  const path = u.replace(/^(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\//i, "").replace(/[?#].*$/, "").replace(/\/+$/, "");
  return "https://www.linkedin.com/" + path;
}
function isWebsite(u: string): boolean {
  const host = hostOf(u);
  if (!host || host.indexOf(".") < 0 || SOCIAL_HOST_RE.test(host) || TRACKING_HOST_RE.test(host)) {
    return false;
  }
  if (/\.(?:png|jpe?g|gif|bmp|svg|webp|pdf|docx?|xlsx?|pptx?|zip|txt|csv)$/i.test(host)) {
    return false;
  }
  if (/^https?:\/\//i.test(u) || /^www\./i.test(host)) {
    return true;
  }
  const labels = host.split(".");
  const tld2 = labels.slice(-2).join(".");
  const tld1 = labels[labels.length - 1];
  return labels.length >= 2 && labels[0].length >= 2 && (COMMON_TLDS.test(tld2) || COMMON_TLDS.test(tld1));
}
function pickWebsite(candidates: string[], senderOrg: string): string {
  if (!candidates.length) {
    return "";
  }
  if (senderOrg) {
    for (let i = 0; i < candidates.length; i++) {
      const h = hostOf(candidates[i]);
      if (h === senderOrg || h.endsWith("." + senderOrg)) {
        return normalizeWebsite(candidates[i]);
      }
    }
  }
  for (let i = 0; i < candidates.length; i++) {
    if (/^(?:https?:\/\/|www\.)/i.test(candidates[i])) {
      return normalizeWebsite(candidates[i]);
    }
  }
  return normalizeWebsite(candidates[0]);
}
// Keep only the site address: "https://www.acme.com/contact?x=1" -> "www.acme.com"
function normalizeWebsite(u: string): string {
  const host = hostOf(u);
  if (/^www\./i.test(host)) {
    return host;
  }
  const scheme = u.match(/^(https?):\/\//i);
  return scheme ? scheme[1].toLowerCase() + "://" + host : host;
}
function extractHrefs(html: string): string[] {
  const m = HTML_CUT_RE.exec(html);
  const top = m ? html.slice(0, m.index) : html;
  const out: string[] = [];
  const re = /href\s*=\s*["']([^"']+)["']/gi;
  let h: RegExpExecArray | null = re.exec(top);
  while (h) {
    out.push(unwrapSafeLink(h[1].replace(/&amp;/g, "&")));
    h = re.exec(top);
  }
  return out;
}
function isNameLike(s: string, sender: string): boolean {
  const t = s.replace(NAME_PREFIX_RE, "").replace(/[,.;:]+$/, "").trim();
  if (t.length < 2 || t.length > 40) {
    return false;
  }
  if (!/^[A-Za-z\u00C0-\u024F][A-Za-z\u00C0-\u024F.'-]*(?:\s+[A-Za-z\u00C0-\u024F][A-Za-z\u00C0-\u024F.'-]*){0,4}$/.test(t)) {
    return false;
  }
  if (NAME_STOP_RE.test(t) || TITLE_RE.test(t) || COMPANY_STRONG_RE.test(t) || COMPANY_WEAK_RE.test(t) || CITY_RE.test(t)) {
    return false;
  }
  const words = t.split(/\s+/);
  const allCaps = t === t.toUpperCase();
  if (!allCaps) {
    for (let i = 0; i < words.length; i++) {
      if (!/^[A-Z\u00C0-\u00DE]/.test(words[i]) && !/^(?:de|da|van|von|bin|binti|al|el|la|le|di|du)$/.test(words[i])) {
        return false;
      }
    }
  }
  if (words.length === 1) {
    const local = sender.split("@")[0].toLowerCase().replace(/[^a-z]/g, "");
    if (t.length < 3 || local.indexOf(t.toLowerCase()) < 0) {
      return false;
    }
  }
  return true;
}
function cleanName(s: string): string {
  const t = s.replace(/[,.;:]+$/, "").replace(/\s+/g, " ").trim();
  return t === t.toUpperCase() ? titleCase(t) : t;
}
function completeName(name: string, sender: string): string {
  const local = sender.split("@")[0].toLowerCase();
  const m = local.match(/^([a-z]{2,})[._-]([a-z]{2,})$/);
  if (!name) {
    return m ? titleCase(m[1] + " " + m[2]) : "";
  }
  // "Sachin" + sachin.chauhan@ -> "Sachin Chauhan"
  if (name.indexOf(" ") < 0 && m && m[1] === name.toLowerCase()) {
    return titleCase(m[1] + " " + m[2]);
  }
  return name;
}
// Removes the sentence-like parts of a line ("... | Please Note: if you can't reach me ...") and keeps the rest.
function stripSentences(line: string): string {
  const cut = line.search(/\b(?:please note|note\s*:|disclaimer\s*:)/i);
  const head = cut >= 0 ? line.slice(0, cut) : line;
  const parts = head.split(/\s*[|\u2022\u00B7]\s*/);
  const kept: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i].trim();
    if (p && !isSentence(p)) {
      kept.push(p);
    }
  }
  return kept.join(" | ");
}
function isSentence(s: string): boolean {
  const words = s.replace(/[|\u2022\u00B7]/g, " ").trim().split(/\s+/).length;
  return words >= 6 && SENTENCE_RE.test(s);
}
function isTitleLike(s: string): boolean {
  return s.length <= 80 && !/\d{3,}/.test(s) && TITLE_RE.test(s) && !SENTENCE_RE.test(s) && s.split(/\s+/).length <= 10;
}
function isCompanyLike(s: string): boolean {
  if (s.length > 80 || s.split(/\s+/).length > 10 || isAddressLike(s) || SENTENCE_RE.test(s)) {
    return false;
  }
  if (COMPANY_STRONG_RE.test(s)) {
    return true;
  }
  return COMPANY_WEAK_RE.test(s) && !TITLE_RE.test(s);
}
function isAddressLike(s: string): boolean {
  if (ADDRESS_LABEL_RE.test(s)) {
    return true;
  }
  const hasDigit = /\d/.test(s);
  const hasComma = s.indexOf(",") >= 0;
  if (ADDRESS_WORD_RE.test(s) && (hasDigit || CITY_RE.test(s) || hasComma)) {
    return !(COMPANY_STRONG_RE.test(s) && !hasDigit);
  }
  if (PIN_RE.test(s) && (CITY_RE.test(s) || hasComma)) {
    return true;
  }
  return CITY_RE.test(s) && hasComma && s.length > 12 && !COMPANY_STRONG_RE.test(s);
}
function isAddressContinuation(s: string): boolean {
  return s.length <= 70 && (CITY_RE.test(s) || PIN_RE.test(s) || ADDRESS_WORD_RE.test(s)) && !TITLE_RE.test(s);
}
function extractAddress(segments: Segment[], nameIdx: number): string {
  for (let s = nameIdx + 1; s < segments.length; s++) {
    if (!isAddressLike(segments[s].text)) {
      continue;
    }
    const parts: string[] = [segments[s].text.replace(ADDRESS_LABEL_RE, "")];
    let lastLine = segments[s].line;
    for (let n = s + 1; n < segments.length && parts.length < 4; n++) {
      const seg = segments[n];
      if (seg.line > lastLine + 1) {
        break;
      }
      if (isAddressLike(seg.text) || isAddressContinuation(seg.text)) {
        parts.push(seg.text.replace(ADDRESS_LABEL_RE, ""));
        lastLine = seg.line;
      } else {
        break;
      }
    }
    return parts
      .join(", ")
      .replace(/\s*,\s*(?:,\s*)+/g, ", ")
      .replace(/\s+/g, " ")
      .replace(/^[\s,]+|[\s,.]+$/g, "")
      .slice(0, 250);
  }
  return "";
}
function tidy(s: string): string {
  return s.replace(/\s+/g, " ").replace(/^[\s,;:\-\u2013|]+|[\s,;:\-\u2013|]+$/g, "").trim();
}
