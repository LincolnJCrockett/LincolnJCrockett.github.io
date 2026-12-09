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
    if (reduceMotionQuery.matches) return; // let the browser open it instantly
    event.preventDefault();

    const closing = details.open && !details.classList.contains("closing");
    // Start from the current height, which may be mid-animation.
    const from = details.open ? body.getBoundingClientRect().height : 0;
    const fromOpacity = details.open ? Number(getComputedStyle(body).opacity) : 0;
    if (animation) animation.cancel();

    details.classList.toggle("closing", closing);
    details.open = true;
    const to = closing ? 0 : body.scrollHeight;

    body.style.overflow = "hidden";
    animation = body.animate(
      {
        height: [`${from}px`, `${to}px`],
        opacity: [fromOpacity, closing ? 0 : 1],
      },
      { duration: DURATION, easing: EASING },
    );
    animation.onfinish = () => {
      animation = null;
      body.style.overflow = "";
      if (closing) {
        details.open = false;
        details.classList.remove("closing");
      }
    };
  });
}
