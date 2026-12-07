// Renders a `PrintNode` to a PDF with `@react-pdf/renderer`, which is loaded only when a PDF is
// made. The standard Helvetica font is used: no font file is downloaded.
import type { PrintNode } from '@erp/blocks';
import type { ReactElement } from 'react';

type Pdf = typeof import('@react-pdf/renderer');

function view(pdf: Pdf, node: PrintNode, key: number): ReactElement {
  const { View, Text } = pdf;
  const styles = {
    title: { fontSize: 20, fontWeight: 700, marginBottom: 8 },
    heading: { fontSize: 13, fontWeight: 700, marginTop: 10, marginBottom: 4 },
    body: { fontSize: 10, marginBottom: 4 },
    muted: { fontSize: 10, color: '#666666', marginBottom: 4 },
    field: { flexDirection: 'row', gap: 8, marginBottom: 3, fontSize: 10 },
    label: { width: '30%', color: '#555555' },
    value: { width: '70%' },
    table: { marginBottom: 6, fontSize: 10 },
    tableRow: { flexDirection: 'row', gap: 6, paddingVertical: 2 },
    head: { fontWeight: 700 },
    divider: { borderBottomWidth: 1, borderBottomColor: '#cccccc', marginVertical: 6 },
  } as const;
  switch (node.kind) {
    case 'text':
      return (
        <Text key={key} style={styles[node.style ?? 'body']}>
          {node.text}
        </Text>
      );
    case 'field':
      return (
        <View key={key} style={styles.field} wrap={false}>
          <Text style={styles.label}>{node.label}</Text>
          <Text style={styles.value}>{node.value}</Text>
        </View>
      );
    case 'table':
      return (
        <View key={key} style={styles.table}>
          <View style={[styles.tableRow, styles.head]}>
            {node.columns.map((c, i) => (
              <Text key={i} style={{ flexGrow: 1, flexBasis: 0 }}>
                {c}
              </Text>
            ))}
          </View>
          {node.rows.map((row, r) => (
            <View key={r} style={styles.tableRow} wrap={false}>
              {row.map((cell, i) => (
                <Text key={i} style={{ flexGrow: 1, flexBasis: 0 }}>
                  {cell}
                </Text>
              ))}
            </View>
          ))}
        </View>
      );
    case 'stack':
      return <View key={key}>{node.children.map((c, i) => view(pdf, c, i))}</View>;
    case 'row':
      return (
        <View key={key} style={{ flexDirection: 'row', gap: 8 }}>
          {node.children.map((c, i) => view(pdf, c, i))}
        </View>
      );
    case 'divider':
      return <View key={key} style={styles.divider} />;
  }
}

/** The PDF file of a print layout; `title` is the document title and the first heading. */
export async function renderPdf(root: PrintNode, title: string): Promise<Blob> {
  const pdf = await import('@react-pdf/renderer');
  const { Document, Page, Text } = pdf;
  const doc = (
    <Document title={title}>
      <Page size="A4" style={{ padding: 36, fontFamily: 'Helvetica' }}>
        <Text style={{ fontSize: 20, marginBottom: 10 }}>{title}</Text>
        {view(pdf, root, 0)}
      </Page>
    </Document>
  );
  return pdf.pdf(doc).toBlob();
}
