import { cleanHref, videoEmbed, type Action } from "@/lib/sites/studio/schema";
import { countdownEnd, countdownParts, headlineSentence, headlineWords, joinWords } from "@/lib/sites/studio/more-sections";
import { alignClasses, blockClasses, headingClasses, justifyClasses, padClasses, toneVars, widthClass } from "@/components/sites/studio/style";
import { action, Btn, Eyebrow, Frame, fld, Icon, img, Inner, link, list, str, type Ctx } from "@/components/sites/studio/ui";
import { Picture } from "@/components/sites/studio/art";
import { Head, PAD, type Render } from "@/components/sites/studio/section-parts";
import { ChangingWords, Countdown, Playlist, ShareBar, SpotMarkers, type PlaylistVideo, type ShareNetwork, type Spot } from "@/components/sites/studio/more-widgets";

/**
 * How the More group's sections draw (src/lib/sites/studio/more-sections.ts): Elementor Pro's countdown, flip boxes,
 * animated headline, hotspots, share buttons, table of contents, price list and video playlist. The parts that run in
 * the browser are in ./more-widgets.tsx; everything else is drawn here, on the server for the site and in the browser
 * for the editor's canvas, from the same code.
 *
 * As ./elements.tsx: a link a person typed is used only when `cleanHref` takes it; players are YouTube's
 * privacy-enhanced one and Vimeo's with Do Not Track, framed lazily, with a cover over them in the editor.
 */

/** A link a visitor may follow, from what was typed (`cleanHref`): the site's own paths inside a preview, null for none. */
function safeLink(c: Ctx, raw: unknown): string | null {
  const href = cleanHref(str(raw));
  return href ? link(c, href) : null;
}

/** A button whose address is one a site may hold, or none at all (a draft may keep one that isn't). */
function safeAction(raw: unknown): Action | null {
  const a = action(raw);
  const href = a ? cleanHref(a.href) : null;
  return a && href ? { label: a.label, href } : null;
}

const outside = (href: string) => /^https?:\/\//.test(href);

// ─── Countdown ──────────────────────────────────────────────────────────────────────────────────────────────

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "Thursday 31 December 2026, 6:00 pm, India time": what a countdown counts to, from what was typed, never from a clock. */
function untilWords(raw: unknown): string {
  const p = countdownParts(raw);
  if (!p) return "";
  const weekday = WEEKDAYS[new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay()];
  return `${weekday} ${p.day} ${MONTHS[p.month - 1]} ${p.year}, ${p.hour % 12 || 12}:${String(p.minute).padStart(2, "0")} ${p.hour < 12 ? "am" : "pm"}, India time`;
}

const countdown: Render = (c, s) => {
  const st = s.style;
  const end = countdownEnd(s.props.endsAt);
  const btn = safeAction(s.props.action);
  return (
    <Inner width={widthClass(st.width, "narrow")} className={padClasses(st, PAD)}>
      <Head c={c} s={s} center className="mb-10" />
      <div className={alignClasses(st, "center")}>
        {end !== null ? (
          <Countdown end={end} until={untilWords(s.props.endsAt)} over={str(s.props.over)} cards={(st.layout ?? "boxes") === "boxes"} editing={c.editing} justify={justifyClasses(st, "center")} />
        ) : (
          c.editing && (
            <p {...fld(c, "endsAt")} className="rounded-[var(--r)] bg-[var(--s-card)] p-6 text-sm text-[var(--s-muted)]">
              Write the date and time under Content, like 2026-12-31T18:00.
            </p>
          )
        )}
      </div>
      {btn && (
        <div className={`mt-8 flex ${justifyClasses(st, "center")}`}>
          <Btn c={c} a={btn} path="action" />
        </div>
      )}
    </Inner>
  );
};

// ─── Flip boxes ─────────────────────────────────────────────────────────────────────────────────────────────

