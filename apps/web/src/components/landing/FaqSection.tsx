import type { CSSProperties } from "react";
import { HOME_FAQ } from "@/lib/home-faq";

// Every answer renders open. Answer engines quote what is visible on the
// rendered page, and the index route emits the same HOME_FAQ list as
// FAQPage JSON-LD.
export function FaqSection() {
  return (
    <section
      id="faq"
      data-reveal-section
      className="scroll-mt-24 mx-auto max-w-7xl px-ds-lg py-ds-3xl"
    >
      <div className="grid gap-ds-2xl lg:grid-cols-[4fr_8fr]">
        <div>
          <p
            data-reveal="text"
            className="font-label text-label uppercase tracking-widest text-primary"
          >
            FAQ
          </p>
          <h2
            data-reveal="text"
            className="mt-ds-sm font-heading text-5xl font-extrabold leading-tight tracking-tight text-foreground"
          >
            Good questions.
          </h2>
          <p data-reveal="text" className="mt-ds-md font-body text-body text-muted-foreground">
            Requires iOS 16.4 or later. Supports Larger Text, Dark Interface and Reduced Motion.
          </p>
        </div>
        <div className="grid gap-ds-sm md:grid-cols-2">
          {HOME_FAQ.map((item, index) => (
            <div
              key={item.q}
              data-reveal="item"
              style={{ "--i": index } as CSSProperties}
              className="rounded-lg border border-border bg-card px-ds-lg py-ds-md hover:shadow-lg motion-safe:transition-[translate,box-shadow] motion-safe:duration-150 motion-safe:hover:-translate-y-0.5"
            >
              <h3 className="font-heading text-xl font-bold text-card-foreground">{item.q}</h3>
              <p className="mt-ds-sm max-w-3xl font-body text-body text-muted-foreground">
                {item.a}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
