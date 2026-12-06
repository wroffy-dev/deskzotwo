# Deskzo Sites editor against Elementor (6 Dec 2026)

The owner asked for everything Elementor has that the website editor (version 2, `src/components/sites/studio`) lacks,
starting with the logo and pictures. This is the list, and what has been built from it. Elementor's own lists are from
elementor.com/pro (widgets by plan) and /features, read 6 Dec 2026; its settings and style controls are as its editor
has them.

## Already in the editor

- Drag sections from the library onto the page; a Navigator (layers) to select, reorder, duplicate, hide and delete.
- Undo and redo, autosave, History (published versions and saved drafts) with restore, preview, publish.
- Desktop, tablet and mobile on the canvas; space, alignment and heading size per screen; hide a section on a screen.
- Site-wide colours (seven), two fonts, heading scale, corners, button shape, small-label case.
- Per section: layout, background tone or colour, text colour, width, heading font, anchor.
- Header (three styles, sticky, announcement bar, a button) and footer (blurb, note, hours).
- Page SEO, sitemap, robots, llms.txt, structured data; search-engine switch (Website › Settings).
- Deskzo AI edits; an enquiry form that makes leads; shop, booking and pickup ordering flows.

## Built: site identity and pictures

| Elementor | Ours |
| --- | --- |
| Site Identity: logo | A logo in the header (and footer), its height, with or without the name beside it |
| Site Identity: favicon | The site icon in the browser tab and on phones' home screens |
| Media library, upload | Your pictures: upload PNG, JPEG, WebP or GIF up to 5 MB, reuse them on any of the workspace's websites, alt text kept with each |
| Background: classic (image) | A background picture on any section, with a darkening overlay so words stay readable |

## Built: basic elements Elementor has free

New sections in the library's Basic group, on Basic plans as well as Pro (`src/components/sites/studio/elements.tsx`,
checked by `npm run check:site-elements`):

| Elementor | Ours |
| --- | --- |
| Image | Picture: one picture, a caption and a link; across the page, a wide strip or small in the middle |
| Video | Video: YouTube (privacy-enhanced player, no cookies until it plays) or Vimeo (Do Not Track), with a start time |
| Google Maps | Map: Google's map of the business's address, or any place, three heights, "Open in Google Maps" |
| Social icons | Social links: Instagram, Facebook, YouTube, X, LinkedIn, WhatsApp, Pinterest, Threads, Google, website, email, phone |
| Button | Buttons: up to four, filled or outlined, in a row or one under another |
| Spacer, Divider | Space or line: space only, a line, a short line or three dots; its height under Style, Space |
| Counter | Numbers: count up as they come into view (never for people who asked for less motion) |
| Testimonial, Reviews | Testimonials: words, name, a line about them, their photo; cards, one under another, or a row that scrolls |
| Icon list | Icon list: one column, two, or in a row; each line may be a link |
| Logo carousel | Logos: in a row or a grid, in grey until pointed at if asked |
| Tabs | Tabs: above or beside, with the arrow keys as WAI-ARIA has them |
| Progress bar | Progress bars: label, share, thick or thin |
| Alert | Notice: for information, good news, please note or important; a box or a band |
| Image carousel, Slides | Slideshow: picture, heading, text and a button a slide; moving on by itself if asked, with a Pause button |
| Price table (Pro there) | Price table: plans side by side or a list, what's included line by line, one marked Recommended |

Deskzo AI writes their words but never their facts: the video, the map's place, social pages, numbers, testimonials,
bars and prices are entered by people (`src/lib/sites/studio/ai.ts` PEOPLE_ONLY).

## Built: Elementor Pro elements

A "More" group in the library, on Basic plans as well as Pro (`src/lib/sites/studio/more-sections.ts`, drawn by
`src/components/sites/studio/more-elements.tsx` and `more-widgets.tsx`):

| Elementor | Ours |
| --- | --- |
| Countdown | Countdown: days, hours, minutes and seconds to a date and time in India's time, then a message |
| Flip box | Flip boxes: a title on the front, words and a button on the back; turned by pointer or keyboard, both sides on touch screens |
| Animated headline | Animated heading: the last words change every few seconds; screen readers hear one sentence |
| Hotspots | Picture with points: numbered points that open a label and a few words, listed under the picture too |
| Share buttons | Share buttons: WhatsApp, Facebook, X, LinkedIn, email, copy the link; plain links, no scripts from those sites |
| Table of contents | Table of contents: the page's section headings as links |
| Price list | Price list: name, dots, price, a line and a picture; one column or two |
| Video playlist | Video playlist: up to 12 YouTube or Vimeo videos in one player, the list beside or under it |

## Built: section effects

Under a section's Style tab (`src/components/sites/studio/effects.tsx`, `site-extras.tsx`, `studio.css`):

| Elementor | Ours |
| --- | --- |
| Background: gradient | Fade to a second colour, down, across or corner to corner. Pro, as a section's own colours are |
| Background: video | Background video: YouTube (privacy-enhanced) or Vimeo, silent and looping, from a tablet up; phones and people who asked for less motion see the background picture |
| Shape dividers | Shape along the top or bottom: wave, curve, slant, point, zigzag, peaks, in the neighbouring section's tone |
| Motion effects: entrance animation | Coming into view: fade, rise, zoom, from the left or right; once, never in the editor, never for people who asked for less motion |
| Scrolling effects | Scrolling effect: the background picture moves slower than the page, in browsers with scroll-driven animations; elsewhere it stays still |

