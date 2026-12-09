import { TOOLS } from '@/tools/registry';

export const SITE = {
  name: 'Locraft',
  tagline: 'Every file tool, on your device.',
  description: 'Free file tools that run entirely in your browser. Convert, compress and edit images, PDFs and documents. Your files never leave your device.',
  /** How many tools the registry lists (it grows as batches are added). */
  toolCount: TOOLS.length,
  repoUrl: 'https://github.com/sanjeevnode/locraft',
  requestToolUrl: 'https://github.com/sanjeevnode/locraft/issues/new?title=Tool%20request%3A%20',
  creator: {
    handle: 'sanjeevnode',
    website: 'https://sanjeevnode.in',
    github: 'https://github.com/sanjeevnode',
    linkedin: 'https://www.linkedin.com/in/sanjeevnode/',
  },
} as const;
