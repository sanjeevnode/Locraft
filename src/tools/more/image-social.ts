// Batch: image social. Images sized and made for social media: a composer, link previews, resizing, captions,
// memes and Instagram grids and carousels. All of them share one size table (src/engines/more/lib/image-social-sizes.ts).
// Each row: name, one-line description, formats ('' for no file), tile code, runner.
import type { MoreSection } from '../registry';

export const sections: MoreSection[] = [
  { category: 'image', group: 'Social media', rows: [
    ['Social Image Maker', 'Make a post, story or banner with a headline, background and logo.', 'PNG,JPG', 'cat', 'custom', [
      ['Pick a size and layout', 'Choose where the image goes, then one of four layouts.'],
      ['Add your words', 'Type a headline and subtitle, and add a photo or logo if you like.'],
      ['Download', 'Save it as PNG or JPG at the exact size the platform asks for.'],
    ]],
    ['OG Image Maker', 'Make a 1200 × 630 link preview image and the meta tags for it.', 'PNG', 'cat', 'custom', [
      ['Type your page details', 'Add the title, a short description and your site name.'],
      ['Choose a look', 'Pick a template, light or dark, and add your logo if you have one.'],
      ['Download and copy', 'Save the PNG, then copy the meta tags into your page.'],
    ]],
    ['Social Media Image Resizer', 'Resize one image to several social media sizes at once.', 'JPG,PNG,WEBP', 'cr', 'custom'],
    ['Social Media Image Sizes', 'Look up the image sizes for every major social platform.', '', 'cat', 'text'],
    ['Meme Generator', 'Add classic top and bottom meme text to your own picture.', 'JPG,PNG,WEBP', 'cat', 'custom'],
    ['Add Caption to Image', 'Add a caption bar above or below a picture, or over it.', 'JPG,PNG,WEBP', 'ad', 'file'],
    ['Instagram Grid Maker', 'Split one image into tiles that form a big picture on your profile.', 'JPG,PNG,WEBP', 'sp', 'custom'],
    ['Instagram Carousel Splitter', 'Cut a wide image into seamless slides for a swipeable carousel.', 'JPG,PNG,WEBP', 'sp', 'custom'],
  ] },
];
