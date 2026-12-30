"""A contact sheet of a part's frames, to look at many at once:  python3 sheet.py <frames dir> <first> <last> <out.png>"""
import sys, glob
from PIL import Image, ImageDraw
folder, first, last, out = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
files = sorted(glob.glob(f"{folder}/frame-*.png"))[first - 1:last]
cols, tw, th = 6, 270, 480
rows = (len(files) + cols - 1) // cols
sheet = Image.new("RGB", (cols * tw, rows * th), (30, 30, 30))
for i, f in enumerate(files):
    im = Image.open(f).convert("RGB").resize((tw - 6, th - 6))
    d = ImageDraw.Draw(im); d.rectangle((0, 0, 70, 30), fill=(0, 0, 0)); d.text((6, 8), f"#{first + i}", fill=(255, 255, 0))
    sheet.paste(im, ((i % cols) * tw + 3, (i // cols) * th + 3))
sheet.save(out)
print(out, len(files), "frames")
