// A built-in table of common file extensions and MIME types for the MIME Type Lookup, with a search both ways.
// Each row: extensions (the first is the usual one), the MIME type, and what the file is.

export interface MimeRow { exts: string[]; type: string; what: string }

const DATA: [exts: string, type: string, what: string][] = [
  // Text and documents
  ['txt text conf log ini def list', 'text/plain', 'Plain text'],
  ['html htm shtml', 'text/html', 'HTML web page'],
  ['xhtml xht', 'application/xhtml+xml', 'XHTML web page'],
  ['css', 'text/css', 'CSS style sheet'],
  ['csv', 'text/csv', 'Comma-separated values'],
  ['tsv tab', 'text/tab-separated-values', 'Tab-separated values'],
  ['md markdown mdown mkd', 'text/markdown', 'Markdown'],
  ['rtf', 'application/rtf', 'Rich Text Format'],
  ['xml xsl xsd', 'application/xml', 'XML data'],
  ['ics ifb', 'text/calendar', 'iCalendar event'],
  ['vcf vcard', 'text/vcard', 'vCard contact'],
  ['vtt', 'text/vtt', 'WebVTT subtitles'],
  ['srt', 'application/x-subrip', 'SubRip subtitles'],
  ['ass ssa', 'text/x-ssa', 'SubStation Alpha subtitles'],
  ['rst', 'text/x-rst', 'reStructuredText'],
  ['adoc asciidoc', 'text/asciidoc', 'AsciiDoc'],
  ['tex latex', 'application/x-tex', 'TeX or LaTeX source'],
  ['bib', 'text/x-bibtex', 'BibTeX bibliography'],
  ['org', 'text/x-org', 'Org mode document'],
  ['nfo', 'text/x-nfo', 'Info text'],
  ['diff patch', 'text/x-diff', 'Diff or patch'],
  ['pdf', 'application/pdf', 'PDF document'],
  ['doc dot', 'application/msword', 'Word 97–2003 document'],
  ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'Word document'],
  ['dotx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.template', 'Word template'],
  ['docm', 'application/vnd.ms-word.document.macroEnabled.12', 'Word document with macros'],
  ['xls xlt', 'application/vnd.ms-excel', 'Excel 97–2003 workbook'],
  ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Excel workbook'],
  ['xltx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.template', 'Excel template'],
  ['xlsm', 'application/vnd.ms-excel.sheet.macroEnabled.12', 'Excel workbook with macros'],
  ['xlsb', 'application/vnd.ms-excel.sheet.binary.macroEnabled.12', 'Excel binary workbook'],
  ['ppt pot pps', 'application/vnd.ms-powerpoint', 'PowerPoint 97–2003 presentation'],
  ['pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'PowerPoint presentation'],
  ['ppsx', 'application/vnd.openxmlformats-officedocument.presentationml.slideshow', 'PowerPoint slide show'],
  ['potx', 'application/vnd.openxmlformats-officedocument.presentationml.template', 'PowerPoint template'],
  ['pptm', 'application/vnd.ms-powerpoint.presentation.macroEnabled.12', 'PowerPoint presentation with macros'],
  ['odt', 'application/vnd.oasis.opendocument.text', 'OpenDocument text'],
  ['ods', 'application/vnd.oasis.opendocument.spreadsheet', 'OpenDocument spreadsheet'],
  ['odp', 'application/vnd.oasis.opendocument.presentation', 'OpenDocument presentation'],
  ['odg', 'application/vnd.oasis.opendocument.graphics', 'OpenDocument drawing'],
  ['odf', 'application/vnd.oasis.opendocument.formula', 'OpenDocument formula'],
  ['pages', 'application/vnd.apple.pages', 'Apple Pages document'],
  ['numbers', 'application/vnd.apple.numbers', 'Apple Numbers spreadsheet'],
  ['key', 'application/vnd.apple.keynote', 'Apple Keynote presentation'],
  ['epub', 'application/epub+zip', 'EPUB e-book'],
  ['mobi', 'application/x-mobipocket-ebook', 'Mobipocket e-book'],
  ['azw azw3', 'application/vnd.amazon.ebook', 'Kindle e-book'],
  ['fb2', 'application/x-fictionbook+xml', 'FictionBook e-book'],
  ['djvu djv', 'image/vnd.djvu', 'DjVu document'],
  ['xps', 'application/vnd.ms-xpsdocument', 'XPS document'],
  ['oxps', 'application/oxps', 'OpenXPS document'],
  ['ps eps ai', 'application/postscript', 'PostScript, EPS or Illustrator file'],
  ['one', 'application/onenote', 'OneNote notebook'],
  ['msg', 'application/vnd.ms-outlook', 'Outlook message'],
  ['eml mime', 'message/rfc822', 'Email message'],
  ['mbox', 'application/mbox', 'Mailbox'],
  ['vsdx', 'application/vnd.ms-visio.drawing.main+xml', 'Visio drawing'],
  ['mpp', 'application/vnd.ms-project', 'Microsoft Project file'],
  ['chm', 'application/vnd.ms-htmlhelp', 'Compiled HTML help'],
  // Data and code
  ['json', 'application/json', 'JSON data'],
  ['jsonld', 'application/ld+json', 'JSON-LD linked data'],
  ['geojson', 'application/geo+json', 'GeoJSON map data'],
  ['ndjson jsonl', 'application/x-ndjson', 'Newline-delimited JSON'],
  ['map', 'application/json', 'Source map'],
  ['webmanifest', 'application/manifest+json', 'Web app manifest'],
  ['yaml yml', 'application/yaml', 'YAML data'],
  ['toml', 'application/toml', 'TOML config'],
  ['js mjs cjs', 'text/javascript', 'JavaScript'],
  ['ts mts cts', 'text/x-typescript', 'TypeScript source'],
  ['jsx', 'text/jsx', 'JavaScript with JSX'],
  ['tsx', 'text/tsx', 'TypeScript with JSX'],
  ['wasm', 'application/wasm', 'WebAssembly module'],
  ['sql', 'application/sql', 'SQL script'],
  ['graphql gql', 'application/graphql', 'GraphQL query'],
  ['proto', 'text/x-protobuf', 'Protocol Buffers schema'],
  ['py pyw', 'text/x-python', 'Python script'],
  ['ipynb', 'application/x-ipynb+json', 'Jupyter notebook'],
  ['rb', 'text/x-ruby', 'Ruby script'],
  ['php phtml', 'application/x-httpd-php', 'PHP script'],
  ['java', 'text/x-java-source', 'Java source'],
  ['class', 'application/java-vm', 'Java class file'],
  ['jar', 'application/java-archive', 'Java archive'],
  ['war', 'application/java-archive', 'Java web archive'],
  ['c h', 'text/x-c', 'C source or header'],
  ['cpp cc cxx hpp hh', 'text/x-c++', 'C++ source or header'],
  ['cs', 'text/x-csharp', 'C# source'],
  ['go', 'text/x-go', 'Go source'],
  ['rs', 'text/x-rust', 'Rust source'],
  ['swift', 'text/x-swift', 'Swift source'],
  ['kt kts', 'text/x-kotlin', 'Kotlin source'],
  ['scala', 'text/x-scala', 'Scala source'],
  ['dart', 'application/vnd.dart', 'Dart source'],
  ['lua', 'text/x-lua', 'Lua script'],
  ['pl pm', 'text/x-perl', 'Perl script'],
  ['r', 'text/x-r', 'R script'],
  ['sh bash zsh', 'application/x-sh', 'Shell script'],
  ['ps1 psm1', 'text/x-powershell', 'PowerShell script'],
  ['bat cmd', 'application/x-bat', 'Windows batch file'],
  ['vbs', 'text/vbscript', 'VBScript'],
  ['asm s', 'text/x-asm', 'Assembly source'],
  ['vue', 'text/x-vue', 'Vue component'],
  ['svelte', 'text/x-svelte', 'Svelte component'],
  ['scss', 'text/x-scss', 'Sass (SCSS) style sheet'],
  ['sass', 'text/x-sass', 'Sass style sheet'],
  ['less', 'text/x-less', 'Less style sheet'],
  ['env', 'text/plain', 'Environment variables file'],
  ['properties', 'text/x-java-properties', 'Java properties'],
  ['gradle', 'text/x-groovy', 'Gradle build script'],
  ['dockerfile', 'text/x-dockerfile', 'Dockerfile'],
  ['makefile mk', 'text/x-makefile', 'Makefile'],
  ['plist', 'application/x-plist', 'Apple property list'],
  ['reg', 'text/x-ms-regedit', 'Windows registry file'],
  ['har', 'application/json', 'HTTP archive'],
  ['pem crt cer', 'application/x-pem-file', 'PEM certificate or key'],
  ['der', 'application/x-x509-ca-cert', 'DER certificate'],
  ['p12 pfx', 'application/x-pkcs12', 'PKCS #12 certificate bundle'],
  ['csr', 'application/pkcs10', 'Certificate signing request'],
  ['p7b p7c', 'application/x-pkcs7-certificates', 'PKCS #7 certificates'],
  ['asc sig', 'application/pgp-signature', 'PGP signature'],
  ['gpg pgp', 'application/pgp-encrypted', 'PGP encrypted file'],
  ['kdbx', 'application/x-keepass2', 'KeePass database'],
  ['sqlite sqlite3 db', 'application/vnd.sqlite3', 'SQLite database'],
  ['mdb accdb', 'application/x-msaccess', 'Access database'],
  ['parquet', 'application/vnd.apache.parquet', 'Apache Parquet data'],
  ['avro', 'application/avro', 'Apache Avro data'],
  ['arrow feather', 'application/vnd.apache.arrow.file', 'Apache Arrow data'],
  ['hdf5 h5', 'application/x-hdf5', 'HDF5 data'],
  ['npy', 'application/x-npy', 'NumPy array'],
  ['pkl pickle', 'application/x-pickle', 'Python pickle'],
  ['rss', 'application/rss+xml', 'RSS feed'],
  ['atom', 'application/atom+xml', 'Atom feed'],
  ['opml', 'text/x-opml', 'OPML outline'],
  ['gpx', 'application/gpx+xml', 'GPS track'],
  ['kml', 'application/vnd.google-earth.kml+xml', 'Google Earth placemarks'],
  ['kmz', 'application/vnd.google-earth.kmz', 'Google Earth placemarks, zipped'],
  // Images
  ['jpg jpeg jpe jfif', 'image/jpeg', 'JPEG image'],
  ['png', 'image/png', 'PNG image'],
  ['apng', 'image/apng', 'Animated PNG'],
  ['gif', 'image/gif', 'GIF image'],
  ['webp', 'image/webp', 'WebP image'],
  ['avif', 'image/avif', 'AVIF image'],
  ['heic', 'image/heic', 'HEIC photo'],
  ['heif', 'image/heif', 'HEIF image'],
  ['jxl', 'image/jxl', 'JPEG XL image'],
  ['jp2 j2k', 'image/jp2', 'JPEG 2000 image'],
  ['svg svgz', 'image/svg+xml', 'SVG vector image'],
  ['bmp dib', 'image/bmp', 'Bitmap image'],
  ['ico', 'image/vnd.microsoft.icon', 'Icon'],
  ['icns', 'image/icns', 'macOS icon'],
  ['cur', 'image/x-win-bitmap', 'Windows cursor'],
  ['tif tiff', 'image/tiff', 'TIFF image'],
  ['psd', 'image/vnd.adobe.photoshop', 'Photoshop document'],
  ['xcf', 'image/x-xcf', 'GIMP image'],
  ['raw', 'image/x-raw', 'Camera raw image'],
  ['dng', 'image/x-adobe-dng', 'Digital negative (raw photo)'],
  ['cr2 cr3', 'image/x-canon-cr2', 'Canon raw photo'],
  ['nef', 'image/x-nikon-nef', 'Nikon raw photo'],
  ['arw', 'image/x-sony-arw', 'Sony raw photo'],
  ['tga', 'image/x-tga', 'Targa image'],
  ['pcx', 'image/x-pcx', 'PCX image'],
  ['exr', 'image/x-exr', 'OpenEXR image'],
  ['hdr', 'image/vnd.radiance', 'Radiance HDR image'],
  ['qoi', 'image/qoi', 'QOI image'],
  ['emf', 'image/emf', 'Enhanced metafile'],
  ['wmf', 'image/wmf', 'Windows metafile'],
  ['indd', 'application/x-indesign', 'InDesign document'],
  ['dwg', 'image/vnd.dwg', 'AutoCAD drawing'],
  ['dxf', 'image/vnd.dxf', 'AutoCAD exchange drawing'],
  // Audio
  ['mp3', 'audio/mpeg', 'MP3 audio'],
  ['wav', 'audio/wav', 'WAV audio'],
  ['ogg oga', 'audio/ogg', 'Ogg audio'],
  ['opus', 'audio/opus', 'Opus audio'],
  ['flac', 'audio/flac', 'FLAC lossless audio'],
  ['aac', 'audio/aac', 'AAC audio'],
  ['m4a', 'audio/mp4', 'MPEG-4 audio'],
  ['m4b', 'audio/mp4', 'MPEG-4 audiobook'],
  ['weba', 'audio/webm', 'WebM audio'],
  ['wma', 'audio/x-ms-wma', 'Windows Media audio'],
  ['aif aiff aifc', 'audio/aiff', 'AIFF audio'],
  ['mid midi', 'audio/midi', 'MIDI music'],
  ['amr', 'audio/amr', 'AMR voice recording'],
  ['3ga', 'audio/3gpp', '3GPP audio'],
  ['caf', 'audio/x-caf', 'Core Audio file'],
  ['ape', 'audio/ape', "Monkey's Audio"],
  ['m3u', 'audio/x-mpegurl', 'Playlist'],
  ['m3u8', 'application/vnd.apple.mpegurl', 'HLS playlist'],
  ['pls', 'audio/x-scpls', 'Playlist'],
  // Video
  ['mp4 m4v', 'video/mp4', 'MPEG-4 video'],
  ['webm', 'video/webm', 'WebM video'],
  ['ogv', 'video/ogg', 'Ogg video'],
  ['mov qt', 'video/quicktime', 'QuickTime video'],
  ['avi', 'video/x-msvideo', 'AVI video'],
  ['mkv', 'video/x-matroska', 'Matroska video'],
  ['wmv', 'video/x-ms-wmv', 'Windows Media video'],
  ['flv', 'video/x-flv', 'Flash video'],
  ['mpeg mpg mpe', 'video/mpeg', 'MPEG video'],
  ['3gp', 'video/3gpp', '3GPP video'],
  ['3g2', 'video/3gpp2', '3GPP2 video'],
  ['m2ts mts ts', 'video/mp2t', 'MPEG transport stream video'],
  ['vob', 'video/dvd', 'DVD video'],
  ['mpd', 'application/dash+xml', 'MPEG-DASH manifest'],
  ['f4v', 'video/x-f4v', 'Flash MP4 video'],
  // Fonts
  ['woff', 'font/woff', 'WOFF web font'],
  ['woff2', 'font/woff2', 'WOFF2 web font'],
  ['ttf', 'font/ttf', 'TrueType font'],
  ['otf', 'font/otf', 'OpenType font'],
  ['ttc', 'font/collection', 'Font collection'],
  ['eot', 'application/vnd.ms-fontobject', 'Embedded OpenType font'],
  // Archives and packages
  ['zip', 'application/zip', 'ZIP archive'],
  ['rar', 'application/vnd.rar', 'RAR archive'],
  ['7z', 'application/x-7z-compressed', '7-Zip archive'],
  ['tar', 'application/x-tar', 'Tar archive'],
  ['gz gzip', 'application/gzip', 'Gzip file'],
  ['tgz', 'application/gzip', 'Gzipped tar archive'],
  ['bz2 tbz2', 'application/x-bzip2', 'Bzip2 file'],
  ['xz txz', 'application/x-xz', 'XZ file'],
  ['zst', 'application/zstd', 'Zstandard file'],
  ['lz lzma', 'application/x-lzma', 'LZMA file'],
  ['br', 'application/x-brotli', 'Brotli file'],
  ['z', 'application/x-compress', 'Unix compress file'],
  ['cab', 'application/vnd.ms-cab-compressed', 'Windows cabinet'],
  ['iso', 'application/x-iso9660-image', 'Disc image'],
  ['img', 'application/x-raw-disk-image', 'Disk image'],
  ['dmg', 'application/x-apple-diskimage', 'macOS disk image'],
  ['vhd vhdx', 'application/x-vhd', 'Virtual hard disk'],
  ['deb', 'application/vnd.debian.binary-package', 'Debian package'],
  ['rpm', 'application/x-rpm', 'RPM package'],
  ['apk', 'application/vnd.android.package-archive', 'Android app'],
  ['ipa', 'application/octet-stream', 'iPhone app'],
  ['xpi', 'application/x-xpinstall', 'Firefox add-on'],
  ['crx', 'application/x-chrome-extension', 'Chrome extension'],
  ['msi', 'application/x-msi', 'Windows installer'],
  ['msix appx', 'application/msix', 'Windows app package'],
  ['exe dll', 'application/vnd.microsoft.portable-executable', 'Windows program or library'],
  ['so', 'application/x-sharedlib', 'Linux shared library'],
  ['elf', 'application/x-elf', 'Linux program'],
  ['appimage', 'application/vnd.appimage', 'Linux AppImage'],
  ['bin', 'application/octet-stream', 'Binary data'],
  ['torrent', 'application/x-bittorrent', 'BitTorrent file'],
  // 3D and other
  ['glb', 'model/gltf-binary', 'glTF 3D model, binary'],
  ['gltf', 'model/gltf+json', 'glTF 3D model'],
  ['obj', 'model/obj', 'Wavefront 3D model'],
  ['stl', 'model/stl', '3D printing model'],
  ['fbx', 'application/octet-stream', 'FBX 3D model'],
  ['usdz', 'model/vnd.usdz+zip', 'USDZ 3D model'],
  ['3mf', 'model/3mf', '3D printing package'],
  ['ply', 'model/x-ply', 'PLY 3D scan'],
  ['blend', 'application/x-blender', 'Blender scene'],
  ['swf', 'application/x-shockwave-flash', 'Flash animation'],
  ['url', 'application/internet-shortcut', 'Internet shortcut'],
  ['webloc', 'application/x-webloc', 'macOS web location'],
  ['lnk', 'application/x-ms-shortcut', 'Windows shortcut'],
];

