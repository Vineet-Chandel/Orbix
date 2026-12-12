"""Assemble the Blender renders and original Bixie art into neutral review sheets."""

import argparse
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps


RENDERS = Path(__file__).resolve().parents[1] / "renders"
ANGLES = (
    ("front", "Front"),
    ("front-left", "Front left"),
    ("left", "Left profile"),
    ("rear-left", "Rear left"),
    ("rear", "Rear"),
    ("rear-right", "Rear right"),
    ("right", "Right profile"),
    ("front-right", "Front right"),
)
PAPER = "#f4efeb"
INK = "#211c20"


def make_sheet(title, rows, frame_size, output):
    frame_width, frame_height = frame_size
    margin, gutter, header, caption = 34, 16, 85, 34
    columns = max(map(len, rows))
    width = 2 * margin + columns * frame_width + (columns - 1) * gutter
    height = header + len(rows) * (frame_height + caption) + (len(rows) - 1) * gutter + margin
    sheet = Image.new("RGB", (width, height), PAPER)
    draw = ImageDraw.Draw(sheet)
    draw.text((margin, 29), title, font=ImageFont.load_default(size=34), fill=INK)
    label_font = ImageFont.load_default(size=20)

    for row_index, row in enumerate(rows):
        y = header + row_index * (frame_height + caption + gutter)
        for column_index, (path, label) in enumerate(row):
            x = margin + column_index * (frame_width + gutter)
            with Image.open(path) as source:
                content = ImageOps.contain(source.convert("RGBA"), frame_size, Image.Resampling.LANCZOS)
            tile = Image.new("RGBA", frame_size, "#fdfbf9")
            tile.alpha_composite(content, ((frame_width - content.width) // 2, (frame_height - content.height) // 2))
            sheet.paste(tile.convert("RGB"), (x, y))
            draw.text((x, y + frame_height + 7), label, font=label_font, fill=INK)

    sheet.save(output)


def assemble(renders, references):
    angles = [(renders / f"neutral-{name}.png", label) for name, label in ANGLES]
    make_sheet("Bixie V7 · Neutral turnaround", [angles[:4], angles[4:]], (410, 410),
               renders / "turnaround-sheet.png")

    if references:
        make_sheet("Bixie V7 · Reference comparison", [
            [(renders / "neutral-three-quarter.png", "V7 · Portrait"),
             (renders / "full-body-standing.png", "V7 · Relaxed standing"),
             (renders / "neutral-rear.png", "V7 · Rear")],
            list(zip(references, ("Reference A · Character views", "Reference B · Expression sheet",
                                  "Reference C · Standing and running"))),
        ], (550, 475), renders / "reference-comparison.png")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--renders", type=Path, default=RENDERS)
    parser.add_argument("--references", type=Path, nargs=3, metavar=("PORTRAIT", "EXPRESSIONS", "TURNAROUND"))
    args = parser.parse_args()
    assemble(args.renders, args.references)
