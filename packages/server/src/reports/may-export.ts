// Whether a workspace may make a copy of what it shows as a file (a screen as a PDF): the one
// place that says so. Data may leave as CSV or as a report export with these two features.

export const mayExport = (ctx: { features: readonly string[] }): boolean =>
  ctx.features.includes('records.csv') || ctx.features.includes('reports.export');
