# Deskzo Sites editor against Elementor (6 Dec 2026)

The owner asked for everything Elementor has that the website editor (version 2, `src/components/sites/studio`) lacks,
starting with the logo and pictures. This is the list, in the order it is being built. Elementor's own lists are from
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

## Then: Elementor Pro elements and site settings

- Social links in the footer and a floating WhatsApp / call button (next).
- Price list · Countdown · Flip box · Call to action with picture · Animated headline · Hotspots ·
  Share buttons · Blockquote · Table of contents · Video playlist · Media carousel · Reviews carousel.
- Motion effects: entrance animations per section, scrolling effects, sticky elements.
- Background: gradient, video, slideshow; shape dividers between sections; borders and shadows on cards.
- Global fonts: more Google fonts, custom font upload; global colours beyond seven.
- Popup builder with display conditions.
- Copy and paste a section's style; save a section to reuse; a section templates library.
- Maintenance / coming-soon mode; custom 404 page; cookie notice.
- Collaborative notes on the canvas.

## Not planned, and why

- Star rating: stars a business gives itself read as customers' ratings. Testimonials carry customers' own words
  instead, and no review markup is sent to search engines (Google ignores self-serving reviews and may penalise them).

- Custom HTML, CSS and JavaScript (HTML widget, Custom Code): a customer's script on their site, served from our
  domain, can steal visitors' details and get the domain flagged. Embeds are offered one by one instead (video, map).
- WooCommerce builder: the shop, checkout and product pages here are Deskzo's own, from the business's product list.
- Posts, archives, loop builder, dynamic tags: there is no blog in version 2 yet; they come with one.
- Shortcode, sidebar, WordPress menu, login: WordPress features with no counterpart here.