/*
 * Where the pointer can hover, a box's two faces share one place and it turns over when pointed at, or when the
 * keyboard is inside it (its back's button, or the box itself when the back has none). For people who asked for less
 * motion, and in the Fade layout, the back fades in over the front instead of turning. On touch screens, and in the
 * editor (where every word must stay clickable), both faces are shown, one under the other.
 */
const FLIP_BOX = "flex flex-col gap-3 [@media(hover:hover)]:grid [@media(hover:hover)]:gap-0";
const TURN = "transition-transform duration-700 [@media(hover:hover)]:transform-3d motion-safe:group-hover/flip:rotate-y-180 [@media(hover:hover)]:motion-safe:group-focus-within/flip:rotate-y-180";
const FACE = "[@media(hover:hover)]:[grid-area:1/1] [@media(hover:hover)]:backface-hidden";
const TURN_BACK = "[@media(hover:hover)]:motion-safe:rotate-y-180 [@media(hover:hover)]:motion-reduce:opacity-0 motion-reduce:group-hover/flip:opacity-100 [@media(hover:hover)]:motion-reduce:group-focus-within/flip:opacity-100";
const FADE_BACK = "transition-opacity duration-300 [@media(hover:hover)]:opacity-0 group-hover/flip:opacity-100 [@media(hover:hover)]:group-focus-within/flip:opacity-100";

const flipBoxes: Render = (c, s) => {
  const st = s.style;
  const fade = st.layout === "fade";
  const boxes = list<Record<string, unknown>>(s.props.boxes);
  const n = boxes.length;
  const cols = n >= 5 ? "@3xl:grid-cols-2 @5xl:grid-cols-3" : n === 4 ? "@3xl:grid-cols-2 @5xl:grid-cols-4" : n === 3 ? "@3xl:grid-cols-3" : n === 2 ? "@3xl:grid-cols-2" : "mx-auto max-w-sm";
  const still = c.editing;
  return (
    <Inner width={widthClass(st.width)} className={padClasses(st, PAD)}>
      <Head c={c} s={s} center className="mb-10" />
      <ul className={`grid gap-4 @3xl:gap-6 ${cols}`}>
        {boxes.map((it, i) => {
          const title = str(it.title);
          const text = str(it.text);
          const image = img(it.image);
          const btn = safeAction(it.action);
          const front = (
            <div className={`${still ? "" : FACE} relative flex min-h-56 flex-col items-center justify-center gap-4 overflow-hidden rounded-[var(--r)] bg-[var(--s-card)] p-6 text-center`}>
              {image ? (
                <>
                  <div {...fld(c, `boxes.${i}.image`)} className="absolute inset-0">
                    <Picture image={image} className="h-full w-full" />
                  </div>
                  <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/25 to-transparent" />
                  <h3 {...fld(c, `boxes.${i}.title`)} className="studio-h relative mt-auto text-balance text-2xl text-white">
                    {title}
                  </h3>
                </>
              ) : (
                <>
                  <span {...fld(c, `boxes.${i}.icon`)} className="text-[var(--s-accent)]">
                    <Icon name={it.icon} className="h-10 w-10" />
                  </span>
                  <h3 {...fld(c, `boxes.${i}.title`)} className="studio-h text-balance text-2xl">
                    {title}
                  </h3>
                </>
              )}
            </div>
          );
          const back = (
            <div className={`${still ? "" : `${FACE} ${fade ? FADE_BACK : TURN_BACK}`} studio-tone flex min-h-56 flex-col items-center justify-center gap-4 rounded-[var(--r)] p-6 text-center`} style={toneVars(c.doc, { tone: "accent" })}>
              {/* The title again, for whoever sees only this side; screen readers have it from the front. */}
              <p aria-hidden="true" className="studio-h text-xl">
                {title}
              </p>
              {text && (
                <p {...fld(c, `boxes.${i}.text`)} className="whitespace-pre-line text-pretty leading-relaxed">
                  {text}
                </p>
              )}
              <Btn c={c} a={btn} path={`boxes.${i}.action`} />
            </div>
          );
          // With no button on the back, the box itself takes the keyboard's focus, so the back can be turned to.
          const focusable = !still && !btn;
          return (
            <li key={i} tabIndex={focusable ? 0 : undefined} className="group/flip perspective-distant rounded-[var(--r)]">
              <div className={still ? "flex flex-col gap-3" : `${FLIP_BOX} ${fade ? "" : TURN}`}>
                {front}
                {back}
              </div>
            </li>
          );
        })}
      </ul>
    </Inner>
  );
};

