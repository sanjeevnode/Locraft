import { lazy, Suspense, type ComponentType } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Loading } from '@/components/ui/PaperStack';

type Props = { slug: string; name: string };

// Tools that need their own hands-on interface (drawing, cropping, placing, filling in).
// Each loads only on its own page.
const TOOLS: Record<string, () => Promise<{ default: ComponentType<Props> }>> = {
  'image-cropper': () => import('./CropStudio'),
  'passport-photo-maker': () => import('./CropStudio'),
  'profile-picture-maker': () => import('./CropStudio'),
  'image-color-picker': () => import('./ColorPicker'),
  'pdf-editor': () => import('./PdfStudio'),
  'pdf-signer': () => import('./PdfStudio'),
  'pdf-redactor': () => import('./PdfStudio'),
  'pdf-form-filler': () => import('./FormFiller'),
  'image-redactor': () => import('./ImageRedactor'),
};

// Hands-on tools added in batches: one file each, src/components/custom/more/<slug>.tsx, found automatically.
const MORE = import.meta.glob<{ default: ComponentType<Props> }>('./more/*.tsx');
for (const [path, load] of Object.entries(MORE)) TOOLS[path.replace(/^.*\/|\.tsx$/g, '')] = load;

const cache = new Map<string, ComponentType<Props>>();
function load(slug: string) {
  if (!cache.has(slug)) cache.set(slug, lazy(TOOLS[slug]));
  return cache.get(slug)!;
}

export const CUSTOM_TOOLS = Object.keys(TOOLS);

export default function CustomTool({ slug, name }: Props) {
  if (!TOOLS[slug]) return <Alert tone="info" title="Coming soon">This tool is not ready yet.</Alert>;
  const Tool = load(slug);
  return (
    <Suspense fallback={<Loading label={`Loading ${name}`} />}>
      <Tool slug={slug} name={name} />
    </Suspense>
  );
}
