// Some languages write the names of the days with a small letter; at the start of a row it is a
// capital one.
export const css = `
.part-hours .times{max-inline-size:36rem}
.part-hours table{inline-size:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
.part-hours :is(th,td){padding-block:.625rem;border-block-end:1px solid var(--edge);text-align:start;vertical-align:baseline}
.part-hours th{inline-size:40%;padding-inline-end:var(--space);font-weight:600}
.part-hours th::first-letter{text-transform:uppercase}
.part-hours .note{margin-block-start:var(--space);color:var(--muted)}
.part-hours .times.on-surface{padding:calc(var(--space)*1.25);border-radius:var(--radius)}
@media (min-width:48rem){
.part-hours.v-table{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:calc(var(--space)*3)}
.part-hours.v-table .times{margin-block-start:0}
}
`;