// ─── Animated heading ───────────────────────────────────────────────────────────────────────────────────────

/**
 * Screen readers hear one sentence with every word in it; people who asked for less motion see that sentence; everyone
 * else sees the words change one at a time (./more-widgets.tsx `ChangingWords`).
 */
const animatedHeadline: Render = (c, s, first) => {
  const st = s.style;
  const p = s.props;
  const before = str(p.heading).trim();
  const after = str(p.after).trim();
  const words = headlineWords(p);
  const look = st.layout === "underline" ? "underline decoration-[var(--s-accent)] decoration-[0.07em] underline-offset-[0.16em]" : "text-[var(--s-accent)]";
  const Tag = first ? "h1" : "h2";
  return (
    <Inner width={widthClass(st.width)} className={padClasses(st, PAD)}>
      <div className={`max-w-4xl space-y-4 ${alignClasses(st, "center")} ${blockClasses(st, "center")}`}>
        <Eyebrow c={c} text={str(p.eyebrow)} />
        <Tag className={`studio-h text-balance ${headingClasses(c.doc, st, "xl")}`}>
          <span className="sr-only">{headlineSentence(p)}</span>
          <span aria-hidden="true" className="motion-reduce:hidden">
            {before && <span {...fld(c, "heading")}>{before}</span>}{" "}
            {words.length > 0 ? (
              <ChangingWords words={words} effect={str(p.effect) === "type" ? "type" : "fade"} look={look} editing={c.editing} />
            ) : (
              c.editing && (
                <span {...fld(c, "words")} className="opacity-40">
                  …
                </span>
              )
            )}{" "}
            {after && <span {...fld(c, "after")}>{after}</span>}
          </span>
          <span aria-hidden="true" className="hidden motion-reduce:inline">
            {before} <span className={look}>{joinWords(words)}</span> {after}
          </span>
        </Tag>
      </div>
    </Inner>
  );
};

// ─── Picture with points ────────────────────────────────────────────────────────────────────────────────────

/** Where a point sits, 0 to 100 per cent; null for anything else, and such a point is only listed, not placed. */
function spotAt(raw: unknown): number | null {
  const t = str(raw).trim();
  const n = Number(t);
  return t !== "" && Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}

const hotspots: Render = (c, s, first) => {
  const st = s.style;
  const side = st.layout === "side";
  const image = img(s.props.image);
  const items = list<Record<string, unknown>>(s.props.spots).map((it, i) => ({ i, n: i + 1, label: str(it.label), text: str(it.text), x: spotAt(it.x), y: spotAt(it.y) }));
  const placed: Spot[] = items.flatMap((it) => (it.x !== null && it.y !== null ? [{ ...it, x: it.x, y: it.y }] : []));
  const picture =
    image || c.editing ? (
      <div className="relative">
        {image ? (
          <div {...fld(c, "image")} className="overflow-hidden rounded-[var(--r-img)]">
            <Picture image={image} className="block h-auto w-full" eager={first} />
          </div>
        ) : (
          <Frame c={c} image={null} path="image" className="aspect-[4/3] rounded-[var(--r-img)]" />
        )}
        <SpotMarkers spots={placed} editing={c.editing} />
      </div>
    ) : null;
  const listed = items.length ? (
    <ol aria-label="The points on the picture" className={side ? "space-y-5" : "grid gap-x-10 gap-y-5 @3xl:grid-cols-2"}>
      {items.map((it) => (
        <li key={it.i} className="flex items-start gap-3">
          <span aria-hidden="true" className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--s-accent)] text-sm font-semibold tabular-nums text-[var(--s-on-accent)]">
            {it.n}
          </span>
          <div className="min-w-0 space-y-1 pt-0.5">
            <p {...fld(c, `spots.${it.i}.label`)} className="font-semibold">
              {it.label}
            </p>
            {it.text && (
              <p {...fld(c, `spots.${it.i}.text`)} className="whitespace-pre-line leading-relaxed text-[var(--s-muted)]">
                {it.text}
              </p>
            )}
          </div>
        </li>
      ))}
    </ol>
  ) : null;
  return (
    <Inner width={widthClass(st.width)} className={padClasses(st, PAD)}>
      <Head c={c} s={s} className="mb-8" />
      <div className={side ? "grid items-start gap-8 @3xl:grid-cols-[3fr_2fr] @5xl:gap-12" : "space-y-8"}>
        {picture}
        {listed}
      </div>
    </Inner>
  );
};