export const MIME_TABLE: MimeRow[] = DATA.map(([e, type, what]) => ({ exts: e.split(' '), type, what }));

/** Extensions that come in two parts and must be matched whole (photo.tar.gz is a tar.gz, not a gz). */
const DOUBLE: Record<string, MimeRow> = {
  'tar.gz': { exts: ['tar.gz'], type: 'application/gzip', what: 'Gzipped tar archive' },
  'tar.bz2': { exts: ['tar.bz2'], type: 'application/x-bzip2', what: 'Bzip2 tar archive' },
  'tar.xz': { exts: ['tar.xz'], type: 'application/x-xz', what: 'XZ tar archive' },
  'tar.zst': { exts: ['tar.zst'], type: 'application/zstd', what: 'Zstandard tar archive' },
  'd.ts': { exts: ['d.ts'], type: 'text/x-typescript', what: 'TypeScript declarations' },
};

export interface MimeHit { row: MimeRow; ext: string; exact: boolean }

/** The extension a query asks about: ".png", "png", "*.png", "photo.PNG", "C:\\x\\a.tar.gz". */
export function extOf(q: string): string {
  const t = q.trim().toLowerCase().replace(/^.*[\\/]/, '').replace(/^\*?\./, '');
  if (DOUBLE[t]) return t; // ".tar.gz" on its own
  const dbl = /\.([a-z0-9]+\.[a-z0-9]+)$/.exec(t);
  if (dbl && DOUBLE[dbl[1]]) return dbl[1];
  const dot = t.lastIndexOf('.');
  return dot >= 0 ? t.slice(dot + 1) : t;
}

