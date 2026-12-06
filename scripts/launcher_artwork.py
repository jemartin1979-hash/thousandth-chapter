"""Generate development-only launcher artwork from the approved brand icon."""
from PIL import Image, ImageDraw, ImageFont


def development_launcher(path='icon-512.png'):
    source = Image.open(path).convert('RGBA')
    # Central badge stays legible under round launcher masks and at mdpi.
    badge = Image.new('RGBA', (512, 512))
    draw = ImageDraw.Draw(badge)
    draw.rounded_rectangle((80, 330, 432, 444), radius=25,
                           fill='#29153f', outline='#f5cc79', width=8)
    draw.text((256, 385), 'DEV', font=ImageFont.load_default(size=92),
              anchor='mm', fill='#ffffff', stroke_width=2, stroke_fill='#ffffff')
    return Image.alpha_composite(source, badge)