// ─── Share buttons ──────────────────────────────────────────────────────────────────────────────────────────

const SHARE_ORDER: readonly ShareNetwork[] = ["whatsapp", "facebook", "x", "linkedin", "email", "copyLink"];

const shareButtons: Render = (c, s) => {
  const st = s.style;
  const networks = SHARE_ORDER.filter((n) => s.props[n] === true);
  if (!networks.length && !c.editing) return null;
  return (
    <Inner width={widthClass(st.width)} className={padClasses(st, { top: "m", bottom: "m" })}>
      <Head c={c} s={s} size="s" center className="mb-6" />
      {networks.length ? (
        <ShareBar networks={networks} names={st.layout === "names"} editing={c.editing} justify={justifyClasses(st, "center")} align={alignClasses(st, "center")} />
      ) : (
        <p className={`text-sm text-[var(--s-muted)] ${alignClasses(st, "center")}`}>Switch on at least one way to share under Content.</p>
      )}
    </Inner>
  );
};

// ─── Table of contents ──────────────────────────────────────────────────────────────────────────────────────

const toc: Render = (c, s) => {
  const st = s.style;
  const layout = st.layout ?? "list";
  const numbered = s.props.numbered === true;
  const title = str(s.props.heading).trim();
  // This page's other sections with a heading, as visitors see them: none that is hidden, and no other contents list.
  const entries = c.page.sections.flatMap((x) => {
    if (x.id === s.id || x.type === "toc" || x.hidden) return [];
    const text = x.type === "animatedHeadline" ? headlineSentence(x.props) : str(x.props.heading).trim();
    return text ? [{ id: x.id, text }] : [];
  });
  if (!entries.length && !c.editing) return null;
  const row = layout === "row";
  const List = numbered ? "ol" : "ul";
  const inside = (
    <nav aria-label={title || "On this page"} className={alignClasses(st, row ? "center" : "start")}>
      {title && (
        <h2 {...fld(c, "heading")} className="studio-h mb-3 text-xl">
          {title}
        </h2>
      )}
      {entries.length ? (
        <List className={row ? `flex flex-wrap gap-x-6 ${justifyClasses(st, "center")}` : ""}>
          {entries.map((e, k) => (
            <li key={e.id}>
              <a href={`#${e.id}`} className="inline-flex min-h-11 items-baseline gap-2 py-2 text-left underline-offset-4 hover:underline">
                {numbered && (
                  <span aria-hidden="true" className="tabular-nums text-[var(--s-muted)]">
                    {k + 1}.
                  </span>
                )}
                <span>{e.text}</span>
              </a>
            </li>
          ))}
        </List>
      ) : (
        <p className="text-sm text-[var(--s-muted)]">The sections on this page that have a heading are listed here.</p>
      )}
    </nav>
  );
  return (
    <Inner width={widthClass(st.width, row ? "normal" : "narrow")} className={padClasses(st, { top: "m", bottom: "m" })}>
      {layout === "box" ? <div className="rounded-[var(--r)] bg-[var(--s-card)] p-6 @3xl:p-8">{inside}</div> : inside}
    </Inner>
  );
};