## Built: site-wide

| Elementor | Ours |
| --- | --- |
| Social icons in the footer | Footer social links, up to 12, as small marks |
| Floating buttons (Pro) | A WhatsApp or call button in the corner of every page; it waits above the phone bar and the cookie notice |
| Popup builder, display conditions | Popups: up to five; after a delay, half way down, or as the visitor goes to leave (half way down on phones); every page, the front page or one page; once per visitor, once a visit or on every page; a box in the middle, a card in the corner or a bar along the bottom. They open every time in the owner's preview, never in the editor |
| Maintenance mode | Website › Settings › Open to visitors: Open, Coming soon or Down for maintenance. Every address shows the screen with the logo and how to reach the business, and search engines are asked to leave the site out meanwhile |
| Custom 404 | The site's own 404 page, with its header and footer, its heading and words, and a button to the front page |
| Cookie notice (plugins) | A cookie notice along the bottom, with a link to read more, until the visitor says OK. Deskzo websites set no tracking cookies, so it is off unless the owner wants it |
| Global fonts | Eight more Google fonts: Playfair Display, Lora, Merriweather, Montserrat, Poppins, Inter, Nunito and Hind (Poppins and Hind with Hindi) |

## Website › Features

The owner asked for a way to switch off what a website doesn't need, seeing what is used and what isn't. Website ›
Features (`/site/features`, `site.publish`) lists every kind of section and every site-wide feature and effect, each as
"In use", with the pages, or "Not used", and a switch. Filters show in use, not used or switched off, and "Switch off
everything not used" does that in one go. What is switched off leaves the editor's library and panels; what is already
on a page stays there until it is taken away in the editor, and the page says so. Kept per website in
`sites."featuresOff"` (`src/lib/sites/studio/features.ts`, `src/lib/sites/site-switches.ts`).

All of the above is checked by `npm run check:site-elements`.

## Already covered by sections we had

- Call to action with a picture: Call to action, "Beside a picture"; and any section can have a background picture.
- Blockquote: "A note in your words".
- Media carousel: Slideshow. Reviews carousel: Testimonials, "A row that scrolls".

## Built: the rest of the list

The owner asked for the remaining items too (6 Dec 2026, "build the remaining ones too"):

| Elementor | Ours |
| --- | --- |
| Sticky (motion effects) | While the page scrolls: a section stays at the top, under the header if that stays too, or at the bottom. From a tablet up, never in the editor |
| Background slideshow | Up to five more pictures take turns behind a section with the background picture, a few seconds each. People who asked for less motion, and the editor, show the first |
| Border, box shadow | Site design › Shape: a line around cards, and a soft or lifted shadow under them, on every card of every section |
| Global colours (more than the system ones) | Your own colours: up to eight, named, offered as swatches beside a section's own colours. A section points at one, so changing it in Site design changes every section using it, and taking it away sends them back to their tone. Pro, as a section's own colours are |
| Custom fonts | Your fonts: up to four uploaded WOFF2, WOFF, TrueType or OpenType files of up to 2 MB, one weight each, kept with the pictures and served from the site's own address. The uploader confirms the business's licence allows web use; a chosen Deskzo font stands in while one loads |
| Copy style, paste style | Copy style and Paste style in a section's Style tab, kept on the device. Onto another kind of section its own layout stays; on Basic, a section's own colours aren't pasted; what Website › Features switched off isn't; and the editor says what was left out |
| Save as template, saved sections | Advanced › Save to reuse keeps a copy of the section, words, pictures and style, under a name. The library's Saved group adds it to any page of any of the workspace's websites, as a copy; Pro, module and switched-off kinds are offered as the library offers them (`site_saved_sections`, at most 100) |
| Notes (Elementor's collaboration notes) | Notes in the editor's top bar: a note pinned to a section or to the whole page, replies, Resolve and Reopen, filters for open or resolved and this page or all. A marker on each section with open notes opens them. Typing @ offers the people who may open the editor; whoever is mentioned, and on a reply the note's author and those who replied, is told in the bell, by email and push, with where the note is but never its words. Notes are only ever about the draft, never on the site or the preview (`site_notes`, `src/lib/sites/notes.ts`, checked by `npm run check:site-notes`) |

Website › Features lists the new ones too: staying on screen, the slideshow, your own colours, your fonts and card
lines and shadows. Besides notes, all are checked by `npm run check:site-elements`.

## Not planned, and why

- Star rating: stars a business gives itself read as customers' ratings. Testimonials carry customers' own words
  instead, and no review markup is sent to search engines (Google ignores self-serving reviews and may penalise them).

- Custom HTML, CSS and JavaScript (HTML widget, Custom Code): a customer's script on their site, served from our
  domain, can steal visitors' details and get the domain flagged. Embeds are offered one by one instead (video, map).
- WooCommerce builder: the shop, checkout and product pages here are Deskzo's own, from the business's product list.
- Posts, archives, loop builder, dynamic tags: there is no blog in version 2 yet; they come with one.
- Shortcode, sidebar, WordPress menu, login: WordPress features with no counterpart here.
