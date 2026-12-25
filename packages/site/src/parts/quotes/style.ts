export const css = `
.part-quotes .quotes{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,18rem),1fr));gap:calc(var(--space)*1.5);padding:0;list-style:none}
.part-quotes h1+.quotes,.part-quotes h2+.quotes{margin-block-start:calc(var(--space)*2)}
.part-quotes li{padding:calc(var(--space)*1.25);border-radius:var(--radius)}
.part-quotes figure{display:flex;flex-direction:column;block-size:100%;gap:var(--space)}
.part-quotes figcaption{margin-block-start:auto}
.part-quotes .who{display:block;font-weight:700}
.part-quotes .source{display:block;font-size:1rem}
.part-quotes .large{grid-column:1/-1;max-inline-size:52rem;border-radius:0;padding:0;padding-inline-start:var(--space);border-inline-start:4px solid var(--edge)}
.part-quotes .large blockquote{font-size:clamp(1.25rem,1rem + 1.2vw,1.75rem);line-height:1.45}
`;