// ─── Price list ─────────────────────────────────────────────────────────────────────────────────────────────

const priceList: Render = (c, s) => {
  const st = s.style;
  const two = st.layout === "two";
  const entries = list<Record<string, unknown>>(s.props.entries);
  const note = str(s.props.note);
  return (
    <Inner width={widthClass(st.width, two ? "normal" : "narrow")} className={padClasses(st, PAD)}>
      <Head c={c} s={s} center className="mb-10" />
      <ul className={two ? "grid gap-x-12 gap-y-8 @3xl:grid-cols-2" : "space-y-8"}>
        {entries.map((it, i) => {
          const image = img(it.image);
          const href = safeLink(c, it.href);
          const price = str(it.price);
          const detail = str(it.detail);
          const name = (
            <span {...fld(c, `entries.${i}.name`)} className="studio-h text-xl leading-snug">
              {str(it.name)}
            </span>
          );
          return (
            <li key={i} className="flex items-start gap-4">
              {image && (
                <div {...fld(c, `entries.${i}.image`)} className="h-16 w-16 shrink-0 overflow-hidden rounded-[var(--r-img)] bg-[var(--s-card)] @3xl:h-20 @3xl:w-20">
                  <Picture image={image} className="h-full w-full" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="flex items-baseline gap-3">
                  {href ? (
                    <a href={href} className="min-w-0 underline-offset-4 hover:underline" {...(outside(href) ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
                      {name}
                      {outside(href) && <span className="sr-only"> (opens in a new tab)</span>}
                    </a>
                  ) : (
                    <span className="min-w-0">{name}</span>
                  )}
                  {price && (
                    <>
                      {/* The dots between a name and its price, as a printed menu has them. */}
                      <span aria-hidden="true" className="min-w-6 flex-1 border-b-2 border-dotted border-[var(--s-line-strong)]" />
                      <span {...fld(c, `entries.${i}.price`)} className="shrink-0 font-semibold tabular-nums">
                        {price}
                      </span>
                    </>
                  )}
                </p>
                {detail && (
                  <p {...fld(c, `entries.${i}.detail`)} className="mt-1 leading-relaxed text-[var(--s-muted)]">
                    {detail}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {note && (
        <p {...fld(c, "note")} className={`mt-8 text-sm text-[var(--s-muted)] ${alignClasses(st, "center")}`}>
          {note}
        </p>
      )}
    </Inner>
  );
};

// ─── Video playlist ─────────────────────────────────────────────────────────────────────────────────────────

const videoPlaylist: Render = (c, s) => {
  const st = s.style;
  // On the site, only the videos that can play; in the editor every one, so each can be picked and filled in.
  const videos: PlaylistVideo[] = list<Record<string, unknown>>(s.props.videos).flatMap((it, i) => {
    const v = videoEmbed(it.video);
    return v || c.editing ? [{ i, title: str(it.title), embed: v?.embed ?? null, provider: v?.provider ?? null }] : [];
  });
  if (!videos.length && !c.editing) return null;
  return (
    <Inner width={widthClass(st.width)} className={padClasses(st, PAD)}>
      <Head c={c} s={s} className="mb-8" />
      {videos.length ? (
        <Playlist videos={videos} side={(st.layout ?? "side") === "side"} editing={c.editing} />
      ) : (
        <div {...fld(c, "videos")} className="flex aspect-video items-center justify-center rounded-[var(--r-img)] bg-[var(--s-card)] p-6 text-center text-sm text-[var(--s-muted)]">
          Add YouTube or Vimeo videos under Content.
        </div>
      )}
    </Inner>
  );
};

/** How the More group's sections draw (src/lib/sites/studio/more-sections.ts). */
export const MORE_RENDER = { countdown, flipBoxes, animatedHeadline, hotspots, shareButtons, toc, priceList, videoPlaylist } satisfies Record<string, Render>;
