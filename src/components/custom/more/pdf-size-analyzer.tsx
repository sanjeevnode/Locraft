// PDF Size Analyzer: how much of a PDF is images, fonts, page content, metadata and other objects,
// the 20 largest objects, and what to try to make it smaller.
import { ReportTool } from '@/engines/more/lib/pdf-more-ui';

const analyze = async (bytes: ArrayBuffer, file: File, progress: (f: number) => void) => {
  const { openPdf, sizeReport } = await import('@/engines/more/lib/pdf-more-pdf');
  return sizeReport(await openPdf(bytes, file.name, true), file.size, progress);
};

export default function PdfSizeAnalyzer({ slug, name }: { slug: string; name: string }) {
  return <ReportTool slug={slug} name={name} analyze={analyze} fileLabel="size" hint="See what takes up the space, object by object. The file stays on this device." />;
}
