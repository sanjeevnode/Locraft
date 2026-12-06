# Generates small image fixtures for the end-to-end tests (run once; outputs are committed).
from PIL import Image, ImageDraw, ImageFont

# A photo with camera details, an orientation tag and a GPS location.
img = Image.new('RGB', (640, 480))
d = ImageDraw.Draw(img)
for y in range(480):
    d.line([(0, y), (640, y)], fill=(40 + y // 4, 90, 200 - y // 4))
exif = Image.Exif()
exif[0x010F] = 'Locraft Camera Co'   # Make
exif[0x0110] = 'LC-1'                 # Model
exif[0x0112] = 6                      # Orientation: rotate 90° clockwise
exif[0x0131] = 'Locraft tests'        # Software
ifd = exif.get_ifd(0x8769)
ifd[0x9003] = '2026:12:06 10:30:00'   # DateTimeOriginal
gps = exif.get_ifd(0x8825)
gps[1] = 'N'; gps[2] = (12.0, 58.0, 0.0)
gps[3] = 'E'; gps[4] = (77.0, 35.0, 0.0)
img.save('photo-gps.jpg', quality=90, exif=exif)

# Black text on white for OCR.
ocr = Image.new('RGB', (900, 220), 'white')
d = ImageDraw.Draw(ocr)
font = ImageFont.load_default(size=56)
d.text((40, 40), 'Locraft reads text', fill='black', font=font)
d.text((40, 120), 'on your device', fill='black', font=font)
ocr.save('ocr.png')

# A red circle on a plain light-grey background, for background removal.
bg = Image.new('RGB', (400, 300), (236, 236, 236))
d = ImageDraw.Draw(bg)
d.ellipse([120, 70, 280, 230], fill=(200, 30, 40))
bg.save('subject.png')

# A large, detailed photo for the PDF compressor and image extractor.
import random
random.seed(7)
big = Image.new('RGB', (1800, 1200))
d = ImageDraw.Draw(big)
for y in range(1200):
    d.line([(0, y), (1800, y)], fill=(30 + y // 8, 120 + (y % 60), 210 - y // 7))
for _ in range(400):
    x, y, r = random.randint(0, 1800), random.randint(0, 1200), random.randint(5, 60)
    d.ellipse([x - r, y - r, x + r, y + r], fill=(random.randint(0, 255), random.randint(0, 255), random.randint(0, 255)))
big.save('photo-large.jpg', quality=95)
