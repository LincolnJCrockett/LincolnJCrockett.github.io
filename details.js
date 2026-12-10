// Small page behaviors shared by every page:
// - Shows a hairline under the sticky nav once the page is scrolled.
// - Animates expandable items (<details class="entry"> and <details class="sub">)
//   so they slide open and closed instead of jumping.

const siteHeader = document.querySelector("header");
if (siteHeader) {
  const markScrolled = () => siteHeader.classList.toggle("scrolled", window.scrollY > 4);
  window.addEventListener("scroll", markScrolled, { passive: true });
  markScrolled();
}

const DURATION = 280; // ms
const EASING = "cubic-bezier(0.2, 0, 0, 1)"; // quick start, gentle finish
const reduceMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

for (const details of document.querySelectorAll("details.entry, details.sub")) {
  const summary = details.querySelector(":scope > summary");
  const body = details.querySelector(":scope > .item-body, :scope > .sub-body");
  if (!summary || !body) continue;
  let animation = null;

  summary.addEventListener("click", (event) => {
    // A link inside the row (e.g. a paper title) opens the link instead of
    // toggling the item.
    if (event.target.closest("a")) return;
    if (reduceMotionQuery.matches) return; // let the browser open it instantly
    event.preventDefault();

    const closing = details.open && !details.classList.contains("closing");
    // Start from the current size, which may be mid-animation.
    const current = getComputedStyle(body);
    const from = details.open ? body.getBoundingClientRect().height : 0;
    const fromOpacity = details.open ? Number(current.opacity) : 0;
    const fromPadTop = details.open ? current.paddingTop : "0px";
    const fromPadBottom = details.open ? current.paddingBottom : "0px";
    if (animation) animation.cancel();

    details.classList.toggle("closing", closing);
    details.open = true;
    // The body's own padding has to shrink too, or it stays behind as a
    // sliver that snaps shut at the end.
    const natural = getComputedStyle(body);
    const toPadTop = closing ? "0px" : natural.paddingTop;
    const toPadBottom = closing ? "0px" : natural.paddingBottom;
    const to = closing ? 0 : body.scrollHeight;

    body.style.overflow = "hidden";
    const anim = body.animate(
      {
        height: [`${from}px`, `${to}px`],
        paddingTop: [fromPadTop, toPadTop],
        paddingBottom: [fromPadBottom, toPadBottom],
        opacity: [fromOpacity, closing ? 0 : 1],
      },
      // Hold the final frame until we've cleaned up, so the full-size body
      // never flashes back for a frame before the item closes.
      { duration: DURATION, easing: EASING, fill: "forwards" },
    );
    animation = anim;
    anim.onfinish = () => {
      if (animation !== anim) return;
      animation = null;
      if (closing) {
        details.open = false;
        details.classList.remove("closing");
      }
      body.style.overflow = "";
      anim.cancel();
    };
  });
}
