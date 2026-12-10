// PDF Font Inspector: the fonts a PDF uses, overall and page by page, and which ones are not embedded.
import { ReportTool } from '@/engines/more/lib/pdf-more-ui';

const analyze = async (bytes: ArrayBuffer, file: File, progress: (f: number) => void) => {
  const { openPdf, fontReport } = await import('@/engines/more/lib/pdf-more-pdf');
  return fontReport(await openPdf(bytes, file.name, true), progress);
};

export default function PdfFontInspector({ slug, name }: { slug: string; name: string }) {
  return <ReportTool slug={slug} name={name} analyze={analyze} fileLabel="fonts" hint="Each font's type, encoding and whether it is embedded. The file stays on this device." />;
}
