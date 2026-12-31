// The strip shows a part of the next picture, so that it is seen that there is more.
export const css = `
.part-gallery .pictures{padding:0;list-style:none}
.part-gallery .picture{aspect-ratio:4/3;object-fit:cover}
.part-gallery figcaption{margin-block-start:.5rem;color:var(--muted);font-size:1rem}
.part-gallery.v-grid .pictures{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,17rem),1fr));gap:var(--space)}
.part-gallery .strip{margin-block-start:calc(var(--space)*2);overflow-x:auto;scroll-snap-type:x mandatory;padding-block-end:var(--space)}
.part-gallery.v-strip .pictures{display:flex;gap:var(--space)}
.part-gallery.v-strip li{flex:0 0 min(82%,24rem);min-inline-size:0;scroll-snap-align:start}
.part-gallery.v-grid h1+.pictures,.part-gallery.v-grid h2+.pictures{margin-block-start:calc(var(--space)*2)}
@media (min-width:48rem){
.part-gallery.v-grid .pictures{gap:calc(var(--space)*1.5)}
}
`;
