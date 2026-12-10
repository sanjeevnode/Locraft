// PDF Color Space Inspector: the colour spaces of every image and page (RGB, CMYK, grey, ICC, indexed,
// spot colours), image bit depth and size, and whether the file is RGB, CMYK or mixed.
import { ReportTool } from '@/engines/more/lib/pdf-more-ui';

const analyze = async (bytes: ArrayBuffer, file: File, progress: (f: number) => void) => {
  const { openPdf, colorReport } = await import('@/engines/more/lib/pdf-more-pdf');
  return colorReport(await openPdf(bytes, file.name, true), progress);
};

export default function PdfColorSpaceInspector({ slug, name }: { slug: string; name: string }) {
  return <ReportTool slug={slug} name={name} analyze={analyze} fileLabel="colours" hint="Images, text and drawings are checked for RGB, CMYK, grey and spot colours." />;
}
