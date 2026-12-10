// PDF Page Size Checker: every page's size in points, millimetres and inches, its paper name, orientation,
// rotation and any crop, bleed, trim or art box that differs, with a summary of mixed sizes.
import { ReportTool } from '@/engines/more/lib/pdf-more-ui';

const analyze = async (bytes: ArrayBuffer, file: File, progress: (f: number) => void) => {
  const { openPdf, pageSizeReport } = await import('@/engines/more/lib/pdf-more-pdf');
  return pageSizeReport(await openPdf(bytes, file.name, true), progress);
};

export default function PdfPageSizeChecker({ slug, name }: { slug: string; name: string }) {
  return <ReportTool slug={slug} name={name} analyze={analyze} fileLabel="page-sizes" hint="Every page's size, paper name and boxes are listed. The file stays on this device." />;
}
