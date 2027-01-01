// In `cards` and `list` the link of the name covers the whole item: more to aim at for a thumb.
export const css = `
.part-services .lead{max-inline-size:44rem;color:var(--muted);font-size:1.1875rem}
.part-services .items{display:grid;margin-block-start:calc(var(--space)*2);padding:0;list-style:none}
.part-services .item{position:relative}
.part-services .about>*+*{margin-block-start:.5rem}
.part-services .price{font-weight:700}
.part-services .item a:hover{text-decoration-thickness:2px}
.part-services:not(.v-prices) .item a::after{content:"";position:absolute;inset:0}
.part-services.v-cards .items{grid-template-columns:repeat(auto-fill,minmax(min(100%,17rem),1fr));gap:calc(var(--space)*1.5)}
.part-services.v-cards .item{display:flex;flex-direction:column;border-radius:var(--radius)}
.part-services.v-cards .picture{aspect-ratio:3/2;object-fit:cover;border-end-start-radius:0;border-end-end-radius:0}
.part-services.v-cards .about{padding:calc(var(--space)*1.25)}
.part-services.v-cards .price{margin-block-start:auto;padding:0 calc(var(--space)*1.25) calc(var(--space)*1.25)}
.part-services.v-list .item{display:grid;grid-template-columns:minmax(0,1fr);align-items:start;gap:.5rem var(--space);padding-block:calc(var(--space)*1.25);border-block-start:1px solid var(--edge)}
.part-services.v-list .pictured{grid-template-columns:6rem minmax(0,1fr)}
.part-services.v-list .picture{grid-row:1/span 2;aspect-ratio:1;object-fit:cover}
.part-services.v-list .price{grid-column:-2/-1}
.part-services.v-prices .items{column-gap:calc(var(--space)*3)}
.part-services.v-prices .item{display:grid;grid-template-columns:minmax(0,1fr) fit-content(40%);align-items:baseline;gap:var(--space);padding-block:var(--space);border-block-end:1px solid var(--edge)}
.part-services.v-prices h3{font-size:1.125rem}
.part-services.v-prices .price{text-align:end}
@media (min-width:48rem){
.part-services.v-list .item{grid-template-columns:minmax(0,1fr) minmax(0,12rem);gap:calc(var(--space)*2)}
.part-services.v-list .pictured{grid-template-columns:11rem minmax(0,1fr) minmax(0,12rem)}
.part-services.v-list .picture{grid-row:auto;aspect-ratio:4/3}
.part-services.v-list .price{line-height:1.5rem;text-align:end}
.part-services.v-prices .items{grid-template-columns:repeat(2,minmax(0,1fr))}
}
`;
