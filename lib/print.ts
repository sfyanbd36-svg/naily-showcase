export type PrintSize = "thermal" | "a4";

const PX_PER_MM = 96 / 25.4;
const PAPER_WIDTH_MM = 80;
const CONTENT_WIDTH_MM = 72;

function findReceipt(): HTMLElement | null {
  return (
    document.querySelector<HTMLElement>(".rcpt-print .rcpt") ??
    document.querySelector<HTMLElement>(".rcpt")
  );
}

function pageRule(size: PrintSize, heightMm: number): string {
  if (size === "a4") return "@page { size: A4; margin: 10mm; }";
  return `@page { size: ${PAPER_WIDTH_MM}mm ${Math.max(heightMm, 120)}mm; margin: 0; }`;
}

function receiptStyles(size: PrintSize, heightMm: number): string {
  const width = size === "a4" ? "100%" : `${CONTENT_WIDTH_MM}mm`;
  return `
    html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
    body {
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
      font-family: "Tajawal", "Cairo", "Noto Sans Arabic", "Geeza Pro", "Arial", sans-serif !important;
      direction: rtl;
      overflow: visible !important;
    }
    ${pageRule(size, heightMm)}
    .rcpt table, .rcpt tr, .rcpt section, .rcpt footer, .rcpt .rcpt-sum-row, .rcpt .rcpt-pay-row, .rcpt .rcpt-kv { page-break-inside: avoid; break-inside: avoid; }
    .rcpt {
      width: ${width} !important;
      margin: 0 auto !important;
      box-shadow: none !important;
      border-radius: 0 !important;
      overflow: visible !important;
      display: block !important;
      height: auto !important;
      max-height: none !important;
      font-family: "Tajawal", "Cairo", "Noto Sans Arabic", "Geeza Pro", "Arial", sans-serif !important;
      direction: rtl;
    }
    .rcpt .rcpt-no, .rcpt .rcpt-ltr {
      font-family: ui-monospace, "SF Mono", Menlo, monospace !important;
      direction: ltr;
      unicode-bidi: isolate;
    }
    .rcpt .rcpt-doc, .rcpt .rcpt-thanks, .rcpt .rcpt-sum-total, .rcpt .rcpt-item-name {
      font-weight: 800 !important;
      color: #111 !important;
    }
    .rcpt .rcpt-label, .rcpt .rcpt-sub, .rcpt .rcpt-foot-line, .rcpt .rcpt-pays-title, .rcpt .rcpt-sum-row > span:first-child {
      color: #2f2a25 !important;
    }
    .rcpt-print { display: block !important; overflow: visible !important; height: auto !important; }
  `;
}

function copyStyles(target: Document) {
  const base = target.createElement("base");
  base.href = window.location.origin + "/";
  target.head.appendChild(base);

  const nodes = document.querySelectorAll<HTMLElement>('link[rel="stylesheet"], style');
  nodes.forEach((node) => {
    target.head.appendChild(node.cloneNode(true));
  });
  const html = document.documentElement;
  target.documentElement.setAttribute("dir", "rtl");
  target.documentElement.setAttribute("lang", "ar");
  const htmlClass = html.getAttribute("class");
  if (htmlClass) target.documentElement.setAttribute("class", htmlClass);
  for (const attr of Array.from(html.attributes)) {
    if (attr.name.startsWith("data-")) target.documentElement.setAttribute(attr.name, attr.value);
  }
  const bodyClass = document.body.getAttribute("class");
  if (bodyClass) target.body.setAttribute("class", bodyClass);
  if (html.style.cssText) target.documentElement.style.cssText = html.style.cssText;
}

function waitForFrameAssets(frame: HTMLIFrameElement, timeout = 1500) {
  return new Promise<void>((resolve) => {
    const doc = frame.contentDocument;
    if (!doc) return resolve();
    const links = Array.from(doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'));
    const images = Array.from(doc.images);
    let pending = 1;

    const done = () => {
      pending -= 1;
      if (pending <= 0) {
        clearTimeout(timer);
        resolve();
      }
    };

    const timer = setTimeout(() => resolve(), timeout);

    links.forEach((link) => {
      if ((link as any).sheet) return;
      pending += 1;
      link.addEventListener("load", done, { once: true });
      link.addEventListener("error", done, { once: true });
    });

    images.forEach((img) => {
      if (img.complete) return;
      pending += 1;
      img.addEventListener("load", done, { once: true });
      img.addEventListener("error", done, { once: true });
    });

    const fonts = (doc as Document & { fonts?: FontFaceSet }).fonts;
    if (fonts?.ready) {
      pending += 1;
      fonts.ready.then(done, done);
    }

    done();
  });
}

export async function printReceipt(size: PrintSize = "thermal") {
  const source = findReceipt();
  if (!source) {
    window.print();
    return;
  }

  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText =
    "position:fixed;top:0;left:-10000px;width:80mm;height:600mm;border:0;visibility:hidden;";
  document.body.appendChild(frame);

  const doc = frame.contentDocument;
  if (!doc) {
    frame.remove();
    window.print();
    return;
  }

  doc.open();
  doc.write("<!doctype html><html dir=\"rtl\" lang=\"ar\"><head><meta charset=\"utf-8\"></head><body></body></html>");
  doc.close();
  copyStyles(doc);

  const wrapper = doc.createElement("div");
  wrapper.className = "rcpt-print";
  const clone = source.cloneNode(true) as HTMLElement;
  wrapper.appendChild(clone);
  doc.body.appendChild(wrapper);

  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
  const heightMm =
    size === "thermal"
      ? Math.max(
          120,
          Math.ceil(Math.max(clone.getBoundingClientRect().height, clone.scrollHeight) / PX_PER_MM) + 20
        )
      : 297;

  const styleEl = doc.createElement("style");
  styleEl.textContent = receiptStyles(size, heightMm);
  doc.head.appendChild(styleEl);

  await waitForFrameAssets(frame);
  await new Promise((r) => setTimeout(r, 150));

  try {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
  } finally {
    setTimeout(() => frame.remove(), 60_000);
  }
}
