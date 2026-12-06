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

## Building now: site identity and pictures

| Elementor | Ours |
| --- | --- |
| Site Identity: logo | A logo in the header (and footer), its height, with or without the name beside it |
| Site Identity: favicon | The site icon in the browser tab and on phones' home screens |
| Media library, upload | Your pictures: upload PNG, JPEG, WebP or GIF up to 5 MB, reuse them on any of the workspace's websites, alt text kept with each |
| Background: classic (image) | A background picture on any section, with a darkening overlay so words stay readable |

## Next: basic elements Elementor has free

Image (single picture, caption, link) · Video (YouTube or Vimeo, privacy-enhanced) · Google Maps · Social icons ·
Buttons · Spacer and divider · Counter / stats · Testimonials · Icon list · Image carousel / slider · Logos strip ·
Tabs · Progress bars · Star rating · Alert / notice.

## Then: Elementor Pro elements and site settings

- Price table and price list · Countdown · Flip box · Call to action with picture · Animated headline · Hotspots ·
  Share buttons · Blockquote · Table of contents · Video playlist · Media carousel · Reviews carousel.
- Motion effects: entrance animations per section, scrolling effects, sticky elements.
- Background: gradient, video, slideshow; shape dividers between sections; borders and shadows on cards.
- Global fonts: more Google fonts, custom font upload; global colours beyond seven.
- Popup builder with display conditions; floating WhatsApp / call buttons.
- Copy and paste a section's style; save a section to reuse; a section templates library.
- Maintenance / coming-soon mode; custom 404 page; cookie notice.
- Collaborative notes on the canvas.

## Not planned, and why

- Custom HTML, CSS and JavaScript (HTML widget, Custom Code): a customer's script on their site, served from our
  domain, can steal visitors' details and get the domain flagged. Embeds are offered one by one instead (video, map).
- WooCommerce builder: the shop, checkout and product pages here are Deskzo's own, from the business's product list.
- Posts, archives, loop builder, dynamic tags: there is no blog in version 2 yet; they come with one.
- Shortcode, sidebar, WordPress menu, login: WordPress features with no counterpart here.