/** The registered top-level types. Anything else with a "/" is a path, such as src/app.ts. */
const TOP = 'application|audio|font|image|message|model|multipart|text|video|example|haptics|chemical|x-[a-z0-9-]+';
export const isMimeQuery = (q: string) => new RegExp(`^(${TOP})/[\\w.+*-]*$|^(${TOP})$`, 'i').test(q.trim());

/** Looks up an extension or a MIME type. Exact matches first, then partial ones (in the type, extension or description). */
export function lookupMime(query: string): { exact: MimeHit[]; partial: MimeHit[]; kind: 'type' | 'ext' } {
  // Parameters after a type ("; charset=utf-8") do not change it.
  const q = query.trim().toLowerCase().replace(/^([a-z]+\/[^;\s]+)\s*;.*$/, '$1');
  if (!q) return { exact: [], partial: [], kind: 'ext' };
  if (isMimeQuery(q)) {
    const base = q.split(';')[0];
    const exact = MIME_TABLE.filter((r) => r.type === base).map((row) => ({ row, ext: row.exts[0], exact: true }));
    const partial = MIME_TABLE.filter((r) => r.type !== base && r.type.includes(base.replace(/\*$/, ''))).map((row) => ({ row, ext: row.exts[0], exact: false }));
    // With no exact type, a known extension wins: "text" is also .text, and image/logo.png is a path.
    const ext = extOf(q);
    const known = !!DOUBLE[ext] || MIME_TABLE.some((r) => r.exts.includes(ext));
    if (exact.length || !known || (q.includes('/') && !/\.[a-z0-9]+$/.test(q))) return { exact, partial, kind: 'type' };
  }
  const ext = extOf(q);
  const exact: MimeHit[] = [];
  if (DOUBLE[ext]) exact.push({ row: DOUBLE[ext], ext, exact: true });
  for (const row of MIME_TABLE) if (row.exts.includes(ext)) exact.push({ row, ext, exact: true });
  // Close matches: an extension, a part of the type, or a word of the description that starts with the query.
  const word = q.replace(/^\*?\./, '');
  const starts = (parts: string[]) => parts.some((p) => p.startsWith(word));
  const partial = word.length < 2 ? [] : MIME_TABLE.filter((r) => !r.exts.includes(ext) && (starts(r.exts) || starts(r.type.split(/[/.+-]/)) || starts(r.what.toLowerCase().split(/[\s,()-]+/))))
    .map((row) => ({ row, ext: row.exts.find((e) => e.startsWith(word)) ?? row.exts[0], exact: false }));
  return { exact, partial, kind: 'ext' };
}

/** The usual MIME type for a file name, for the many-names table. */
export function typeForName(name: string): MimeHit | null {
  const ext = extOf(name);
  if (DOUBLE[ext]) return { row: DOUBLE[ext], ext, exact: true };
  const row = MIME_TABLE.find((r) => r.exts.includes(ext));
  return row ? { row, ext, exact: true } : null;
}
